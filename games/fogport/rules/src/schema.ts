import { z } from 'zod';
import type { FCmd } from './types';

const seat = z.number().int().min(0).max(15);
const token = z.string().min(1).max(8);
const dir = z.enum(['cw', 'ccw']);

/** 指令 envelope 內的 payload；未知欄位一律拒絕（P-RT-01） */
export const commandSchema: z.ZodType<FCmd> = z.discriminatedUnion('t', [
  z.strictObject({ t: z.literal('pick'), character: token, faceUp: z.boolean() }),
  z.strictObject({ t: z.literal('play'), card: token, target: seat.optional(), ref: token.optional() }),
  z.strictObject({
    t: z.literal('skill'),
    skill: z.string().min(1).max(24),
    target: seat.optional(),
    ref: token.optional(),
    cards: z.array(token).max(4).optional(),
  }),
  z.strictObject({ t: z.literal('reveal') }),
  z.strictObject({ t: z.literal('end') }),
  z.strictObject({ t: z.literal('transmit'), card: token, dir: dir.optional(), target: seat.optional() }),
  z.strictObject({ t: z.literal('accept') }),
  z.strictObject({ t: z.literal('reject') }),
  z.strictObject({ t: z.literal('pass') }),
  z.strictObject({ t: z.literal('discard'), card: token }),
  z.strictObject({ t: z.literal('give'), card: token }),
  z.strictObject({ t: z.literal('swap'), card: token }),
  z.strictObject({ t: z.literal('heir'), target: seat }),
]) as z.ZodType<FCmd>;

/** 房主可調整的規則組選項 */
export const optionsSchema = z
  .strictObject({
    /** 出局玩家能否看到全部資訊（P-SEC-03）；積分局固定為 false */
    revealToEliminated: z.boolean().default(false),
  })
  .default({ revealToEliminated: false });
