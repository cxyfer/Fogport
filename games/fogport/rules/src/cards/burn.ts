import { burnFromArea } from '../prim/burn';
import { isForgeryCard } from '../prim/place';
import { canTarget } from '../mods';
import type { ArgSet, CardImpl } from '../registry';
import { isEncrypted } from '../util';
import { isEncryptedFor } from '../view-util';

/** 焚毀：棄置任一玩家情報區的一張偽報（輕快：加密的不行；雙色偽報也算）。出牌階段與所有回應點都能用 */
export const burnCard: CardImpl = {
  effect: 'burn',
  todo: false,
  meta: { tags: ['help', 'harm'] },
  bindsXmit: false,
  args(v, seat) {
    const out: ArgSet[] = [];
    for (const p of v.players) {
      if (!p.alive || !canTarget(v, 'burn', seat, p.seat)) continue;
      for (const e of p.area) if (isForgeryCard(e.card) && !isEncryptedFor(v, e.card)) out.push({ targets: [p.seat], ref: e.card });
    }
    return out;
  },
  valid(s, act) {
    const t = act.targets[0];
    return (
      t !== undefined &&
      !!act.ref &&
      !isEncrypted(s, act.ref) &&
      s.players[t]!.area.some((e) => e.card === act.ref && isForgeryCard(e.card))
    );
  },
  resolve(ctx) {
    burnFromArea(ctx.s, ctx.act.targets[0]!, ctx.act.ref!, ctx.act.by, ctx.ev, true);
  },
};
