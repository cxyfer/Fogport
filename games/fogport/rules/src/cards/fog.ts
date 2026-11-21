import type { SeatId } from '@platform/game-sdk';
import { revealTop, takeFromLook } from '../prim/deck';
import { placeIntel } from '../prim/place';
import type { CardImpl, FxCtx } from '../registry';
import type { Json } from '../types';
import { push, seatsFrom, toDiscard } from '../util';

interface FogData {
  order: SeatId[];
  i: number;
  pool: string[];
}

/** 問下一位存活玩家從公開的候選牌中選一張；沒有牌可選就回傳 false */
function askNext(ctx: FxCtx, order: SeatId[], i: number, pool: string[]): boolean {
  if (i >= order.length || !pool.length) return false;
  ctx.ask(
    order[i]!,
    { q: 'cards', zone: 'discard', owner: null, options: [...pool], pickMin: 1, pickMax: 1, done: false, label: 'fogPick' },
    1,
    { order: [...order], i, pool: [...pool] },
  );
  return true;
}

/**
 * 迷霧（經典，自己回合的出牌階段）：翻開等同存活人數的牌，從使用者起依座位順序，
 * 每位存活玩家各選 1 張放到自己面前。A9：全部放完後只判定一次（視為同時放置）。
 * 整張牌在回應點被作廢時不會有任何放置（核心在結算前就跳過）。
 *
 * 翻開的牌先公開展示（reveal-top 事件）再放進公開的棄牌堆，選到時從棄牌堆移進情報區：
 * 這樣公開資訊只存在於公開區域，不必留下 seat=-1 的 look 讓核心的 hiddenFacts 誤判成洩漏。
 */
export const fogCard: CardImpl = {
  effect: 'fog',
  todo: false,
  meta: { tags: ['info'] },
  bindsXmit: false,
  args(v) {
    return v.deckCount + v.discard.length > 0 ? [{}] : [];
  },
  valid: () => true,
  resolve(ctx) {
    const { s, ev, act } = ctx;
    const by = act.by;
    if (ctx.phase === 0) {
      const order = [by, ...seatsFrom(by, 'cw', s.n).filter((x) => x !== by)].filter((x) => s.players[x]!.alive);
      const cards = revealTop(s, order.length, ev);
      if (!cards.length) return ctx.fizzle('cond');
      for (const c of cards) if (takeFromLook(s, -1, c)) toDiscard(s, c);
      askNext(ctx, order, 0, cards);
      return;
    }
    const data = ctx.data as unknown as FogData | null;
    if (!data || !Array.isArray(data.order) || !Array.isArray(data.pool)) return ctx.fizzle('cond');
    const card = String(ctx.answer?.[0] ?? '');
    const picked = data.pool.includes(card) ? card : null;
    const seat = data.order[data.i];
    if (picked && seat !== undefined) {
      const ok = placeIntel(
        s,
        seat,
        [{ card: picked, from: 'discard' }],
        { by, via: 'place', cause: { kind: 'card', seat: by, id: 'fog' }, deferCheck: true },
        ev,
      );
      // 放置失敗時牌留在公開的棄牌堆（不重複放入）
      void ok;
    }
    const pool = picked ? data.pool.filter((c) => c !== picked) : data.pool;
    if (askNext(ctx, data.order, data.i + 1, pool)) return;
    push(s, { s: 'check', by, cause: { kind: 'card', seat: by, id: 'fog' } });
  },
};
