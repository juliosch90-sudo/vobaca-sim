import crypto from 'node:crypto';
import { PREBUILT_DECKS } from '../shared/data/prebuiltDecks.js';
import { validateDeck } from '../shared/engine/deckValidator.js';
import { resolvePendingPrompt } from '../shared/engine/effectResolver.js';
import {
  advancePhase,
  applyMulligan,
  chooseDefenseMode,
  computeLivePowers,
  concedePoint,
  createInitialGameState,
  forfeitMatch,
  getCardPlayability,
  getOpponent,
  playCardFromHand,
} from '../shared/engine/rallyMachine.js';
import { sanitizeStateForPlayer } from '../shared/engine/sanitizeState.js';
import type { Card } from '../shared/types/card.js';
import type {
  DeckEntry,
  DeckList,
  GameState,
  OnlineDeckPayload,
  OnlineGameAction,
  PlayerId,
  RandomIntFn,
} from '../shared/types/game.js';
import {
  PUBLIC_ROOM_TAGS,
  type PublicRoomDeckType,
  type PublicRoomSummary,
  type PublicRoomTag,
  type RoomChatMessage,
} from './schemas.js';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 6;
const DISCONNECT_GRACE_MS = 60_000; // 60s grace period before W.O.
const ROOM_INACTIVE_TTL_MS = 30 * 60_000; // 30 minutes inactivity cleanup
const MAX_PUBLIC_ROOMS_LIST = 50;
const MAX_CHAT_HISTORY = 50;
const MAX_CHAT_MESSAGE_LENGTH = 160;

const secureRandomInt: RandomIntFn = (maxExclusive: number) => {
  if (maxExclusive <= 1) return 0;
  return crypto.randomInt(0, maxExclusive);
};

function deckSignature(entries: DeckEntry[]): string {
  return entries
    .filter((e) => e.count > 0)
    .map((e) => `${e.cardId}:${e.count}`)
    .sort()
    .join('|');
}

const PREBUILT_SIGNATURES = new Set(
  PREBUILT_DECKS.map((d) => deckSignature(d.entries))
);

export function classifyDeckType(deckPayload: OnlineDeckPayload): PublicRoomDeckType {
  return PREBUILT_SIGNATURES.has(deckSignature(deckPayload.entries))
    ? 'preset'
    : 'custom';
}

export function sanitizeDisplayText(
  raw: unknown,
  maxLength: number,
  fallback: string
): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    // Strip script/style blocks completely first
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    // Strip any remaining HTML tags & angle brackets
    .replace(/<[^>]*>/g, ' ')
    .replace(/[<>]/g, '')
    // Strip ASCII control characters (including CR, LF, TAB, NUL, DEL)
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    // Collapse whitespace
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength)
    .trim();

  return cleaned.length > 0 ? cleaned : fallback;
}

export function sanitizeChatText(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_CHAT_MESSAGE_LENGTH)
    .trim();
  return cleaned.length > 0 ? cleaned : null;
}

export function sanitizeRoomTag(raw: unknown): PublicRoomTag {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if ((PUBLIC_ROOM_TAGS as readonly string[]).includes(trimmed)) {
      return trimmed as PublicRoomTag;
    }
  }
  return 'Casual';
}

export interface RoomSeat {
  seat: PlayerId;
  nickname: string;
  deck: DeckList;
  sessionToken: string;
  socketId: string | null;
  connected: boolean;
  disconnectedAt: number | null;
  disconnectTimer: NodeJS.Timeout | null;
}

export type RoomStatus = 'waiting' | 'playing' | 'finished';

export interface OnlineRoom {
  roomCode: string;
  publicId: string;
  isPublic: boolean;
  roomName: string;
  hostName: string;
  tag: PublicRoomTag;
  deckType: PublicRoomDeckType;
  status: RoomStatus;
  createdAt: number;
  lastActivityAt: number;
  seats: {
    p1: RoomSeat;
    p2: RoomSeat | null;
  };
  state: GameState | null;
  chatHistory: RoomChatMessage[];
}

export type RoomBroadcastFn = (room: OnlineRoom) => void;
export type StatsChangedFn = () => void;
export type RoomsChangedFn = () => void;

export interface RoomStatsSummary {
  activeRooms: number;
  waitingRooms: number;
  publicWaitingRooms: number;
  playingRooms: number;
  playersInRooms: number;
}

