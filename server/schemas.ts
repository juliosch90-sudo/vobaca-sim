import { z } from 'zod';

const deckEntrySchema = z.object({
  cardId: z.string().trim().min(1).max(64),
  count: z.number().int().min(1).max(40),
});

export const onlineDeckSchema = z.object({
  name: z.string().trim().min(1).max(80),
  entries: z.array(deckEntrySchema).min(1).max(80),
});

export const createRoomSchema = z.object({
  nickname: z.string().trim().min(1, 'Informe um apelido.').max(28),
  deck: onlineDeckSchema,
});

export const joinRoomSchema = z.object({
  roomCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{6}$/, 'O código da sala deve ter 6 caracteres.'),
  nickname: z.string().trim().min(1, 'Informe um apelido.').max(28),
  deck: onlineDeckSchema,
});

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
