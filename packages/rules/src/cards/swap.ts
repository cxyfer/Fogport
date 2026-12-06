import type { SeatId } from '@platform/game-sdk';
import { allSeats, toDiscard } from '../util';
import { replaceXmit } from '../prim/replace';
import type { CardImpl, FxCtx } from '../registry';

/**
 * 換單：
 * - 輕快（傳回傳出者）：用一張手牌替換傳遞中的情報（不能換明傳）；換上後改為明傳、由傳出者重新傳遞，換下的牌棄置。
 *   換哪一張手牌是結算時才選（D-RULE-11），避免牌被作廢也已經洩漏手牌。
 * - 經典（傳出宣告）：這張換單本身成為情報，改為明傳、方向不變，被換掉的牌棄置。
 */
export const swapCard: CardImpl = {
  effect: 'swap',
  todo: false,
  meta: { tags: ['xmit', 'defense'] },
  bindsXmit: true,
  args(v, seat, at) {
    const x = v.xmit;
    if (!x) return [];
    if (v.ruleset === 'brisk') {
      if (at.at !== 'point' || at.point !== 'back') return [];
      // 不能換掉明傳；換上的牌從手牌選，手上至少要有另一張牌
      if (x.faceUp || v.players[seat]!.hand.length < 2) return [];
      return [{}];
    }
    return at.at === 'point' && at.point === 'xmit' ? [{}] : [];
  },
  valid(s, act) {
    const x = s.xmit;
    if (!x) return false;
    return s.ruleset === 'brisk' ? !x.faceUp : !!act.card;
  },
  resolve(ctx) {
    const x = ctx.s.xmit;
    if (!x) return ctx.fizzle('xmit-gone');
    if (ctx.s.ruleset === 'brisk') {
      if (ctx.phase === 0) {
        const hand = [...ctx.s.players[ctx.act.by]!.hand];
        if (!hand.length) return ctx.fizzle('cond');
        ctx.ask(
          ctx.act.by,
          { q: 'cards', zone: 'hand', owner: ctx.act.by, options: hand, pickMin: 1, pickMax: 1, done: false, label: 'swapCard' },
          1,
        );
        return;
      }
      const inCard = ctx.answer?.[0];
      if (typeof inCard !== 'string' || !ctx.s.players[ctx.act.by]!.hand.includes(inCard)) return ctx.fizzle('ref-gone');
      // 換上後改為明傳、方向不變；重新傳遞從傳出者開始，換下的牌進棄牌堆
      replaceXmit(ctx.s, inCard, { by: ctx.act.by, faceUp: true, mode: 'open', keepDir: true, restart: true, outTo: 'discard' }, ctx.ev);
      return;
    }
    replaceWithSelf(ctx);
  },
};

/** 經典：這張牌離開手牌後直接成為傳遞中的情報；換下的牌棄置 */
function replaceWithSelf(ctx: FxCtx): void {
  const x = ctx.s.xmit!;
  const inCard = ctx.act.card;
  if (!inCard) return ctx.fizzle('cond');
  const out = x.card;
  x.card = inCard;
  x.origin = ctx.act.by;
  // 改為明傳、方向不變；Xmit.id 不變，不重新傳遞
  x.mode = 'open';
  x.faceUp = true;
  delete ctx.s.known[inCard];
  toDiscard(ctx.s, out);
  const outTo: SeatId[] = allSeats(ctx.s);
  ctx.ev.push({ t: 'replace', zone: 'xmit', seat: ctx.act.by, out, in: inCard, faceUp: true, outTo, outPublic: true });
  // 這張牌已經在傳遞中：不要讓結算收尾再把它丟進棄牌堆
  ctx.act.card = null;
}
