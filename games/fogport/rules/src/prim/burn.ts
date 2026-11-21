import type { SeatId } from '@platform/game-sdk';
import { mkTrig } from '../events';
import type { FEvent, FState } from '../types';
import { isEncrypted, push, toDiscard } from '../util';
import { isForgeryCard } from './place';

/**
 * 焚毀情報區的一張牌（進棄牌堆）。加密的牌不能被焚毀（輕快）；forgeryOnly 時只能焚毀偽報。
 * 成功時推入 burned 事件與一次判定，回傳 true。
 */
export function burnFromArea(s: FState, owner: SeatId, token: string, by: SeatId, ev: FEvent[], forgeryOnly = false): boolean {
  const p = s.players[owner]!;
  const i = p.area.findIndex((e) => e.card === token);
  if (i < 0 || isEncrypted(s, token) || (forgeryOnly && !isForgeryCard(token))) {
    ev.push({ t: 'fizzle', item: null, skill: null, reason: i < 0 ? 'ref-gone' : 'cond' });
    return false;
  }
  const cls = p.area[i]!.card;
  p.area.splice(i, 1);
  p.gainedThisTurn = p.gainedThisTurn.filter((c) => c !== token);
  toDiscard(s, token);
  ev.push({ t: 'burn', seat: owner, card: token, by });
  push(
    s,
    { s: 'emit', trig: mkTrig('burned', { seat: owner, by, card: cls, cards: [cls] }) },
    { s: 'check', by: null, cause: null },
  );
  return true;
}
