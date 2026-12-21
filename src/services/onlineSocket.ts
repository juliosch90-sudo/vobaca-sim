import { io, type Socket } from 'socket.io-client';
import type {
  ActionErrorPayload,
  OnlineDeckPayload,
  OnlineGameAction,
  PlayerId,
  RoomCreatedPayload,
  RoomJoinedPayload,
  RoomStatePayload,
} from '../../shared/types/game.js';

export const PUBLIC_ROOM_TAGS = [
  'Casual',
  'Só EN',
  'EN + JP',
  'Teste',
] as const;

export type PublicRoomTag = (typeof PUBLIC_ROOM_TAGS)[number];
export type PublicRoomDeckType = 'preset' | 'custom';

export interface PublicRoomSummary {
  publicId: string;
  roomName: string;
  hostName: string;
  tag: PublicRoomTag;
  deckType: PublicRoomDeckType;
  createdAt: string;
}

export interface RoomChatMessage {
  id: string;
  seat: PlayerId;
  senderName: string;
  text: string;
  createdAt: string;
}

export interface CreateRoomMetadata {
  isPublic?: boolean;
  roomName?: string;
  tag?: PublicRoomTag;
}

export interface RoomCreatedEventPayload extends RoomCreatedPayload {
  isPublic?: boolean;
  publicId?: string;
  roomName?: string;
  hostName?: string;
  tag?: PublicRoomTag;
  deckType?: PublicRoomDeckType;
}

export interface PublicServerStats {
  connectedSockets: number;
  activeRooms: number;
  waitingRooms: number;
  publicWaitingRooms?: number;
  playingRooms: number;
  playersInRooms: number;
  updatedAt: string;
}

export type OnlineConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'offline';

export interface OnlineSocketHandlers {
  onStatusChange: (status: OnlineConnectionStatus) => void;
  onRoomCreated: (payload: RoomCreatedEventPayload) => void;
  onRoomCancelled: (payload: { roomCode: string }) => void;
  onRoomJoined: (payload: RoomJoinedPayload) => void;
  onRoomReconnected: (payload: { roomCode: string; seat: PlayerId }) => void;
  onRoomState: (payload: RoomStatePayload) => void;
  onActionError: (payload: ActionErrorPayload) => void;
  onChatMessage?: (payload: RoomChatMessage) => void;
  onChatHistory?: (payload: RoomChatMessage[]) => void;
}

class OnlineSocketClient {
  private socket: Socket | null = null;
  private handlers: OnlineSocketHandlers | null = null;
  private latestStats: PublicServerStats | null = null;
  private latestRooms: PublicRoomSummary[] | null = null;
  private readonly statsListeners = new Set<(stats: PublicServerStats) => void>();
  private readonly roomsListeners = new Set<(rooms: PublicRoomSummary[]) => void>();

  getServerUrl(): string {
    const envUrl = (import.meta.env.VITE_SERVER_URL as string | undefined)?.trim();
    if (envUrl) return envUrl.replace(/\/+$/, '');
    return window.location.origin;
  }

  subscribeStats(listener: (stats: PublicServerStats) => void): () => void {
    this.statsListeners.add(listener);
    if (this.latestStats) {
      listener(this.latestStats);
    }
    return () => {
      this.statsListeners.delete(listener);
    };
  }

  subscribeRooms(listener: (rooms: PublicRoomSummary[]) => void): () => void {
    this.roomsListeners.add(listener);
    if (this.latestRooms) {
      listener(this.latestRooms);
    }
    return () => {
      this.roomsListeners.delete(listener);
    };
  }

  connect(handlers: OnlineSocketHandlers): Socket {
    this.handlers = handlers;

    if (this.socket) {
      if (this.socket.connected) {
        handlers.onStatusChange('connected');
      } else {
        handlers.onStatusChange('connecting');
        this.socket.connect();
      }
      return this.socket;
    }

    handlers.onStatusChange('connecting');

    const socket = io(this.getServerUrl(), {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      timeout: 8000,
    });

    socket.on('connect', () => {
      this.handlers?.onStatusChange('connected');
    });

    socket.on('disconnect', () => {
      this.handlers?.onStatusChange('reconnecting');
    });

    socket.on('connect_error', () => {
      this.handlers?.onStatusChange('offline');
    });

    socket.io.on('reconnect_attempt', () => {
      this.handlers?.onStatusChange('reconnecting');
    });

    socket.on('room_created', (payload: RoomCreatedEventPayload) => {
      this.handlers?.onRoomCreated(payload);
    });

    socket.on('room_cancelled', (payload: { roomCode: string }) => {
      this.handlers?.onRoomCancelled(payload);
    });

    socket.on('room_joined', (payload: RoomJoinedPayload) => {
      this.handlers?.onRoomJoined(payload);
    });

    socket.on(
      'room_reconnected',
      (payload: { roomCode: string; seat: PlayerId }) => {
        this.handlers?.onRoomReconnected(payload);
      }
    );

    socket.on('room_state', (payload: RoomStatePayload) => {
      this.handlers?.onRoomState(payload);
    });

    socket.on('action_error', (payload: ActionErrorPayload) => {
      this.handlers?.onActionError(payload);
    });

    socket.on('stats:update', (payload: PublicServerStats) => {
      this.latestStats = payload;
      this.statsListeners.forEach((listener) => listener(payload));
    });

    socket.on('rooms_updated', (payload: PublicRoomSummary[]) => {
      if (Array.isArray(payload)) {
        this.latestRooms = payload;
        this.roomsListeners.forEach((listener) => listener(payload));
      }
    });

    socket.on('chat_message', (payload: RoomChatMessage) => {
      this.handlers?.onChatMessage?.(payload);
    });

    socket.on('chat_history', (payload: RoomChatMessage[]) => {
      if (Array.isArray(payload)) {
        this.handlers?.onChatHistory?.(payload);
      }
    });

    this.socket = socket;
    return socket;
  }

  isConnected(): boolean {
    return Boolean(this.socket?.connected);
  }

  emitCreateRoom(
    nickname: string,
    deck: OnlineDeckPayload,
    meta?: CreateRoomMetadata
  ): void {
    this.socket?.emit('create_room', {
      nickname,
      hostName: nickname,
      deck,
      isPublic: meta?.isPublic ?? false,
      roomName: meta?.roomName,
      tag: meta?.tag,
    });
  }

  emitCancelRoom(roomCode: string, sessionToken: string): void {
    this.socket?.emit('cancel_room', { roomCode, sessionToken });
  }

  emitJoinRoom(
    roomCode: string,
    nickname: string,
    deck: OnlineDeckPayload
  ): void {
    this.socket?.emit('join_room', { roomCode, nickname, deck });
  }

  emitJoinPublicRoom(
    publicId: string,
    playerName: string,
    deck: OnlineDeckPayload
  ): void {
    this.socket?.emit('join_public_room', {
      publicId,
      playerName,
      nickname: playerName,
      deck,
    });
  }

  emitReconnectRoom(roomCode: string, sessionToken: string): void {
    this.socket?.emit('reconnect_room', { roomCode, sessionToken });
  }

  emitGameAction(action: OnlineGameAction): void {
    this.socket?.emit('game_action', action);
  }

  emitChatMessage(text: string): void {
    this.socket?.emit('chat_message', { text });
  }

  disconnect(): void {
    if (this.socket) {
      this.socket.disconnect();
      this.socket.removeAllListeners();
      this.socket = null;
    }
    this.handlers?.onStatusChange('idle');
  }
}

export const onlineSocket = new OnlineSocketClient();
