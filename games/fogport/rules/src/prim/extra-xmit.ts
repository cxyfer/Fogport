import type { SeatId } from '@platform/game-sdk';
import type { FState } from '../types';

// 原語 11：額外傳出一次、傳遞方式任選（c13.b2）。
// 傳遞階段結束後如果 xmitLeft > 0，核心再推一次 xmit 步驟；第二次無牌就跳過。

export function grantExtraXmit(s: FState, seat: SeatId, o: { anyMode: boolean }): boolean {
  const p = s.players[seat]!;
  if (!p.alive || seat !== s.active) return false;
  s.xmitLeft++;
  if (o.anyMode && !p.turnFlags.includes('anyMode')) p.turnFlags.push('anyMode');
  return true;
}
