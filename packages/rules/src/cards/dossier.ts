import type { CardImpl } from '../registry';
import type { FState } from '../types';
import { counts, drawCards } from '../util';

/** 場上（所有座位的情報區）的真情報張數；雙色只算一張 */
function trueIntelOnTable(s: FState): number {
  return s.players.reduce((n, p) => n + counts(p.area).trueCards, 0);
}

/**
 * 密卷（輕快，自己回合的出牌階段）：場上真情報超過 7 張抽 3 張、超過 4 張抽 2 張，否則結算失敗。
 * 條件在結算時才判定（ENGINE_DESIGN §4.2）。
 */
export const dossierCard: CardImpl = {
  effect: 'dossier',
  todo: false,
  meta: { tags: ['draw'] },
  bindsXmit: false,
  args: () => [{}],
  valid: () => true,
  resolve(ctx) {
    const n = trueIntelOnTable(ctx.s);
    if (n > 7) drawCards(ctx.s, ctx.act.by, 3, ctx.ev);
    else if (n > 4) drawCards(ctx.s, ctx.act.by, 2, ctx.ev);
    else ctx.fizzle('cond');
  },
};
