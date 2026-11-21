import { discardCards } from '../prim/hand';
import type { CardImpl } from '../registry';
import { drawCards } from '../util';

/**
 * 重整（經典，自己回合的出牌階段）：棄光手牌，再抽同樣張數。
 * 棄牌走 discardCards，會送 discarded 觸發；抽牌不足時照常洗入棄牌堆（D-RULE-20）。
 */
export const rebalanceCard: CardImpl = {
  effect: 'rebalance',
  todo: false,
  meta: { tags: ['draw'] },
  bindsXmit: false,
  args: () => [{}],
  valid: () => true,
  resolve(ctx) {
    const seat = ctx.act.by;
    const hand = [...ctx.s.players[seat]!.hand];
    if (hand.length) discardCards(ctx.s, seat, hand, 'effect', ctx.ev);
    drawCards(ctx.s, seat, hand.length, ctx.ev);
  },
};
