import type { Mode } from '@fogport/content';
import type { SeatId } from '@platform/game-sdk';
import type { FEvent, FState } from '../types';
import { allSeats, isEncrypted, toDiscard } from '../util';

// 原語 18：情報區的牌移到別處（收為手牌、放回牌庫、棄掉）。c18.k3、c06.k1、c19.k3 用。
// 加密的牌不能從情報區移出（與 canTake 一致）；移出時清掉 gainedThisTurn。

export type AreaDest = 'hand' | 'deckTop' | 'deckBottom' | 'discard';

export interface AreaMoveOpts {
  /** hand：收給誰（預設原持有者） */
  to?: SeatId;
  /** 知道這張牌的人（預設所有人：牌本來就在公開的情報區） */
  knownTo?: SeatId[];
}

/**
 * 把 owner 情報區的 token 移到 to：手牌、牌庫頂、牌庫底、棄牌堆。
 * 送出對應的展示事件與 fizzle；回傳是否成功
 */
export function moveFromArea(s: FState, owner: SeatId, token: string, to: AreaDest, ev: FEvent[], o: AreaMoveOpts = {}): boolean {
  const p = s.players[owner]!;
  // 收為手牌的對象必須存活：不能把牌塞進出局者的手牌（否則清理過的手牌又長出來）
  const destSeat = o.to ?? owner;
  if (to === 'hand' && !s.players[destSeat]!.alive) {
    ev.push({ t: 'fizzle', item: null, skill: null, reason: 'target-out' });
    return false;
  }
  const i = p.area.findIndex((e) => e.card === token);
  if (i < 0) {
    ev.push({ t: 'fizzle', item: null, skill: null, reason: 'ref-gone' });
    return false;
  }
  if (isEncrypted(s, token)) {
    ev.push({ t: 'fizzle', item: null, skill: null, reason: 'encrypted' });
    return false;
  }
  p.area.splice(i, 1);
  p.gainedThisTurn = p.gainedThisTurn.filter((c) => c !== token);
  if (to === 'hand') {
    const dest = s.players[destSeat]!;
    dest.hand.push(token);
    s.known[token] = [...new Set(o.knownTo ?? allSeats(s))].sort((a, b) => a - b);
    ev.push({ t: 'take', seat: dest.seat, from: owner, card: token });
  } else if (to === 'discard') {
    toDiscard(s, token);
    ev.push({ t: 'discard', seat: owner, card: token, reason: 'effect' });
  } else {
    if (to === 'deckTop') s.deck.push(token);
    else s.deck.unshift(token);
    delete s.known[token];
    ev.push({ t: 'deck-put', seat: owner, top: to === 'deckTop' ? 1 : 0, bottom: to === 'deckBottom' ? 1 : 0, cards: [token] });
  }
  return true;
}
