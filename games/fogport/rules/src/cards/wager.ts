import { canTarget } from '../mods';
import { placeIntel } from '../prim/place';
import type { ArgSet, CardImpl } from '../registry';

/**
 * 擲簽（經典，自己回合的出牌階段）：指定一名玩家（含自己），把牌庫頂一張牌公開放到他的情報區。
 * 牌庫不足時先洗入棄牌堆（placeIntel 的 deckTop 來源會先 ensureDeck）；放置後照常判定。
 */
export const wagerCard: CardImpl = {
  effect: 'wager',
  todo: false,
  meta: { tags: ['harm', 'info'], targetsHarm: true },
  bindsXmit: false,
  args(v, seat) {
    const out: ArgSet[] = [];
    for (const p of v.players) if (p.alive && canTarget(v, 'wager', seat, p.seat)) out.push({ targets: [p.seat] });
    return out;
  },
  valid(s, act) {
    return act.targets.length === 1 && s.players[act.targets[0]!]!.alive;
  },
  resolve(ctx) {
    const target = ctx.act.targets[0]!;
    placeIntel(
      ctx.s,
      target,
      [{ from: 'deckTop' }],
      { by: ctx.act.by, via: 'place', cause: { kind: 'card', seat: ctx.act.by, id: 'wager' } },
      ctx.ev,
    );
  },
};
