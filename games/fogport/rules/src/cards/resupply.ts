import { isForgeryCard } from '../prim/place';
import type { CardImpl } from '../registry';
import { drawCards } from '../util';

/**
 * 補給（兩套規則組，自己回合的出牌階段）：抽 1 張，情報區每有 1 張偽報再多抽 1 張。
 * 張數在結算時才計算（ENGINE_DESIGN §4.2）；經典的青＋偽、琥＋偽也算偽報。
 */
export const resupplyCard: CardImpl = {
  effect: 'resupply',
  todo: false,
  meta: { tags: ['draw'] },
  bindsXmit: false,
  args: () => [{}],
  valid: () => true,
  resolve(ctx) {
    const seat = ctx.act.by;
    const forgeries = ctx.s.players[seat]!.area.filter((e) => isForgeryCard(e.card)).length;
    drawCards(ctx.s, seat, 1 + forgeries, ctx.ev);
  },
};
