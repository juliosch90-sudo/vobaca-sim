import { z } from 'zod';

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
  seat: 'p1' | 'p2';
  senderName: string;
  text: string;
  createdAt: string;
}

export const chatMessageSchema = z.object({
  text: z.string().max(500),
});

const deckEntrySchema = z.object({
  cardId: z.string().trim().min(1).max(64),
  count: z.number().int().min(1).max(40),
});

export const onlineDeckSchema = z.object({
  name: z.string().trim().min(1).max(80),
  entries: z.array(deckEntrySchema).min(1).max(80),
});

export const createRoomSchema = z
  .object({
    nickname: z.string().max(120).optional(),
    hostName: z.string().max(120).optional(),
    isPublic: z.boolean().optional().default(false),
    roomName: z.string().max(120).optional(),
    tag: z.unknown().optional(),
    deck: onlineDeckSchema,
  })
  .refine(
    (data) => {
      const rawName = data.hostName ?? data.nickname;
      return typeof rawName === 'string' && rawName.trim().length > 0;
    },
    { message: 'Informe um apelido.' }
  );

export const joinRoomSchema = z.object({
  roomCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{6}$/, 'O código da sala deve ter 6 caracteres.'),
  nickname: z.string().trim().min(1, 'Informe um apelido.').max(120),
  deck: onlineDeckSchema,
});

export const joinPublicRoomSchema = z
  .object({
    publicId: z.string().uuid('Identificador de mesa inválido.'),
    playerName: z.string().max(120).optional(),
    nickname: z.string().max(120).optional(),
    deck: onlineDeckSchema,
  })
  .refine(
    (data) => {
      const rawName = data.playerName ?? data.nickname;
      return typeof rawName === 'string' && rawName.trim().length > 0;
    },
    { message: 'Informe um apelido.' }
  );

export const reconnectRoomSchema = z.object({
  roomCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{6}$/),
  sessionToken: z.string().uuid(),
});

export const cancelRoomSchema = z.object({
  roomCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{6}$/),
  sessionToken: z.string().uuid(),
});

export const leaveRoomSchema = z
  .object({
    roomCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{6}$/)
      .optional(),
    sessionToken: z.string().uuid().optional(),
  })
  .optional();

const promptResponseSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('SELECT_CARDS'),
    selectedUids: z.array(z.string().min(1).max(120)).max(20),
  }),
  z.object({
    type: z.literal('CHOOSE_OPTION'),
    optionId: z.string().min(1).max(64),
  }),
]);

export const gameActionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('MULLIGAN_SUBMIT'),
    cardUids: z.array(z.string().min(1).max(120)).max(6),
  }),
  z.object({
    type: z.literal('PLAY_CARD'),
    cardUid: z.string().min(1).max(120),
  }),
  z.object({ type: z.literal('SEND_SERVE') }),
  z.object({
    type: z.literal('CHOOSE_DEFENSE_MODE'),
    mode: z.enum(['RECEIVE', 'BLOCK']),
  }),
  z.object({ type: z.literal('CONFIRM_PHASE') }),
  z.object({ type: z.literal('CONFIRM_BLOCK') }),
  z.object({
    type: z.literal('PAY_GUTS_AND_ACTIVATE'),
    optionId: z.string().min(1).max(64),
  }),
  z.object({
    type: z.literal('RESOLVE_PROMPT'),
    response: promptResponseSchema,
  }),
  z.object({ type: z.literal('PASS_OR_LOST') }),
  z.object({ type: z.literal('CONCEDE') }),
]);
