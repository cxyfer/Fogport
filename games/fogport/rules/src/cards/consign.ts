import { canTarget } from '../mods';
import { arriveAt } from '../prim/arrive';
import { isForcedAccept } from '../prim/classic';
import type { ArgSet, CardImpl } from '../registry';

/**
 * 過手：情報傳到自己面前時，把它交給另一人，對方不能拒收（記 forcedBy）。
 * 經典的壓制關係：被急件指定（must 或 forcedBy）的人不能用過手把情報轉走（D-RULE-13、§4.3）。
 */
export const consignCard: CardImpl = {
  effect: 'consign',
  todo: false,
  meta: { tags: ['xmit', 'harm'], targetsHarm: true },
  bindsXmit: true,
  args(v, seat, at) {
    const x = v.xmit;
    if (!x || x.candidate !== seat) return [];
    // 輕快併在接收決策（at='receive'），經典在抵達窗口（point='arrive'）
    if (!(at.at === 'receive' || (at.at === 'point' && at.point === 'arrive'))) return [];
    if (v.ruleset === 'classic' && isForcedAccept(x, seat)) return [];
    const out: ArgSet[] = [];
    for (const p of v.players) {
      if (!p.alive || p.seat === seat) continue;
      if (!canTarget(v, 'consign', seat, p.seat)) continue;
      out.push({ targets: [p.seat] });
    }
    return out;
  },
  valid(s, act) {
    const x = s.xmit;
    if (!x || x.candidate !== act.by) return false;
    const t = act.targets[0];
    if (t === undefined || t === act.by) return false;
    return !(s.ruleset === 'classic' && isForcedAccept(x, act.by));
  },
  resolve(ctx) {
    const t = ctx.act.targets[0]!;
    const x = ctx.s.xmit;
    if (!x) return ctx.fizzle('xmit-gone');
    if (!ctx.s.players[t]!.alive) return ctx.fizzle('target-out');
    // 對方視為被急件指定：不能拒收，也不能再用過手轉走
    x.forcedBy.push({ seat: t, by: ctx.act.by, why: 'consign' });
    arriveAt(ctx.s, t);
  },
};
