import { addFlag } from '../prim/classic';
import { canTarget } from '../mods';
import type { ArgSet, CardImpl } from '../registry';

/** 封鎖（經典）：指定一人，本次傳遞他在「決定是否收下」時必須略過；被急件指定者不受影響（D-RULE-13） */
export const skipCard: CardImpl = {
  effect: 'skip',
  todo: false,
  meta: { tags: ['xmit', 'harm'], targetsHarm: true },
  bindsXmit: true,
  args(v, seat) {
    const x = v.xmit;
    if (!x) return [];
    const out: ArgSet[] = [];
    for (const p of v.players)
      if (p.alive && p.seat !== x.sender && !x.skip.includes(p.seat) && canTarget(v, 'skip', seat, p.seat)) out.push({ targets: [p.seat] });
    return out;
  },
  valid(s, act) {
    return !!s.xmit && act.targets.length === 1 && act.targets[0] !== s.xmit.sender;
  },
  resolve(ctx) {
    const x = ctx.s.xmit;
    if (!x) return ctx.fizzle('xmit-gone');
    addFlag(ctx.s, x, ctx.act.targets[0]!, 'skip', ctx.ev);
  },
};