export interface CreateRoomMetadataOptions {
  isPublic?: boolean;
  roomName?: string;
  hostName?: string;
  tag?: unknown;
}

export class RoomManager {
  private readonly rooms = new Map<string, OnlineRoom>();
  private readonly publicIdToRoomCode = new Map<string, string>();
  private readonly socketToRoom = new Map<
    string,
    { roomCode: string; seat: PlayerId }
  >();
  private readonly cardMap: Map<string, Card>;
  private readonly onRoomUpdated: RoomBroadcastFn;
  private readonly onStatsChanged?: StatsChangedFn;
  private readonly onRoomsChanged?: RoomsChangedFn;
  private readonly cleanupInterval: NodeJS.Timeout;

  constructor(
    cardMap: Map<string, Card>,
    onRoomUpdated: RoomBroadcastFn,
    onStatsChanged?: StatsChangedFn,
    onRoomsChanged?: RoomsChangedFn
  ) {
    this.cardMap = cardMap;
    this.onRoomUpdated = onRoomUpdated;
    this.onStatsChanged = onStatsChanged;
    this.onRoomsChanged = onRoomsChanged;

    // Periodic GC for inactive/abandoned rooms (> 30 min)
    this.cleanupInterval = setInterval(() => {
      this.cleanupInactiveRooms();
    }, 60_000);
    this.cleanupInterval.unref();
  }

  getRoomStatsSummary(): RoomStatsSummary {
    let waitingRooms = 0;
    let publicWaitingRooms = 0;
    let playingRooms = 0;
    let playersInRooms = 0;

    for (const room of this.rooms.values()) {
      if (room.state === null && room.status === 'waiting') {
        if (room.seats.p1.connected) {
          waitingRooms += 1;
          playersInRooms += 1;
          if (room.isPublic) {
            publicWaitingRooms += 1;
          }
        }
      } else if (room.state && room.state.phase !== 'GAME_OVER') {
        playingRooms += 1;
        if (room.seats.p1.connected) playersInRooms += 1;
        if (room.seats.p2?.connected) playersInRooms += 1;
      }
    }

    return {
      activeRooms: waitingRooms + playingRooms,
      waitingRooms,
      publicWaitingRooms,
      playingRooms,
      playersInRooms,
    };
  }

  /**
   * Strict public projection for GET /api/rooms & Socket.IO rooms_updated.
   * NEVER exposes roomCode, deck lists, deck names, socket IDs, session tokens or IPs.
   */
  getPublicWaitingRooms(): PublicRoomSummary[] {
    const list: OnlineRoom[] = [];
    for (const room of this.rooms.values()) {
      if (
        room.isPublic &&
        room.status === 'waiting' &&
        room.state === null &&
        room.seats.p2 === null &&
        room.seats.p1.connected
      ) {
        list.push(room);
      }
    }

    list.sort((a, b) => b.createdAt - a.createdAt);

    return list.slice(0, MAX_PUBLIC_ROOMS_LIST).map((room) => ({
      publicId: room.publicId,
      roomName: room.roomName,
      hostName: room.hostName,
      tag: room.tag,
      deckType: room.deckType,
      createdAt: new Date(room.createdAt).toISOString(),
    }));
  }

  getActiveRoomCount(): number {
    return this.getRoomStatsSummary().activeRooms;
  }

  getRoom(roomCode: string): OnlineRoom | undefined {
    return this.rooms.get(roomCode.toUpperCase());
  }

  getSocketBinding(
    socketId: string
  ): { roomCode: string; seat: PlayerId } | undefined {
    return this.socketToRoom.get(socketId);
  }

