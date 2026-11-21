import { cardDef, type IdentityAction } from '@fogport/content';
import type { SeatId } from '@platform/game-sdk';
import { mkTrig } from '../events';
import type { FEvent, FState } from '../types';
import { drawCards, push } from '../util';
import { discardCards } from './hand';

// 原語 15：身分動作表。探口風、布告牌面上有「各身分對應的動作」；對象依自己的身分執行抽 2 或棄 1。

/** 這張牌對 seat 的身分要執行哪個動作；牌沒有身分表就回傳 null */
export function idTableAction(s: FState, token: string, seat: SeatId): IdentityAction | null {
  const t = cardDef(token).identityTable;
  return t ? t.byFaction[s.players[seat]!.identity.faction] : null;
}

/**
 * 執行動作並 emit probeAction（by＝發動者；punishProbeEffect 之類的技能訂閱它）。
 * 棄 1 要棄哪張由本人先用 ask 選好，帶進 discardCard；手牌只剩 1 張時可省略；手牌為 0 時什麼都不做。
 */
export function runIdAction(s: FState, seat: SeatId, action: IdentityAction, by: SeatId, ev: FEvent[], discardCard?: string): void {
  const p = s.players[seat]!;
  // 先推 probeAction（後結算）；棄牌的 discarded 觸發推在上面，先結算
  push(s, { s: 'emit', trig: mkTrig('probeAction', { seat, by, action, extra: { do: action } }) });
  if (action === 'draw2') drawCards(s, seat, 2, ev);
  else if (p.hand.length) {
    const c = discardCard ?? (p.hand.length === 1 ? p.hand[0]! : null);
    if (c) discardCards(s, seat, [c], 'effect', ev);
  }
}
