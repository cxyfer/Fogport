import type { SeatId } from '@platform/game-sdk';
import type { FEvent, FState } from '../types';
import { allSeats, ensureDeck, union } from '../util';

// 原語 4：牌庫操作。牌堆的最上面是陣列尾端，最底是索引 0。
// 檢視中的牌會暫時離開牌庫、記在 s.looks（seat＝-1 代表公開展示）；效果結束前必須全部放回或使用，否則牌就遺失。

export { ensureDeck };

const entry = (s: FState, seat: SeatId) => s.looks.find((l) => l.seat === seat && l.zone === 'deck');

/** 檢視牌庫頂 n 張（先洗入棄牌堆再檢視，避免洗牌後又被看到）。回傳由上到下的牌；只有檢視者知道 */
export function lookTop(s: FState, seat: SeatId, n: number, ev: FEvent[]): string[] {
  ensureDeck(s, n, ev);
  const cards: string[] = [];
  for (let i = 0; i < n && s.deck.length; i++) cards.push(s.deck.pop()!);
  const e = entry(s, seat);
  if (e) e.cards.push(...cards);
  else s.looks.push({ seat, zone: 'deck', owner: null, cards: [...cards] });
  for (const c of cards) s.known[c] = union(s.known[c] ?? [], [seat]);
  ev.push({ t: 'look', seat, zone: 'deck', owner: null, cards: [...cards] });
  return cards;
}

/** 公開展示牌庫頂 n 張：所有人都看得到；牌離開牌庫進入公開檢視區 */
export function revealTop(s: FState, n: number, ev: FEvent[]): string[] {
  ensureDeck(s, n, ev);
  const cards: string[] = [];
  for (let i = 0; i < n && s.deck.length; i++) cards.push(s.deck.pop()!);
  const e = entry(s, -1);
  if (e) e.cards.push(...cards);
  else s.looks.push({ seat: -1, zone: 'deck', owner: null, cards: [...cards] });
  for (const c of cards) s.known[c] = allSeats(s);
  ev.push({ t: 'reveal-top', cards: [...cards] });
  return cards;
}

/** 從檢視區移走一張牌（被使用或放回）。seat＝檢視者；-1＝公開展示區 */
export function takeFromLook(s: FState, seat: SeatId, card: string): boolean {
  const e = entry(s, seat);
  if (!e) return false;
  const i = e.cards.indexOf(card);
  if (i < 0) return false;
  e.cards.splice(i, 1);
  if (!e.cards.length) s.looks = s.looks.filter((l) => l !== e);
  return true;
}

/** 檢視區剩下的牌（由上到下） */
export const looked = (s: FState, seat: SeatId): string[] => [...(entry(s, seat)?.cards ?? [])];

/**
 * 取出檢視區中真的要放回的牌：重複的、不在檢視區的略過（B10：模擬世界裡的回答可能不一致，不能 throw）。
 * 牌留在檢視區的，放到牌庫後仍算檢視者知道（之後可能再被放回或使用）
 */
function takeLooked(s: FState, seat: SeatId, cards: string[]): string[] {
  const ok: string[] = [];
  for (const c of cards) if (takeFromLook(s, seat, c)) ok.push(c);
  return ok;
}

/** 放回牌庫頂：cards[0] 最後在最上面。只放回真的在 seat 檢視區的牌 */
export function putTop(s: FState, seat: SeatId, cards: string[], ev: FEvent[]): void {
  const ok = takeLooked(s, seat, cards);
  if (!ok.length) return;
  for (let i = ok.length - 1; i >= 0; i--) s.deck.push(ok[i]!);
  ev.push({ t: 'deck-put', seat, top: ok.length, bottom: 0, cards: [...ok] });
}

/** 放到牌庫底：cards[0] 成為最底的牌。只放回真的在 seat 檢視區的牌 */
export function putBottom(s: FState, seat: SeatId, cards: string[], ev: FEvent[]): void {
  const ok = takeLooked(s, seat, cards);
  if (!ok.length) return;
  s.deck.unshift(...ok);
  ev.push({ t: 'deck-put', seat, top: 0, bottom: ok.length, cards: [...ok] });
}

/** 取走牌庫最底的一張（牌庫不足時先洗入棄牌堆）；不給任何人知道 */
export function takeBottom(s: FState, ev: FEvent[]): string | null {
  ensureDeck(s, 1, ev);
  return s.deck.shift() ?? null;
}