  private generateUniqueRoomCode(): string {
    for (let attempt = 0; attempt < 20; attempt++) {
      let code = '';
      for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
        code += ROOM_CODE_ALPHABET[crypto.randomInt(0, ROOM_CODE_ALPHABET.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    return crypto.randomBytes(3).toString('hex').toUpperCase();
  }

  private toDeckList(payload: OnlineDeckPayload): DeckList {
    return {
      id: `online-${crypto.randomUUID().slice(0, 8)}`,
      name: payload.name,
      entries: payload.entries,
    };
  }

  createRoom(
    socketId: string,
    nickname: string,
    deckPayload: OnlineDeckPayload,
    metadata: CreateRoomMetadataOptions = {}
  ):
    | {
        ok: true;
        roomCode: string;
        publicId: string;
        isPublic: boolean;
        roomName: string;
        hostName: string;
        tag: PublicRoomTag;
        deckType: PublicRoomDeckType;
        sessionToken: string;
        seat: PlayerId;
      }
    | { ok: false; error: string } {
    const val = validateDeck(deckPayload.entries, this.cardMap);
    if (!val.isValid) {
      return {
        ok: false,
        error: `Deck inválido no servidor: ${val.errors.join(' ')}`,
      };
    }

    // Detach socket from any previous waiting room
    const removedPublic = this.detachWaitingSocket(socketId);

    const roomCode = this.generateUniqueRoomCode();
    const publicId = crypto.randomUUID();
    const sessionToken = crypto.randomUUID();
    const now = Date.now();

    const isPublic = metadata.isPublic === true;
    const hostName = sanitizeDisplayText(
      metadata.hostName ?? nickname,
      24,
      'Jogador 1'
    );
    const roomName = sanitizeDisplayText(metadata.roomName, 32, 'Mesa aberta');
    const tag = sanitizeRoomTag(metadata.tag);
    const deckType = classifyDeckType(deckPayload);

    const p1Seat: RoomSeat = {
      seat: 'p1',
      nickname: hostName,
      deck: this.toDeckList(deckPayload),
      sessionToken,
      socketId,
      connected: true,
      disconnectedAt: null,
      disconnectTimer: null,
    };

    const room: OnlineRoom = {
      roomCode,
      publicId,
      isPublic,
      roomName,
      hostName,
      tag,
      deckType,
      status: 'waiting',
      createdAt: now,
      lastActivityAt: now,
      seats: { p1: p1Seat, p2: null },
      state: null,
      chatHistory: [],
    };

    this.rooms.set(roomCode, room);
    if (isPublic) {
      this.publicIdToRoomCode.set(publicId, roomCode);
    }
    this.socketToRoom.set(socketId, { roomCode, seat: 'p1' });

    if (isPublic || removedPublic) {
      this.onRoomsChanged?.();
    }

    return {
      ok: true,
      roomCode,
      publicId,
      isPublic,
      roomName,
      hostName,
      tag,
      deckType,
      sessionToken,
      seat: 'p1',
    };
  }

  cancelWaitingRoom(
    socketId: string,
    roomCode: string,
    sessionToken: string
  ): { ok: true; wasPublic: boolean } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode.toUpperCase());
    if (!room) return { ok: true, wasPublic: false };
    if (room.state !== null) {
      return {
        ok: false,
        error: 'A partida já começou. Use "Desistir" para encerrar.',
      };
    }
    if (room.seats.p1.sessionToken !== sessionToken) {
      return { ok: false, error: 'Sessão inválida para cancelar esta sala.' };
    }
    const wasPublic = room.isPublic;
    this.deleteRoom(room.roomCode);
    this.socketToRoom.delete(socketId);
    if (wasPublic) {
      this.onRoomsChanged?.();
    }
    return { ok: true, wasPublic };
  }

  leaveRoom(
    socketId: string,
    roomCode?: string,
    sessionToken?: string
  ): { ok: true; roomCode?: string; wasPublic: boolean } | { ok: false; error: string } {
    const binding = this.socketToRoom.get(socketId);
    const targetCode = roomCode?.toUpperCase() ?? binding?.roomCode;
    if (!targetCode) {
      return { ok: true, wasPublic: false };
    }
    const room = this.rooms.get(targetCode);
    if (!room) {
      this.socketToRoom.delete(socketId);
      return { ok: true, wasPublic: false };
    }

    if (room.state === null) {
      // Waiting room: allow host to leave if socket matches or sessionToken matches
      const isHostSocket = room.seats.p1.socketId === socketId;
      const isHostToken =
        sessionToken !== undefined && room.seats.p1.sessionToken === sessionToken;
      if (!isHostSocket && !isHostToken) {
        return { ok: false, error: 'Sessão inválida para sair desta sala.' };
      }
      const wasPublic = room.isPublic;
      this.deleteRoom(room.roomCode);
      this.socketToRoom.delete(socketId);
      if (wasPublic) {
        this.onRoomsChanged?.();
      }
      return { ok: true, roomCode: room.roomCode, wasPublic };
    }

    // Active match: leaving acts as forfeit for that seat
    const seat = binding?.roomCode === room.roomCode ? binding.seat : null;
    if (!seat) {
      return { ok: false, error: 'Você não pertence a esta sala.' };
    }
    if (room.state.phase !== 'GAME_OVER') {
      room.state = forfeitMatch(room.state, seat, 'saiu da sala');
      room.status = 'finished';
      room.lastActivityAt = Date.now();
      this.onRoomUpdated(room);
    }
    return { ok: true, roomCode: room.roomCode, wasPublic: false };
  }

  private finalizeJoinRoom(
    room: OnlineRoom,
    socketId: string,
    nickname: string,
    deckPayload: OnlineDeckPayload
  ): {
    ok: true;
    room: OnlineRoom;
    roomCode: string;
    sessionToken: string;
    seat: PlayerId;
    wasPublic: boolean;
  } {
    // Atomically claim the room before any state construction so concurrent joins fail immediately
    const wasPublic = room.isPublic;
    room.status = 'playing';
    this.publicIdToRoomCode.delete(room.publicId);

    const removedOtherPublic = this.detachWaitingSocket(socketId);

    const cleanNickname = sanitizeDisplayText(nickname, 24, 'Jogador 2');
    const sessionToken = crypto.randomUUID();
    const p2Seat: RoomSeat = {
      seat: 'p2',
      nickname: cleanNickname,
      deck: this.toDeckList(deckPayload),
      sessionToken,
      socketId,
      connected: true,
      disconnectedAt: null,
      disconnectTimer: null,
    };

    room.seats.p2 = p2Seat;
    room.lastActivityAt = Date.now();
    this.socketToRoom.set(socketId, { roomCode: room.roomCode, seat: 'p2' });

    // Secure coin flip using crypto.randomInt for first server!
    const firstServer: PlayerId = secureRandomInt(2) === 0 ? 'p1' : 'p2';

    room.state = createInitialGameState({
      mode: 'online',
      p1Deck: room.seats.p1.deck,
      p2Deck: p2Seat.deck,
      cardMap: this.cardMap,
      p1Name: room.seats.p1.nickname,
      p2Name: p2Seat.nickname,
      firstServer,
      rng: secureRandomInt,
    });

    if (wasPublic || removedOtherPublic) {
      this.onRoomsChanged?.();
    }

    return {
      ok: true,
      room,
      roomCode: room.roomCode,
      sessionToken,
      seat: 'p2',
      wasPublic,
    };
  }

  joinRoom(
    socketId: string,
    roomCodeInput: string,
    nickname: string,
    deckPayload: OnlineDeckPayload
  ):
    | {
        ok: true;
        room: OnlineRoom;
        roomCode: string;
        sessionToken: string;
        seat: PlayerId;
      }
    | { ok: false; error: string } {
    const roomCode = roomCodeInput.toUpperCase();
    const room = this.rooms.get(roomCode);
    if (!room) {
      return {
        ok: false,
        error: `Sala "${roomCode}" não encontrada ou já expirada.`,
      };
    }
    if (
      room.status !== 'waiting' ||
      room.seats.p2 !== null ||
      room.state !== null
    ) {
      return { ok: false, error: `A sala "${roomCode}" já está cheia.` };
    }
    if (room.seats.p1.socketId === socketId) {
      return {
        ok: false,
        error: 'Você já é o anfitrião desta sala.',
      };
    }

    const val = validateDeck(deckPayload.entries, this.cardMap);
    if (!val.isValid) {
      return {
        ok: false,
        error: `Deck inválido no servidor: ${val.errors.join(' ')}`,
      };
    }

    return this.finalizeJoinRoom(room, socketId, nickname, deckPayload);
  }

  /**
   * Joins a public waiting room exclusively by its opaque `publicId`.
   * Rejects private rooms, started rooms, or unknown IDs with the same generic error.
   */
  joinPublicRoom(
    socketId: string,
    publicId: string,
    playerName: string,
    deckPayload: OnlineDeckPayload
  ):
    | {
        ok: true;
        room: OnlineRoom;
        roomCode: string;
        sessionToken: string;
        seat: PlayerId;
      }
    | { ok: false; error: string } {
    const roomCode = this.publicIdToRoomCode.get(publicId);
    if (!roomCode) {
      return {
        ok: false,
        error: 'Esta mesa não está mais disponível.',
      };
    }

    const room = this.rooms.get(roomCode);
    if (
      !room ||
      !room.isPublic ||
      room.status !== 'waiting' ||
      room.seats.p2 !== null ||
      room.state !== null ||
      !room.seats.p1.connected
    ) {
      this.publicIdToRoomCode.delete(publicId);
      return {
        ok: false,
        error: 'Esta mesa não está mais disponível.',
      };
    }

    if (room.seats.p1.socketId === socketId) {
      return {
        ok: false,
        error: 'Você não pode entrar na sua própria mesa.',
      };
    }

    const val = validateDeck(deckPayload.entries, this.cardMap);
    if (!val.isValid) {
      return {
        ok: false,
        error: `Deck inválido no servidor: ${val.errors.join(' ')}`,
      };
    }

    return this.finalizeJoinRoom(room, socketId, playerName, deckPayload);
  }

  reconnectRoom(
    socketId: string,
    roomCodeInput: string,
    sessionToken: string
  ):
    | { ok: true; room: OnlineRoom; seat: PlayerId; waitingForOpponent: boolean }
    | { ok: false; error: string } {
    const roomCode = roomCodeInput.toUpperCase();
    const room = this.rooms.get(roomCode);
    if (!room) {
      return { ok: false, error: 'Sala não encontrada ou já encerrada.' };
    }

    let matchedSeat: RoomSeat | null = null;
    if (room.seats.p1.sessionToken === sessionToken) {
      matchedSeat = room.seats.p1;
    } else if (room.seats.p2 && room.seats.p2.sessionToken === sessionToken) {
      matchedSeat = room.seats.p2;
    }

    if (!matchedSeat) {
      return { ok: false, error: 'Token de sessão inválido para esta sala.' };
    }

    // Clear old socket mapping & grace timer
    if (matchedSeat.socketId && matchedSeat.socketId !== socketId) {
      this.socketToRoom.delete(matchedSeat.socketId);
    }
    if (matchedSeat.disconnectTimer) {
      clearTimeout(matchedSeat.disconnectTimer);
      matchedSeat.disconnectTimer = null;
    }

    matchedSeat.socketId = socketId;
    matchedSeat.connected = true;
    matchedSeat.disconnectedAt = null;
    room.lastActivityAt = Date.now();
    this.socketToRoom.set(socketId, { roomCode, seat: matchedSeat.seat });

    if (room.isPublic && room.status === 'waiting' && room.state === null) {
      this.publicIdToRoomCode.set(room.publicId, room.roomCode);
      this.onRoomsChanged?.();
    }

    return {
      ok: true,
      room,
      seat: matchedSeat.seat,
      waitingForOpponent: room.state === null,
    };
  }

  handleDisconnect(socketId: string): void {
    const binding = this.socketToRoom.get(socketId);
    if (!binding) return;
    this.socketToRoom.delete(socketId);

    const room = this.rooms.get(binding.roomCode);
    if (!room) return;

    const seatObj = binding.seat === 'p1' ? room.seats.p1 : room.seats.p2;
    if (!seatObj || seatObj.socketId !== socketId) return;

    seatObj.socketId = null;
    seatObj.connected = false;
    seatObj.disconnectedAt = Date.now();
    room.lastActivityAt = Date.now();

    // Waiting room: remove from public listing immediately & schedule expiry if host doesn't reconnect
    if (!room.state) {
      if (room.isPublic) {
        this.publicIdToRoomCode.delete(room.publicId);
        this.onRoomsChanged?.();
      }
      if (seatObj.disconnectTimer) {
        clearTimeout(seatObj.disconnectTimer);
      }
      seatObj.disconnectTimer = setTimeout(() => {
        const latestRoom = this.rooms.get(binding.roomCode);
        if (!latestRoom || latestRoom.state !== null) return;
        if (latestRoom.seats.p1.connected) return;
        const wasPublic = latestRoom.isPublic;
        this.deleteRoom(binding.roomCode);
        if (wasPublic) this.onRoomsChanged?.();
        this.onStatsChanged?.();
      }, DISCONNECT_GRACE_MS);
      seatObj.disconnectTimer.unref();
      return;
    }

    if (room.state.phase === 'GAME_OVER') {
      return;
    }

    // Start 60s grace period before declaring W.O. victory for opponent
    if (seatObj.disconnectTimer) {
      clearTimeout(seatObj.disconnectTimer);
    }
    seatObj.disconnectTimer = setTimeout(() => {
      const latestRoom = this.rooms.get(binding.roomCode);
      if (!latestRoom || !latestRoom.state) return;
      if (latestRoom.state.phase === 'GAME_OVER') return;
      const latestSeat =
        binding.seat === 'p1' ? latestRoom.seats.p1 : latestRoom.seats.p2;
      if (!latestSeat || latestSeat.connected) return;

      latestRoom.state = forfeitMatch(
        latestRoom.state,
        binding.seat,
        'desconectou e não retornou em 60 segundos (W.O.)'
      );
      latestRoom.status = 'finished';
      latestRoom.lastActivityAt = Date.now();
      this.onRoomUpdated(latestRoom);
      this.onStatsChanged?.();
    }, DISCONNECT_GRACE_MS);

    // Notify opponent immediately that this player disconnected
    this.onRoomUpdated(room);
  }

  /**
   * Zero-Trust Authoritative Intent Handler.
   * Rejects any illegal/out-of-turn/forged action cleanly without mutating state.
   */
  handleGameAction(
    socketId: string,
    action: OnlineGameAction
  ): { ok: true; room: OnlineRoom } | { ok: false; error: string } {
    const binding = this.socketToRoom.get(socketId);
    if (!binding) {
      return { ok: false, error: 'Você não está conectado a nenhuma sala.' };
    }

    const room = this.rooms.get(binding.roomCode);
    if (!room || !room.state) {
      return { ok: false, error: 'A partida ainda não foi iniciada.' };
    }

    const seat = binding.seat;
    const state = room.state;

    if (state.phase === 'GAME_OVER') {
      return { ok: false, error: 'A partida já foi encerrada.' };
    }

    // 1. CONCEDE (allowed at any time during an active match)
    if (action.type === 'CONCEDE') {
      room.state = forfeitMatch(state, seat, 'desistiu da partida');
      room.status = 'finished';
      room.lastActivityAt = Date.now();
      return { ok: true, room };
    }

    // 2. MULLIGAN_SUBMIT (either player can submit their own Mulligan once during MULLIGAN)
    if (action.type === 'MULLIGAN_SUBMIT') {
      if (state.phase !== 'MULLIGAN') {
        return { ok: false, error: 'A fase de Mulligan já terminou.' };
      }
      const player = state.players[seat];
      if (player.mulliganDone) {
        return { ok: false, error: 'Você já concluiu o seu Mulligan.' };
      }
      // Verify every submitted cardUid is genuinely in this player's hand
      const handUidSet = new Set(player.hand.map((c) => c.uid));
      const uniqueUids = Array.from(new Set(action.cardUids));
      for (const uid of uniqueUids) {
        if (!handUidSet.has(uid)) {
          return {
            ok: false,
            error: 'Carta inválida informada para o Mulligan.',
          };
        }
      }
      room.state = applyMulligan(state, seat, uniqueUids, secureRandomInt);
      room.lastActivityAt = Date.now();
      return { ok: true, room };
    }

    // 3. RESOLVE_PROMPT / PAY_GUTS_AND_ACTIVATE
    if (
      action.type === 'RESOLVE_PROMPT' ||
      action.type === 'PAY_GUTS_AND_ACTIVATE'
    ) {
      const prompt = state.pendingPrompt;
      if (!prompt) {
        return { ok: false, error: 'Não há nenhum efeito pendente no momento.' };
      }
      if (prompt.playerId !== seat) {
        return {
          ok: false,
          error: 'Aguarde o oponente resolver o efeito pendente.',
        };
      }

      const response =
        action.type === 'PAY_GUTS_AND_ACTIVATE'
          ? ({ type: 'CHOOSE_OPTION', optionId: action.optionId } as const)
          : action.response;

      if (prompt.type === 'CHOOSE_OPTION') {
        if (response.type !== 'CHOOSE_OPTION') {
          return { ok: false, error: 'Resposta inválida para escolha de efeito.' };
        }
        const opt = prompt.options.find((o) => o.id === response.optionId);
        if (!opt) {
          return { ok: false, error: 'Opção de habilidade inexistente.' };
        }
        if (opt.disabled) {
          return {
            ok: false,
            error:
              opt.disabledReason ??
              'Você não possui Guts ou cartas suficientes para ativar esta habilidade.',
          };
        }
      } else {
        if (response.type !== 'SELECT_CARDS') {
          return { ok: false, error: 'Resposta inválida para seleção de cartas.' };
        }
        const uniqueSelected = Array.from(new Set(response.selectedUids));
        if (
          uniqueSelected.length < prompt.minPick ||
          uniqueSelected.length > prompt.maxPick
        ) {
          return {
            ok: false,
            error: `Selecione entre ${prompt.minPick} e ${prompt.maxPick} carta(s).`,
          };
        }
        const allowed = new Set(prompt.matchingUids);
        for (const uid of uniqueSelected) {
          if (!allowed.has(uid)) {
            return {
              ok: false,
              error: 'Uma das cartas selecionadas não atende ao filtro do efeito.',
            };
          }
        }
      }

      room.state = resolvePendingPrompt(state, response, secureRandomInt);
      if (room.state.phase === 'GAME_OVER') room.status = 'finished';
      room.lastActivityAt = Date.now();
      return { ok: true, room };
    }

    // All remaining actions require no open pendingPrompt and activePlayer === seat
    if (state.pendingPrompt !== null) {
      return {
        ok: false,
        error: 'Resolva o efeito pendente antes de realizar outra ação.',
      };
    }

    if (state.activePlayer !== seat) {
      return { ok: false, error: 'Não é a sua vez de jogar nesta fase.' };
    }

    // 4. PLAY_CARD
    if (action.type === 'PLAY_CARD') {
      const player = state.players[seat];
      const inst = player.hand.find((c) => c.uid === action.cardUid);
      if (!inst) {
        return {
          ok: false,
          error: 'Esta carta não está na sua mão.',
        };
      }
      const check = getCardPlayability(state, seat, inst);
      if (!check.playable) {
        return {
          ok: false,
          error: check.reason ?? 'Jogada não permitida nesta fase.',
        };
      }

      room.state = playCardFromHand(state, seat, inst.uid, secureRandomInt);
      if (room.state.phase === 'GAME_OVER') room.status = 'finished';
      room.lastActivityAt = Date.now();
      return { ok: true, room };
    }

    // 5. CHOOSE_DEFENSE_MODE (strict official rule: ONLY allowed in DEFENSE_CHOICE against ATTACK!)
    if (action.type === 'CHOOSE_DEFENSE_MODE') {
      if (action.mode === 'BLOCK') {
        if (
          state.phase !== 'DEFENSE_CHOICE' ||
          state.incomingSource !== 'ATTACK'
        ) {
          return {
            ok: false,
            error:
              'Não é permitido escolher Bloqueio contra Saque ou retorno de Bloqueio.',
          };
        }
        room.state = chooseDefenseMode(state, 'BLOCK', secureRandomInt);
        room.lastActivityAt = Date.now();
        return { ok: true, room };
      }
      if (state.phase === 'DEFENSE_CHOICE') {
        room.state = chooseDefenseMode(state, 'RECEIVE', secureRandomInt);
        room.lastActivityAt = Date.now();
        return { ok: true, room };
      }
      return { ok: false, error: 'Escolha de defesa indisponível nesta fase.' };
    }

    // 6. SEND_SERVE / CONFIRM_BLOCK / CONFIRM_PHASE
    if (
      action.type === 'SEND_SERVE' ||
      action.type === 'CONFIRM_BLOCK' ||
      action.type === 'CONFIRM_PHASE'
    ) {
      if (action.type === 'SEND_SERVE' && state.phase !== 'SERVE') {
        return { ok: false, error: 'Você não está na fase de Saque.' };
      }
      if (action.type === 'CONFIRM_BLOCK' && state.phase !== 'BLOCK') {
        return { ok: false, error: 'Você não está na fase de Bloqueio.' };
      }

      const powers = computeLivePowers(state);
      if (!powers.canConfirmPhase) {
        return {
          ok: false,
          error:
            state.phase === 'RECEIVE'
              ? `Sua Recepção (${powers.receivePower}) ainda é menor que a Ofensiva (${powers.incomingOffense}).`
              : state.phase === 'BLOCK'
                ? `Seu Bloqueio (${powers.blockPower}) ainda é menor que o Ataque (${powers.incomingOffense}).`
                : 'Posicione uma carta válida antes de confirmar a fase.',
        };
      }

      room.state = advancePhase(state, secureRandomInt);
      if (room.state.phase === 'GAME_OVER') room.status = 'finished';
      room.lastActivityAt = Date.now();
      return { ok: true, room };
    }

    // 7. PASS_OR_LOST
    if (action.type === 'PASS_OR_LOST') {
      if (state.phase === 'MULLIGAN' || state.phase === 'SETUP') {
        return { ok: false, error: 'Não é possível conceder ponto nesta fase.' };
      }
      room.state = concedePoint(
        state,
        seat,
        'passou / concedeu o ponto',
        secureRandomInt
      );
      if (room.state.phase === 'GAME_OVER') room.status = 'finished';
      room.lastActivityAt = Date.now();
      return { ok: true, room };
    }

    return { ok: false, error: 'Ação desconhecida ou não permitida.' };
  }

  addChatMessage(
    socketId: string,
    rawText: unknown
  ):
    | { ok: true; room: OnlineRoom; message: RoomChatMessage }
    | { ok: false; error: string; ignore?: boolean } {
    const binding = this.socketToRoom.get(socketId);
    if (!binding) {
      return { ok: false, error: 'Você não está em nenhuma sala ativa.' };
    }
    const room = this.rooms.get(binding.roomCode);
    if (!room) {
      return { ok: false, error: 'Sala não encontrada ou já encerrada.' };
    }
    const seatObj = binding.seat === 'p1' ? room.seats.p1 : room.seats.p2;
    if (!seatObj || seatObj.socketId !== socketId) {
      return { ok: false, error: 'Sessão inválida para enviar mensagem.' };
    }

    const text = sanitizeChatText(rawText);
    if (!text) {
      return { ok: false, error: 'Mensagem vazia.', ignore: true };
    }

    const message: RoomChatMessage = {
      id: crypto.randomUUID(),
      seat: binding.seat,
      senderName: seatObj.nickname || (binding.seat === 'p1' ? 'P1' : 'P2'),
      text,
      createdAt: new Date().toISOString(),
    };

    room.chatHistory.push(message);
    if (room.chatHistory.length > MAX_CHAT_HISTORY) {
      room.chatHistory.splice(0, room.chatHistory.length - MAX_CHAT_HISTORY);
    }
    room.lastActivityAt = Date.now();

    return { ok: true, room, message };
  }

  getSanitizedStateForSeat(room: OnlineRoom, seat: PlayerId): GameState | null {
    if (!room.state) return null;
    return sanitizeStateForPlayer(room.state, seat, {
      p1: room.seats.p1.connected,
      p2: room.seats.p2?.connected ?? false,
    });
  }

  getOpponentDisconnectDeadline(room: OnlineRoom, seat: PlayerId): number | null {
    const oppSeatId = getOpponent(seat);
    const oppSeat = oppSeatId === 'p1' ? room.seats.p1 : room.seats.p2;
    if (!oppSeat || oppSeat.connected || !oppSeat.disconnectedAt) return null;
    return oppSeat.disconnectedAt + DISCONNECT_GRACE_MS;
  }

  private detachWaitingSocket(socketId: string): boolean {
    const prev = this.socketToRoom.get(socketId);
    if (!prev) return false;
    const prevRoom = this.rooms.get(prev.roomCode);
    let removedPublic = false;
    if (prevRoom && prevRoom.state === null && prev.seat === 'p1') {
      removedPublic = prevRoom.isPublic;
      this.deleteRoom(prev.roomCode);
    }
    this.socketToRoom.delete(socketId);
    return removedPublic;
  }

  private deleteRoom(roomCode: string): void {
    const room = this.rooms.get(roomCode);
    if (!room) return;
    if (room.seats.p1.disconnectTimer) clearTimeout(room.seats.p1.disconnectTimer);
    if (room.seats.p2?.disconnectTimer) clearTimeout(room.seats.p2.disconnectTimer);
    if (room.seats.p1.socketId) this.socketToRoom.delete(room.seats.p1.socketId);
    if (room.seats.p2?.socketId) this.socketToRoom.delete(room.seats.p2.socketId);
    this.publicIdToRoomCode.delete(room.publicId);
    this.rooms.delete(roomCode);
  }

  private cleanupInactiveRooms(): void {
    const now = Date.now();
    let removed = false;
    let removedPublic = false;
    for (const [code, room] of this.rooms.entries()) {
      if (now - room.lastActivityAt > ROOM_INACTIVE_TTL_MS) {
        if (room.isPublic && room.status === 'waiting') removedPublic = true;
        this.deleteRoom(code);
        removed = true;
      }
    }
    if (removedPublic) {
      this.onRoomsChanged?.();
    }
    if (removed) {
      this.onStatsChanged?.();
    }
  }

  destroy(): void {
    clearInterval(this.cleanupInterval);
    for (const code of Array.from(this.rooms.keys())) {
      this.deleteRoom(code);
    }
  }
}
