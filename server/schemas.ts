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
  text: z
    .string({ error: 'Mensagem inválida.' })
    .max(500, { error: 'Mensagem muito longa.' }),
});

const deckEntrySchema = z.object({
  cardId: z
    .string({ error: 'Carta inválida no baralho.' })
    .trim()
    .min(1, { error: 'Carta inválida no baralho.' })
    .max(64, { error: 'Carta inválida no baralho.' }),
  count: z
    .number({ error: 'Quantidade inválida no baralho.' })
    .int({ error: 'Quantidade inválida no baralho.' })
    .min(1, { error: 'Quantidade inválida no baralho.' })
    .max(40, { error: 'O baralho precisa ter exatamente 40 cartas.' }),
});

export const onlineDeckSchema = z.object({
  name: z
    .string({ error: 'Nome do baralho inválido.' })
    .trim()
    .min(1, { error: 'Nome do baralho inválido.' })
    .max(80, { error: 'Nome do baralho muito longo.' }),
  entries: z
    .array(deckEntrySchema, { error: 'Baralho inválido.' })
    .min(1, { error: 'O baralho precisa ter exatamente 40 cartas.' })
    .max(80, { error: 'Baralho inválido.' }),
});

export const createRoomSchema = z
  .object({
    nickname: z
      .string({ error: 'Apelido inválido.' })
      .max(120, { error: 'Apelido muito longo.' })
      .optional(),
    hostName: z
      .string({ error: 'Apelido inválido.' })
      .max(120, { error: 'Apelido muito longo.' })
      .optional(),
    isPublic: z
      .boolean({ error: 'Visibilidade da sala inválida.' })
      .optional()
      .default(false),
    roomName: z
      .string({ error: 'Nome da sala inválido.' })
      .max(120, { error: 'Nome da sala muito longo.' })
      .optional(),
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
    .string({ error: 'O código da sala deve ter 6 caracteres.' })
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{6}$/, 'O código da sala deve ter 6 caracteres.'),
  nickname: z
    .string({ error: 'Apelido inválido.' })
    .trim()
    .min(1, 'Informe um apelido.')
    .max(120, 'Apelido muito longo.'),
  deck: onlineDeckSchema,
});

export const joinPublicRoomSchema = z
  .object({
    publicId: z
      .string({ error: 'Identificador de mesa inválido.' })
      .uuid('Identificador de mesa inválido.'),
    playerName: z
      .string({ error: 'Apelido inválido.' })
      .max(120, { error: 'Apelido muito longo.' })
      .optional(),
    nickname: z
      .string({ error: 'Apelido inválido.' })
      .max(120, { error: 'Apelido muito longo.' })
      .optional(),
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

const ENGLISH_ZOD_PREFIXES = [
  'Invalid input',
  'Invalid ',
  'Too big',
  'Too small',
  'Expected ',
  'Required',
  'Unrecognized',
  'String must',
  'Number must',
  'Array must',
];

export function formatZodErrorPtBr(error: z.ZodError, fallback: string): string {
  const issue = error.issues[0];
  if (!issue) return fallback;

  const rawMsg = issue.message?.trim() ?? '';
  const isDefaultEnglish =
    rawMsg.length === 0 ||
    ENGLISH_ZOD_PREFIXES.some((prefix) => rawMsg.startsWith(prefix));

  if (!isDefaultEnglish) {
    return rawMsg;
  }

  const path = issue.path.map(String);
  if (path.includes('cardId')) return 'Carta inválida no baralho.';
  if (path.includes('count')) return 'O baralho precisa ter exatamente 40 cartas.';
  if (path.includes('entries') || path[0] === 'deck') {
    return 'Baralho inválido. O baralho precisa ter exatamente 40 cartas e no máximo 8 Eventos.';
  }
  if (
    path.includes('nickname') ||
    path.includes('hostName') ||
    path.includes('playerName')
  ) {
    return 'Apelido inválido.';
  }
  if (path.includes('roomName')) return 'Nome da sala inválido.';
  if (path.includes('roomCode')) return 'O código da sala deve ter 6 caracteres.';
  if (path.includes('publicId')) return 'Identificador de mesa inválido.';
  if (path.includes('text')) return 'Mensagem inválida.';

  return fallback;
}
