import { create } from 'zustand';
import { PREBUILT_DECKS } from '../../shared/data/prebuiltDecks.js';
import { executeBotStep } from '../../shared/engine/botAi.js';
import { validateDeck } from '../../shared/engine/deckValidator.js';
import {
  applyManualAddGutsToZone,
  applyManualDraw,
  applyManualPowerAdjustment,
  openManualPrompt,
  resolvePendingPrompt,
} from '../../shared/engine/effectResolver.js';
import {
  advancePhase,
  applyMulligan,
  chooseDefenseMode,
  concedePoint,
  createInitialGameState,
  playCardFromHand,
} from '../../shared/engine/rallyMachine.js';
import type { Card } from '../../shared/types/card.js';
import type { PowerStatKey, PromptResponse } from '../../shared/types/effects.js';
import type {
  BotDifficulty,
  DeckEntry,
  DeckList,
  GameMode,
  GameState,
  GutsZoneKey,
  PlayerId,
} from '../../shared/types/game.js';
import {
  type CreateRoomMetadata,
  type OnlineConnectionStatus,
  onlineSocket,
  type PublicRoomTag,
  type RoomChatMessage,
} from '../services/onlineSocket';
import { fetchCardCatalog } from '../services/cardCatalog';

export type AppTab = 'HOME' | 'PLAY' | 'DECKBUILDER' | 'DATABASE';

const CUSTOM_DECKS_STORAGE_KEY = 'vobaca-sim-custom-decks-v1';
const ONLINE_SESSION_KEY = 'vobaca-sim-online-session-v1';

const EMPTY_CARDS: Card[] = [];
const EMPTY_CARD_MAP = new Map<string, Card>();

function loadCustomDecks(): DeckList[] {
  try {
    const raw = localStorage.getItem(CUSTOM_DECKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (d): d is DeckList =>
        typeof d === 'object' &&
        d !== null &&
        typeof d.id === 'string' &&
        typeof d.name === 'string' &&
        Array.isArray(d.entries)
    );
  } catch {
    return [];
  }
}

function persistCustomDecks(decks: DeckList[]) {
  try {
    const custom = decks.filter((d) => !d.isPrebuilt);
    localStorage.setItem(CUSTOM_DECKS_STORAGE_KEY, JSON.stringify(custom));
  } catch {
    // ignore storage errors
  }
}

interface SavedOnlineSession {
  roomCode: string;
  sessionToken: string;
}

