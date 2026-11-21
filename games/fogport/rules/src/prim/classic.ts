import type { SeatId } from '@platform/game-sdk';
import type { FEvent, FState, Xmit } from '../types';
import { P } from '../util';

// 原語 16：經典專有（壓制關係）。急件（must）與封鎖（skip）的合併規則（D-RULE-13、R-RESP-03）：
// 經典：「必須收下」壓過「略過」，不論結算順序；輕快：後結算的覆蓋先結算的。
// 被急件指定者（must 或 forcedBy）不能被過手轉走，封鎖對他也無效。

export function addFlag(s: FState, x: Xmit, seat: SeatId, flag: 'must' | 'skip', ev: FEvent[]): void {
  const precedence = P(s).precedence;
  if (flag === 'must') {
    if (!x.must.includes(seat)) x.must.push(seat);
    if (!precedence) x.skip = x.skip.filter((y) => y !== seat);
  } else {
    if (!x.skip.includes(seat)) x.skip.push(seat);
    if (!precedence) x.must = x.must.filter((y) => y !== seat);
  }
  ev.push({ t: 'flag', seat, flag });
}

/** 這位候選者是否被強制收下（急件或過手）；他不能拒收，也不能被過手轉走 */
export const isForcedAccept = (x: Pick<Xmit, 'must' | 'forcedBy'>, seat: SeatId): boolean =>
  x.must.includes(seat) || x.forcedBy.some((f) => f.seat === seat);

/** 候選者被封鎖：封鎖生效，除非同時被急件指定（經典） */
export const isSkipped = (s: FState, x: Pick<Xmit, 'must' | 'skip'>, seat: SeatId): boolean =>
  x.skip.includes(seat) && !(P(s).precedence && x.must.includes(seat));
