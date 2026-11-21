import { addFlag } from '../prim/classic';
import { canTarget } from '../mods';
import type { ArgSet, CardImpl } from '../registry';

/**
 * 急件：指定一人，本回合傳到他的情報他必須收下（不能拒收，也不能被過手轉走）。
 * 傳遞中使用時直接套用到目前的傳遞；出牌階段使用時記在 turnLocks，傳出時套用到 must。
 * 牌面只寫「指定一人」，所以可以指定自己（例如用來壓過封鎖）；已鎖定的目標不重複列出。
 */
export const lockCard: CardImpl = {
  effect: 'lock',
  todo: false,
  meta: { tags: ['harm', 'xmit'], targetsHarm: true },
  bindsXmit: true,
  args(v, seat) {
    const x = v.xmit;
    const out: ArgSet[] = [];
    for (const p of v.players) {
      if (!p.alive) continue;
      if (x ? x.must.includes(p.seat) : v.turnLocks.includes(p.seat)) continue;
      if (!canTarget(v, 'lock', seat, p.seat)) continue;
      out.push({ targets: [p.seat] });
    }
    return out;
  },
  valid(s, act) {
    return act.targets.length === 1 && s.players[act.targets[0]!]!.alive;
  },
  resolve(ctx) {
    const t = ctx.act.targets[0]!;
    const x = ctx.s.xmit;
    if (x) addFlag(ctx.s, x, t, 'must', ctx.ev);
    else if (!ctx.s.turnLocks.includes(t)) ctx.s.turnLocks.push(t);
  },
};
