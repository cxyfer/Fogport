import { canTarget } from '../mods';
import { retarget } from '../prim/multi';
import type { ArgSet, CardImpl } from '../registry';
import type { StackItem } from '../types';

/** 可以被挑撥的牌種（挑撥只改第一個目標） */
const RESPONDS_TO = ['probe', 'lock', 'consign', 'rummage', 'notice'];

/** 目前結算堆疊最上層、可被挑撥的牌 */
function target(v: { stack: StackItem[] }): StackItem | null {
  const top = v.stack[v.stack.length - 1];
  if (!top || top.voided || top.src !== 'card' || !RESPONDS_TO.includes(top.effect)) return null;
  return top;
}

/**
 * 挑撥：回應他人的探口風、急件、過手、抄檢或布告選好目標時，把該牌的目標改成另一人。
 * 不能指定原使用者，可以指定自己；被挑撥的牌只改第一個目標，新目標不能是它已經指定的目標。
 * 新目標也要通過原牌種的 canTarget（例如「他人的探口風不能指定你」）。
 */
export const divertCard: CardImpl = {
  effect: 'divert',
  todo: false,
  meta: { tags: ['defense', 'harm'], targetsHarm: true },
  bindsXmit: false,
  args(v, seat) {
    const top = target(v);
    if (!top || top.by === seat) return [];
    if (!top.targets.length) return [];
    const out: ArgSet[] = [];
    for (const p of v.players) {
      if (!p.alive || p.seat === top.by || top.targets.includes(p.seat)) continue;
      if (!canTarget(v, 'divert', seat, p.seat)) continue;
      if (!canTarget(v, top.effect, top.by, p.seat)) continue;
      out.push({ targets: [p.seat] });
    }
    return out;
  },
  valid(s, act) {
    const top = target(s);
    if (!top || top.by === act.by) return false;
    const next = act.targets[0];
    return (
      top.targets.length > 0 && next !== undefined && act.targets.length === 1 && next !== top.by && !top.targets.includes(next)
    );
  },
  resolve(ctx) {
    // 結算時最上層就是被回應的那張牌（挑撥在它之後才放上堆疊）
    const top = target(ctx.s);
    if (!top) return ctx.fizzle('cond');
    retarget(top, ctx.act.targets[0]!);
    // 記下挑撥者：那張牌結算完成時由 cardResolved 的 extra.divertedBy 帶出（c07.b1 收回）
    top.data.divertedBy = ctx.act.by;
  },
};