function loadSavedOnlineSession(): SavedOnlineSession | null {
  try {
    const raw = sessionStorage.getItem(ONLINE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      typeof parsed.roomCode === 'string' &&
      typeof parsed.sessionToken === 'string'
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function saveOnlineSession(session: SavedOnlineSession | null): void {
  try {
    if (!session) {
      sessionStorage.removeItem(ONLINE_SESSION_KEY);
    } else {
      sessionStorage.setItem(ONLINE_SESSION_KEY, JSON.stringify(session));
    }
  } catch {
    // ignore
  }
}

const INITIAL_DECKS: DeckList[] = [...PREBUILT_DECKS, ...loadCustomDecks()];

interface GameStore {
  activeTab: AppTab;
  setActiveTab: (tab: AppTab) => void;
  databaseCardIdFilter: string[] | null;
  databaseCardIdFilterLabel: string | null;
  openDatabaseWithCardIds: (cardIds: string[], label?: string) => void;
  clearDatabaseCardIdFilter: () => void;

  cards: Card[];
  cardMap: Map<string, Card>;
  catalogLoaded: boolean;
  catalogLoading: boolean;
  catalogError: string | null;
  loadCardCatalog: () => Promise<void>;

  hoveredCard: Card | null;
  pinnedCard: Card | null;
  zoomModalCard: Card | null;
  setHoveredCard: (card: Card | null) => void;
  setPinnedCard: (card: Card | null) => void;
  openZoomModal: (card: Card | null) => void;

  decks: DeckList[];
  editingDeckId: string;
  selectedP1DeckId: string;
  selectedP2DeckId: string;
  selectedMode: GameMode;
  selectedBotDifficulty: BotDifficulty;
  setSelectedP1DeckId: (deckId: string) => void;
  setSelectedP2DeckId: (deckId: string) => void;
  setSelectedMode: (mode: GameMode) => void;
  setSelectedBotDifficulty: (difficulty: BotDifficulty) => void;
  selectEditingDeck: (deckId: string) => void;
  openDeckInBuilder: (deckId: string) => void;
  createCustomDeck: (name?: string, baseEntries?: DeckEntry[]) => string;
  duplicateDeck: (deckId: string) => string;
  deleteDeck: (deckId: string) => void;
  renameEditingDeck: (name: string) => void;
  addCardToEditingDeck: (cardId: string) => void;
  removeCardFromEditingDeck: (cardId: string) => void;
  setEditingDeckEntries: (entries: DeckEntry[], newName?: string) => void;

  // Online Multiplayer State
  onlineStatus: OnlineConnectionStatus;
  onlineRoomCode: string | null;
  onlineRoomIsPublic: boolean;
  onlineRoomName: string | null;
  onlineRoomTag: PublicRoomTag | null;
  onlineSeat: PlayerId | null;
  onlineSessionToken: string | null;
  onlineWaitingForOpponent: boolean;
  onlineError: string | null;
  onlineChatMessages: RoomChatMessage[];
  opponentDisconnectedUntil: number | null;
  connectOnlineServer: () => void;
  tryAutoReconnectOnline: () => void;
  createOnlineRoom: (
    nickname: string,
    deckId?: string,
    meta?: CreateRoomMetadata
  ) => void;
  cancelOnlineRoom: () => void;
  joinOnlineRoom: (roomCode: string, nickname: string, deckId?: string) => void;
  joinPublicOnlineRoom: (
    publicId: string,
    nickname: string,
    deckId?: string
  ) => void;
  sendOnlineChatMessage: (text: string) => void;
  forfeitOnlineMatch: () => void;
  clearOnlineError: () => void;

  // Active Match State (null until user explicitly starts a match)
  game: GameState | null;
  showIntervalToast: boolean;
  startNewMatch: (opts?: {
    mode?: 'vs-bot' | 'local-2p';
    botDifficulty?: BotDifficulty;
    p1DeckId?: string;
    p2DeckId?: string;
    firstServer?: PlayerId | 'random';
  }) => { ok: boolean; error?: string };
  exitMatchToLobby: () => void;
  submitMulligan: (playerId: PlayerId, cardUidsToReturn: string[]) => void;
  chooseDefense: (mode: 'RECEIVE' | 'BLOCK') => void;
  playCard: (playerId: PlayerId, cardUid: string) => void;
  confirmPhase: () => void;
  concedeActivePoint: (reason?: string) => void;
  stepBot: () => void;
  dismissIntervalToast: () => void;

  // Effect Queue & PendingPrompt actions + Manual Fallback (disabled in Online!)
  resolvePrompt: (response: PromptResponse) => void;
  manualAdjustPower: (stat: PowerStatKey, delta: number) => void;
  manualDrawCard: (count?: number) => void;
  manualAddGutsToZone: (zone: GutsZoneKey) => void;
  triggerManualPrompt: (
    kind:
      | 'search-top'
      | 'hand-to-drop'
      | 'hand-to-guts'
      | 'drop-to-hand'
      | 'event-to-hand',
    opts?: { filterSchool?: string; targetZone?: GutsZoneKey }
  ) => void;
}

export const useGameStore = create<GameStore>((set, get) => ({
  activeTab: 'HOME',
  setActiveTab: (activeTab) => set({ activeTab }),
  databaseCardIdFilter: null,
  databaseCardIdFilterLabel: null,
  openDatabaseWithCardIds: (cardIds, label) =>
    set({
      databaseCardIdFilter: cardIds.length > 0 ? [...cardIds] : null,
      databaseCardIdFilterLabel: label ?? null,
      activeTab: 'DATABASE',
    }),
  clearDatabaseCardIdFilter: () =>
    set({
      databaseCardIdFilter: null,
      databaseCardIdFilterLabel: null,
    }),

  cards: EMPTY_CARDS,
  cardMap: EMPTY_CARD_MAP,
  catalogLoaded: false,
  catalogLoading: false,
  catalogError: null,

  loadCardCatalog: async () => {
    if (get().catalogLoaded || get().catalogLoading) return;
    set({ catalogLoading: true, catalogError: null });
    try {
      const { cards, cardMap } = await fetchCardCatalog();
      set({
        cards,
        cardMap,
        catalogLoaded: true,
        catalogLoading: false,
        catalogError: null,
      });
    } catch (err) {
      set({
        catalogLoading: false,
        catalogError:
          err instanceof Error
            ? err.message
            : 'Erro ao carregar o catálogo de cartas.',
      });
    }
  },

  hoveredCard: null,
  pinnedCard: null,
  zoomModalCard: null,
  setHoveredCard: (hoveredCard) => set({ hoveredCard }),
  setPinnedCard: (pinnedCard) => set({ pinnedCard }),
  openZoomModal: (zoomModalCard) => set({ zoomModalCard }),

  decks: INITIAL_DECKS,
  editingDeckId: PREBUILT_DECKS[0].id,
  selectedP1DeckId: PREBUILT_DECKS[0].id,
  selectedP2DeckId: PREBUILT_DECKS[1].id,
  selectedMode: 'vs-bot',
  selectedBotDifficulty: 'normal',

  setSelectedP1DeckId: (selectedP1DeckId) => set({ selectedP1DeckId }),
  setSelectedP2DeckId: (selectedP2DeckId) => set({ selectedP2DeckId }),
  setSelectedMode: (selectedMode) => set({ selectedMode }),
  setSelectedBotDifficulty: (selectedBotDifficulty) =>
    set({ selectedBotDifficulty }),

  selectEditingDeck: (deckId) => set({ editingDeckId: deckId }),

  openDeckInBuilder: (deckId) =>
    set({ editingDeckId: deckId, activeTab: 'DECKBUILDER' }),

  createCustomDeck: (name, baseEntries) => {
    const id = `custom-${Date.now().toString(36)}`;
    const newDeck: DeckList = {
      id,
      name: name?.trim() || 'Meu Deck Customizado',
      description: 'Deck customizado de Vobaca!! BREAK',
      isPrebuilt: false,
      entries: baseEntries ? baseEntries.map((e) => ({ ...e })) : [],
    };
    const nextDecks = [...get().decks, newDeck];
    persistCustomDecks(nextDecks);
    set({ decks: nextDecks, editingDeckId: id });
    return id;
  },

  duplicateDeck: (deckId) => {
    const source = get().decks.find((d) => d.id === deckId);
    if (!source) return get().editingDeckId;
    return get().createCustomDeck(`${source.name} (Cópia)`, source.entries);
  },

  deleteDeck: (deckId) => {
    const target = get().decks.find((d) => d.id === deckId);
    if (!target || target.isPrebuilt) return;
    const nextDecks = get().decks.filter((d) => d.id !== deckId);
    persistCustomDecks(nextDecks);
    const fallbackId = nextDecks[0]?.id ?? PREBUILT_DECKS[0].id;
    set((state) => ({
      decks: nextDecks,
      editingDeckId:
        state.editingDeckId === deckId ? fallbackId : state.editingDeckId,
      selectedP1DeckId:
        state.selectedP1DeckId === deckId ? fallbackId : state.selectedP1DeckId,
      selectedP2DeckId:
        state.selectedP2DeckId === deckId
          ? PREBUILT_DECKS[1].id
          : state.selectedP2DeckId,
    }));
  },

  renameEditingDeck: (name) => {
    const { decks, editingDeckId } = get();
    const current = decks.find((d) => d.id === editingDeckId);
    if (!current || current.isPrebuilt) return;
    const nextDecks = decks.map((d) =>
      d.id === editingDeckId ? { ...d, name } : d
    );
    persistCustomDecks(nextDecks);
    set({ decks: nextDecks });
  },

  addCardToEditingDeck: (cardId) => {
    const { decks, editingDeckId, cardMap } = get();
    const card = cardMap.get(cardId);
    if (!card) return;

    let targetId = editingDeckId;
    let workingDecks = decks;
    const current = decks.find((d) => d.id === editingDeckId);
    if (!current) return;

    if (current.isPrebuilt) {
      targetId = get().duplicateDeck(current.id);
      workingDecks = get().decks;
    }

    const deck = workingDecks.find((d) => d.id === targetId)!;
    const existing = deck.entries.find((e) => e.cardId === cardId);
    const nextEntries = existing
      ? deck.entries.map((e) =>
          e.cardId === cardId ? { ...e, count: e.count + 1 } : e
        )
      : [...deck.entries, { cardId, count: 1 }];

    const nextDecks = workingDecks.map((d) =>
      d.id === targetId ? { ...d, entries: nextEntries } : d
    );
    persistCustomDecks(nextDecks);
    set({ decks: nextDecks, editingDeckId: targetId });
  },

  removeCardFromEditingDeck: (cardId) => {
    const { decks, editingDeckId } = get();
    let targetId = editingDeckId;
    let workingDecks = decks;
    const current = decks.find((d) => d.id === editingDeckId);
    if (!current) return;

    if (current.isPrebuilt) {
      targetId = get().duplicateDeck(current.id);
      workingDecks = get().decks;
    }

    const deck = workingDecks.find((d) => d.id === targetId)!;
    const nextEntries = deck.entries
      .map((e) => (e.cardId === cardId ? { ...e, count: e.count - 1 } : e))
      .filter((e) => e.count > 0);

    const nextDecks = workingDecks.map((d) =>
      d.id === targetId ? { ...d, entries: nextEntries } : d
    );
    persistCustomDecks(nextDecks);
    set({ decks: nextDecks, editingDeckId: targetId });
  },

  setEditingDeckEntries: (entries, newName) => {
    const { decks, editingDeckId } = get();
    const current = decks.find((d) => d.id === editingDeckId);
    if (!current || current.isPrebuilt) {
      get().createCustomDeck(newName ?? 'Deck Importado', entries);
      return;
    }
    const nextDecks = decks.map((d) =>
      d.id === editingDeckId
        ? { ...d, name: newName?.trim() || d.name, entries }
        : d
    );
    persistCustomDecks(nextDecks);
    set({ decks: nextDecks });
  },

  // ==========================================================================
  // ONLINE MULTIPLAYER (SERVER-AUTHORITATIVE SOCKET.IO)
  // ==========================================================================
  onlineStatus: 'idle',
  onlineRoomCode: null,
  onlineRoomIsPublic: false,
  onlineRoomName: null,
  onlineRoomTag: null,
  onlineSeat: null,
  onlineSessionToken: null,
  onlineWaitingForOpponent: false,
  onlineError: null,
  onlineChatMessages: [],
  opponentDisconnectedUntil: null,

  connectOnlineServer: () => {
    onlineSocket.connect({
      onStatusChange: (status) => {
        const prevStatus = get().onlineStatus;
        set({ onlineStatus: status });
        if (status === 'connected') {
          const saved = loadSavedOnlineSession();
          const st = get();
          if (
            saved &&
            (!st.game || prevStatus === 'reconnecting' || prevStatus === 'offline')
          ) {
            onlineSocket.emitReconnectRoom(saved.roomCode, saved.sessionToken);
          }
        }
      },
      onRoomCreated: (payload) => {
        saveOnlineSession({
          roomCode: payload.roomCode,
          sessionToken: payload.sessionToken,
        });
        set({
          onlineRoomCode: payload.roomCode,
          onlineRoomIsPublic: payload.isPublic === true,
          onlineRoomName: payload.roomName ?? null,
          onlineRoomTag: payload.tag ?? null,
          onlineSessionToken: payload.sessionToken,
          onlineSeat: payload.seat,
          onlineWaitingForOpponent: true,
          onlineError: null,
          onlineChatMessages: [],
        });
      },
      onRoomCancelled: () => {
        saveOnlineSession(null);
        set({
          onlineRoomCode: null,
          onlineRoomIsPublic: false,
          onlineRoomName: null,
          onlineRoomTag: null,
          onlineSessionToken: null,
          onlineSeat: null,
          onlineWaitingForOpponent: false,
          onlineError: null,
          onlineChatMessages: [],
        });
      },
      onRoomJoined: (payload) => {
        saveOnlineSession({
          roomCode: payload.roomCode,
          sessionToken: payload.sessionToken,
        });
        set({
          onlineRoomCode: payload.roomCode,
          onlineSessionToken: payload.sessionToken,
          onlineSeat: payload.seat,
          onlineWaitingForOpponent: false,
          onlineError: null,
          onlineChatMessages: [],
        });
      },
      onRoomReconnected: (payload) => {
        set({
          onlineRoomCode: payload.roomCode,
          onlineSeat: payload.seat,
          onlineWaitingForOpponent: false,
          onlineError: null,
        });
      },
      onRoomState: (payload) => {
        const prevSet = get().game?.setNumber;
        const nextSet = payload.state.setNumber;
        const intervalOccurred =
          prevSet !== undefined &&
          nextSet > prevSet &&
          payload.state.phase !== 'GAME_OVER';

        if (payload.state.phase === 'GAME_OVER') {
          saveOnlineSession(null);
        }

        set({
          onlineRoomCode: payload.roomCode,
          onlineSeat: payload.seat,
          onlineWaitingForOpponent: false,
          opponentDisconnectedUntil: payload.opponentDisconnectedUntil ?? null,
          onlineError: null,
          game: payload.state,
          showIntervalToast: intervalOccurred ? true : get().showIntervalToast,
          activeTab: 'PLAY',
        });
      },
      onActionError: (payload) => {
        if (
          payload.code === 'RECONNECT_FAILED' ||
          payload.code === 'RECONNECT_INVALID'
        ) {
          saveOnlineSession(null);
          set({
            onlineRoomCode: null,
            onlineSessionToken: null,
            onlineSeat: null,
            onlineWaitingForOpponent: false,
            onlineChatMessages: [],
          });
          return;
        }
        set({ onlineError: payload.message });
      },
      onChatHistory: (messages) => {
        set({ onlineChatMessages: messages.slice(-50) });
      },
      onChatMessage: (msg) => {
        set((state) => {
          if (state.onlineChatMessages.some((m) => m.id === msg.id)) {
            return state;
          }
          const next = [...state.onlineChatMessages, msg];
          return { onlineChatMessages: next.slice(-50) };
        });
      },
    });
  },

  tryAutoReconnectOnline: () => {
    const saved = loadSavedOnlineSession();
    if (!saved) return;
    set({
      onlineRoomCode: saved.roomCode,
      onlineSessionToken: saved.sessionToken,
    });
    get().connectOnlineServer();
  },

  createOnlineRoom: (nickname, deckId, meta) => {
    const state = get();
    const deck =
      state.decks.find((d) => d.id === (deckId ?? state.selectedP1DeckId)) ??
      PREBUILT_DECKS[0];
    const val = validateDeck(deck.entries, state.cardMap);
    if (!val.isValid) {
      set({ onlineError: `Deck inválido: ${val.errors[0]}` });
      return;
    }

    set({ onlineError: null });
    state.connectOnlineServer();

    const send = () =>
      onlineSocket.emitCreateRoom(
        nickname.trim() || 'Jogador 1',
        {
          name: deck.name,
          entries: deck.entries,
        },
        meta
      );

    if (onlineSocket.isConnected()) {
      send();
    } else {
      window.setTimeout(() => {
        if (onlineSocket.isConnected()) {
          send();
        } else {
          set({
            onlineError:
              'Servidor Online inacessível. Inicie o backend com "npm run dev:full" ou "npm start".',
          });
        }
      }, 900);
    }
  },

  cancelOnlineRoom: () => {
    const { onlineRoomCode, onlineSessionToken } = get();
    if (onlineRoomCode && onlineSessionToken && onlineSocket.isConnected()) {
      onlineSocket.emitCancelRoom(onlineRoomCode, onlineSessionToken);
    }
    saveOnlineSession(null);
    set({
      onlineRoomCode: null,
      onlineRoomIsPublic: false,
      onlineRoomName: null,
      onlineRoomTag: null,
      onlineSessionToken: null,
      onlineSeat: null,
      onlineWaitingForOpponent: false,
      onlineError: null,
    });
  },

  joinOnlineRoom: (roomCode, nickname, deckId) => {
    const state = get();
    const cleaned = roomCode.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(cleaned)) {
      set({ onlineError: 'Digite um código de sala válido de 6 caracteres.' });
      return;
    }
    const deck =
      state.decks.find((d) => d.id === (deckId ?? state.selectedP1DeckId)) ??
      PREBUILT_DECKS[0];
    const val = validateDeck(deck.entries, state.cardMap);
    if (!val.isValid) {
      set({ onlineError: `Deck inválido: ${val.errors[0]}` });
      return;
    }

    set({ onlineError: null });
    state.connectOnlineServer();

    const send = () =>
      onlineSocket.emitJoinRoom(cleaned, nickname.trim() || 'Jogador', {
        name: deck.name,
        entries: deck.entries,
      });

    if (onlineSocket.isConnected()) {
      send();
    } else {
      window.setTimeout(() => {
        if (onlineSocket.isConnected()) {
          send();
        } else {
          set({
            onlineError:
              'Servidor Online inacessível. Inicie o backend com "npm run dev:full" ou "npm start".',
          });
        }
      }, 900);
    }
  },

  joinPublicOnlineRoom: (publicId, nickname, deckId) => {
    const state = get();
    const deck =
      state.decks.find((d) => d.id === (deckId ?? state.selectedP1DeckId)) ??
      PREBUILT_DECKS[0];
    const val = validateDeck(deck.entries, state.cardMap);
    if (!val.isValid) {
      set({ onlineError: `Deck inválido: ${val.errors[0]}` });
      return;
    }

    set({ onlineError: null });
    state.connectOnlineServer();

    const send = () =>
      onlineSocket.emitJoinPublicRoom(publicId, nickname.trim() || 'Jogador', {
        name: deck.name,
        entries: deck.entries,
      });

    if (onlineSocket.isConnected()) {
      send();
    } else {
      window.setTimeout(() => {
        if (onlineSocket.isConnected()) {
          send();
        } else {
          set({
            onlineError:
              'Servidor Online inacessível. Inicie o backend com "npm run dev:full" ou "npm start".',
          });
        }
      }, 900);
    }
  },

  sendOnlineChatMessage: (text) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const { game } = get();
    if (game?.mode !== 'online' || !onlineSocket.isConnected()) return;
    onlineSocket.emitChatMessage(trimmed.slice(0, 160));
  },

  forfeitOnlineMatch: () => {
    const { game } = get();
    if (game?.mode === 'online' && game.phase !== 'GAME_OVER') {
      onlineSocket.emitGameAction({ type: 'CONCEDE' });
    }
  },

  clearOnlineError: () => set({ onlineError: null }),

  // ==========================================================================
  // MATCH ACTIONS (LOCAL ENGINE OR ONLINE SOCKET ZERO-TRUST INTENTS)
  // ==========================================================================
  game: null,
  showIntervalToast: false,

  startNewMatch: (opts) => {
    const state = get();
    const mode =
      opts?.mode ??
      (state.selectedMode === 'online' ? 'vs-bot' : state.selectedMode);
    const botDifficulty = opts?.botDifficulty ?? state.selectedBotDifficulty;
    const p1DeckId = opts?.p1DeckId ?? state.selectedP1DeckId;
    const p2DeckId = opts?.p2DeckId ?? state.selectedP2DeckId;

    const p1Deck =
      state.decks.find((d) => d.id === p1DeckId) ?? PREBUILT_DECKS[0];
    const p2Deck =
      state.decks.find((d) => d.id === p2DeckId) ?? PREBUILT_DECKS[1];

    const p1Val = validateDeck(p1Deck.entries, state.cardMap);
    if (!p1Val.isValid) {
      return {
        ok: false,
        error: `Deck do Jogador 1 "${p1Deck.name}" inválido: ${p1Val.errors[0]}`,
      };
    }

    const p2Val = validateDeck(p2Deck.entries, state.cardMap);
    if (!p2Val.isValid) {
      return {
        ok: false,
        error: `Deck do ${mode === 'vs-bot' ? 'Bot' : 'Jogador 2'} "${p2Deck.name}" inválido: ${p2Val.errors[0]}`,
      };
    }

    const resolvedServer: PlayerId =
      opts?.firstServer === 'random'
        ? Math.random() < 0.5
          ? 'p1'
          : 'p2'
        : opts?.firstServer ?? 'p1';

    const nextGame = createInitialGameState({
      mode,
      botDifficulty,
      p1Deck,
      p2Deck,
      cardMap: state.cardMap,
      p1Name: `P1 · ${p1Deck.name.split('(')[0].trim()}`,
      p2Name:
        mode === 'vs-bot'
          ? `Bot (${botDifficulty === 'easy' ? 'Fácil' : 'Normal'}) · ${p2Deck.name.split('(')[0].trim()}`
          : `P2 · ${p2Deck.name.split('(')[0].trim()}`,
      firstServer: resolvedServer,
    });

    set({
      selectedMode: mode,
      selectedBotDifficulty: botDifficulty,
      selectedP1DeckId: p1Deck.id,
      selectedP2DeckId: p2Deck.id,
      game: nextGame,
      showIntervalToast: false,
      activeTab: 'PLAY',
    });

    return { ok: true };
  },

  exitMatchToLobby: () => {
    const { game } = get();
    if (game?.mode === 'online') {
      if (game.phase !== 'GAME_OVER') {
        onlineSocket.emitGameAction({ type: 'CONCEDE' });
      }
      saveOnlineSession(null);
    }
    set({
      game: null,
      showIntervalToast: false,
      onlineRoomCode: null,
      onlineSeat: null,
      onlineSessionToken: null,
      onlineWaitingForOpponent: false,
      opponentDisconnectedUntil: null,
      onlineError: null,
      onlineChatMessages: [],
      activeTab: 'HOME',
    });
  },

  submitMulligan: (playerId, cardUidsToReturn) => {
    const { game } = get();
    if (!game) return;
    if (game.mode === 'online') {
      onlineSocket.emitGameAction({
        type: 'MULLIGAN_SUBMIT',
        cardUids: cardUidsToReturn,
      });
      return;
    }
    set({ game: applyMulligan(game, playerId, cardUidsToReturn) });
  },

  chooseDefense: (mode) => {
    const { game } = get();
    if (!game || game.phase !== 'DEFENSE_CHOICE') return;
    if (game.mode === 'online') {
      onlineSocket.emitGameAction({ type: 'CHOOSE_DEFENSE_MODE', mode });
      set({ showIntervalToast: false });
      return;
    }
    set({
      game: chooseDefenseMode(game, mode),
      showIntervalToast: false,
    });
  },

  playCard: (playerId, cardUid) => {
    const { game } = get();
    if (!game) return;
    if (game.mode === 'online') {
      onlineSocket.emitGameAction({ type: 'PLAY_CARD', cardUid });
      set({ showIntervalToast: false });
      return;
    }
    set({
      game: playCardFromHand(game, playerId, cardUid),
      showIntervalToast: false,
    });
  },

  confirmPhase: () => {
    const { game } = get();
    if (!game) return;
    if (game.mode === 'online') {
      if (game.phase === 'SERVE') {
        onlineSocket.emitGameAction({ type: 'SEND_SERVE' });
      } else if (game.phase === 'BLOCK') {
        onlineSocket.emitGameAction({ type: 'CONFIRM_BLOCK' });
      } else {
        onlineSocket.emitGameAction({ type: 'CONFIRM_PHASE' });
      }
      set({ showIntervalToast: false });
      return;
    }
    set({
      game: advancePhase(game),
      showIntervalToast: false,
    });
  },

  concedeActivePoint: (reason) => {
    const { game } = get();
    if (!game) return;
    if (game.mode === 'online') {
      onlineSocket.emitGameAction({ type: 'PASS_OR_LOST' });
      return;
    }
    const nextGame = concedePoint(
      game,
      game.activePlayer,
      reason ?? 'concedeu o ponto'
    );
    set({
      game: nextGame,
      showIntervalToast: nextGame.phase !== 'GAME_OVER',
    });
  },

  stepBot: () => {
    set((state) => {
      if (!state.game || state.game.mode === 'online') return state;
      const prevSet = state.game.setNumber;
      const nextGame = executeBotStep(state.game);
      return {
        game: nextGame,
        showIntervalToast:
          nextGame.setNumber !== prevSet && nextGame.phase !== 'GAME_OVER'
            ? true
            : state.showIntervalToast,
      };
    });
  },

  dismissIntervalToast: () => set({ showIntervalToast: false }),

  resolvePrompt: (response) => {
    const { game } = get();
    if (!game) return;
    if (game.mode === 'online') {
      onlineSocket.emitGameAction({ type: 'RESOLVE_PROMPT', response });
      return;
    }
    set({ game: resolvePendingPrompt(game, response) });
  },

  // Manual fallbacks strictly disabled in Online PvP!
  manualAdjustPower: (stat, delta) => {
    set((state) => {
      if (!state.game || state.game.mode === 'online') return state;
      return {
        game: applyManualPowerAdjustment(
          state.game,
          state.game.activePlayer,
          stat,
          delta
        ),
      };
    });
  },

  manualDrawCard: (count = 1) => {
    set((state) => {
      if (!state.game || state.game.mode === 'online') return state;
      return {
        game: applyManualDraw(state.game, state.game.activePlayer, count),
      };
    });
  },

  manualAddGutsToZone: (zone) => {
    set((state) => {
      if (!state.game || state.game.mode === 'online') return state;
      return {
        game: applyManualAddGutsToZone(
          state.game,
          state.game.activePlayer,
          zone
        ),
      };
    });
  },

  triggerManualPrompt: (kind, opts) => {
    set((state) => {
      if (!state.game || state.game.mode === 'online') return state;
      return {
        game: openManualPrompt(
          state.game,
          state.game.activePlayer,
          kind,
          opts
        ),
      };
    });
  },
}));
