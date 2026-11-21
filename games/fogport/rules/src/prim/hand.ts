import { cardDef } from '@fogport/content';
import type { SeatId } from '@platform/game-sdk';
import { mkTrig } from '../events';
import type { FEvent, FState } from '../types';
import { allSeats, push, removeFromHand, toDiscard } from '../util';

// 原語 16：手牌的棄置與展示。

export type DiscardReason = 'limit' | 'cost' | 'effect' | 'played';

/**
 * 從 seat 的手牌棄掉 cards（不在手上的略過，同一張只棄一次）。每張送出 discard 展示事件，
 * 整批推入一次 discarded 觸發（c23.b1、平衡之類的技能訂閱它）。出局清理的棄牌不走這裡（不觸發）。
 * 回傳實際棄掉的牌。
 */
export function discardCards(s: FState, seat: SeatId, cards: string[], reason: DiscardReason, ev: FEvent[]): string[] {
  const p = s.players[seat]!;
  const done: string[] = [];
  for (const c of cards) {
    if (!p.hand.includes(c)) continue;
    removeFromHand(p, c);
    toDiscard(s, c);
    ev.push({ t: 'discard', seat, card: c, reason });
    done.push(c);
  }
  if (done.length) {
    const cls = [...new Set(done.flatMap((c) => cardDef(c).intel.classes))];
    push(s, { s: 'emit', trig: mkTrig('discarded', { seat, by: seat, card: done[0]!, cards: [...done], cls, extra: { reason } }) });
  }
  return done;
}

/**
 * 公開展示手牌（c25.b2 展示同色手牌）：牌留在手上，所有人都知道這幾張在他手上。
 * 送出公開的 show 事件；不在手上的略過。回傳實際展示的牌
 */
export function showCards(s: FState, seat: SeatId, cards: string[], ev: FEvent[]): string[] {
  const p = s.players[seat]!;
  const shown = [...new Set(cards)].filter((c) => p.hand.includes(c));
  if (!shown.length) return [];
  for (const c of shown) s.known[c] = allSeats(s);
  ev.push({ t: 'show', seat, cards: [...shown] });
  return shown;
}
