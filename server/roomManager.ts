import crypto from 'node:crypto';
import type { Card } from '../shared/types/card.js';
import type {
  DeckList,
  GameState,
  OnlineDeckPayload,
  OnlineGameAction,
  PlayerId,
  RandomIntFn,
} from '../shared/types/game.js';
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

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 6;
const DISCONNECT_GRACE_MS = 60_000; // 60s grace period before W.O.
const ROOM_INACTIVE_TTL_MS = 30 * 60_000; // 30 minutes inactivity cleanup

const secureRandomInt: RandomIntFn = (maxExclusive: number) => {
  if (maxExclusive <= 1) return 0;
  return crypto.randomInt(0, maxExclusive);
};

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

export interface OnlineRoom {
  roomCode: string;
  createdAt: number;
  lastActivityAt: number;
  seats: {
    p1: RoomSeat;
    p2: RoomSeat | null;
  };
  state: GameState | null;
}

export type RoomBroadcastFn = (room: OnlineRoom) => void;
export type StatsChangedFn = () => void;

export interface RoomStatsSummary {
  activeRooms: number;
  waitingRooms: number;
  playingRooms: number;
  playersInRooms: number;
}

export class RoomManager {
  private readonly rooms = new Map<string, OnlineRoom>();
  private readonly socketToRoom = new Map<
    string,
    { roomCode: string; seat: PlayerId }
  >();
  private readonly cardMap: Map<string, Card>;
  private readonly onRoomUpdated: RoomBroadcastFn;
  private readonly onStatsChanged?: StatsChangedFn;
  private readonly cleanupInterval: NodeJS.Timeout;

  constructor(
    cardMap: Map<string, Card>,
    onRoomUpdated: RoomBroadcastFn,
    onStatsChanged?: StatsChangedFn
  ) {
    this.cardMap = cardMap;
    this.onRoomUpdated = onRoomUpdated;
    this.onStatsChanged = onStatsChanged;

    // Periodic GC for inactive/abandoned rooms (> 30 min)
    this.cleanupInterval = setInterval(() => {
      this.cleanupInactiveRooms();
    }, 60_000);
    this.cleanupInterval.unref();
  }

  getRoomStatsSummary(): RoomStatsSummary {
    let waitingRooms = 0;
    let playingRooms = 0;
    let playersInRooms = 0;

    for (const room of this.rooms.values()) {
      if (room.state === null) {
        // Waiting room: only count as active/waiting while host is connected
        if (room.seats.p1.connected) {
          waitingRooms += 1;
          playersInRooms += 1;
        }
      } else if (room.state.phase !== 'GAME_OVER') {
        playingRooms += 1;
        if (room.seats.p1.connected) playersInRooms += 1;
        if (room.seats.p2?.connected) playersInRooms += 1;
      }
    }

    return {
      activeRooms: waitingRooms + playingRooms,
      waitingRooms,
      playingRooms,
      playersInRooms,
    };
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
    deckPayload: OnlineDeckPayload
  ):
    | { ok: true; roomCode: string; sessionToken: string; seat: PlayerId }
    | { ok: false; error: string } {
    const val = validateDeck(deckPayload.entries, this.cardMap);
    if (!val.isValid) {
      return {
        ok: false,
        error: `Deck inválido no servidor: ${val.errors.join(' ')}`,
      };
    }

    // Detach socket from any previous waiting room
    this.detachWaitingSocket(socketId);

    const roomCode = this.generateUniqueRoomCode();
    const sessionToken = crypto.randomUUID();
    const now = Date.now();

    const p1Seat: RoomSeat = {
      seat: 'p1',
      nickname: nickname.trim(),
      deck: this.toDeckList(deckPayload),
      sessionToken,
      socketId,
      connected: true,
      disconnectedAt: null,
      disconnectTimer: null,
    };

    const room: OnlineRoom = {
      roomCode,
      createdAt: now,
      lastActivityAt: now,
      seats: { p1: p1Seat, p2: null },
      state: null,
    };

    this.rooms.set(roomCode, room);
    this.socketToRoom.set(socketId, { roomCode, seat: 'p1' });

    return { ok: true, roomCode, sessionToken, seat: 'p1' };
  }

  cancelWaitingRoom(
    socketId: string,
    roomCode: string,
    sessionToken: string
  ): { ok: true } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode.toUpperCase());
    if (!room) return { ok: true };
    if (room.state !== null) {
      return {
        ok: false,
        error: 'A partida já começou. Use "Desistir" para encerrar.',
      };
    }
    if (room.seats.p1.sessionToken !== sessionToken) {
      return { ok: false, error: 'Sessão inválida para cancelar esta sala.' };
    }
    this.deleteRoom(room.roomCode);
    this.socketToRoom.delete(socketId);
    return { ok: true };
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
    if (room.seats.p2 !== null || room.state !== null) {
      return { ok: false, error: `A sala "${roomCode}" já está cheia.` };
    }

    const val = validateDeck(deckPayload.entries, this.cardMap);
    if (!val.isValid) {
      return {
        ok: false,
        error: `Deck inválido no servidor: ${val.errors.join(' ')}`,
      };
    }

    this.detachWaitingSocket(socketId);

    const sessionToken = crypto.randomUUID();
    const p2Seat: RoomSeat = {
      seat: 'p2',
      nickname: nickname.trim(),
      deck: this.toDeckList(deckPayload),
      sessionToken,
      socketId,
      connected: true,
      disconnectedAt: null,
      disconnectTimer: null,
    };

    room.seats.p2 = p2Seat;
    room.lastActivityAt = Date.now();
    this.socketToRoom.set(socketId, { roomCode, seat: 'p2' });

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

    return { ok: true, room, roomCode, sessionToken, seat: 'p2' };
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

    // If game hasn't started yet, keep room alive briefly so host can refresh/reconnect
    if (!room.state || room.state.phase === 'GAME_OVER') {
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
      room.lastActivityAt = Date.now();
      return { ok: true, room };
    }

    return { ok: false, error: 'Ação desconhecida ou não permitida.' };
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

  private detachWaitingSocket(socketId: string): void {
    const prev = this.socketToRoom.get(socketId);
    if (!prev) return;
    const prevRoom = this.rooms.get(prev.roomCode);
    if (prevRoom && prevRoom.state === null && prev.seat === 'p1') {
      this.deleteRoom(prev.roomCode);
    }
    this.socketToRoom.delete(socketId);
  }

  private deleteRoom(roomCode: string): void {
    const room = this.rooms.get(roomCode);
    if (!room) return;
    if (room.seats.p1.disconnectTimer) clearTimeout(room.seats.p1.disconnectTimer);
    if (room.seats.p2?.disconnectTimer) clearTimeout(room.seats.p2.disconnectTimer);
    if (room.seats.p1.socketId) this.socketToRoom.delete(room.seats.p1.socketId);
    if (room.seats.p2?.socketId) this.socketToRoom.delete(room.seats.p2.socketId);
    this.rooms.delete(roomCode);
  }

  private cleanupInactiveRooms(): void {
    const now = Date.now();
    let removed = false;
    for (const [code, room] of this.rooms.entries()) {
      if (now - room.lastActivityAt > ROOM_INACTIVE_TTL_MS) {
        this.deleteRoom(code);
        removed = true;
      }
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
