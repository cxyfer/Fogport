import { ACTION_IDS } from '@fogport/content';
import { z } from 'zod';
import type { FCmd } from './types';

const seat = z.number().int().min(0).max(15);
const token = z.string().min(1).max(8);
const dir = z.enum(['cw', 'ccw']);
const mode = z.enum(['sealed', 'open', 'courier']);
/** 宣告時就公開的選項（顏色、選項 key）；長度上限 16（ENGINE_DESIGN §2.7） */
const opt = z.string().min(1).max(16);
const effect = z.enum(ACTION_IDS as [string, ...string[]]);

/** 指令 envelope 內的 payload；未知欄位一律拒絕（P-RT-01） */
export const commandSchema: z.ZodType<FCmd> = z.discriminatedUnion('t', [
  z.strictObject({ t: z.literal('pick'), character: token, faceUp: z.boolean() }),
  z.strictObject({
    t: z.literal('play'),
    card: token,
    as: effect.optional(),
    from: z.literal('area').optional(),
    targets: z.array(seat).max(3).optional(),
    ref: token.optional(),
    opt: opt.optional(),
  }),
  z.strictObject({
    t: z.literal('skill'),
    skill: z.string().min(1).max(24),
    targets: z.array(seat).max(3).optional(),
    ref: token.optional(),
    cards: z.array(token).max(4).optional(),
    opt: opt.optional(),
  }),
  z.strictObject({ t: z.literal('reveal') }),
  z.strictObject({ t: z.literal('end') }),
  z.strictObject({ t: z.literal('transmit'), card: token, dir: dir.optional(), target: seat.optional(), mode: mode.optional() }),
  z.strictObject({ t: z.literal('accept') }),
  z.strictObject({ t: z.literal('reject') }),
  z.strictObject({ t: z.literal('pass') }),
  z.strictObject({ t: z.literal('discard'), card: token }),
  z.strictObject({ t: z.literal('choose'), pick: z.array(z.union([opt, seat])).max(6) }),
]) as z.ZodType<FCmd>;

/** 房主可調整的規則組選項 */
export const optionsSchema = z
  .strictObject({
    /** 出局玩家能否看到全部資訊（P-SEC-03）；積分局固定為 false */
    revealToEliminated: z.boolean().default(false),
  })
  .default({ revealToEliminated: false });
