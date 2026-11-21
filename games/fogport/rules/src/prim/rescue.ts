import type { SeatId } from '@platform/game-sdk';
import type { FEvent, FState } from '../types';

// 原語 17：救援。出局管線的 beforeElim 階段中，把座位撤出這一批出局並留下紀錄。
// 紀錄讓任務（rescueInvalidates，例如經典 c19 的「被救援則不成立」）與技能（經典 c17.k2 的搜取）查得到。

/**
 * 記下 seat 被 by 救援（by＝null 表示由管線自動認定，例如焚毀偽報讓座位脫離出局條件）。
 * 同一回合同一個座位只記一次；送出公開的 rescued 事件。回傳 false＝重複或不成立的救援
 */
export function markRescued(s: FState, seat: SeatId, by: SeatId | null, ev: FEvent[]): boolean {
  const p = s.players[seat]!;
  if (!p.alive) return false;
  if (s.rescues.some((r) => r.seat === seat && r.turn === s.turn)) return false;
  s.rescues.push({ seat, by, turn: s.turn });
  ev.push({ t: 'rescued', seat, by });
  return true;
}

/** 這個座位這一回合是否被救援過（同一回合只可能有一次） */
export const rescuedThisTurn = (s: Pick<FState, 'rescues' | 'turn'>, seat: SeatId): boolean => s.rescues.some((r) => r.seat === seat && r.turn === s.turn);

/** 這個座位是否被救援過（整局） */
export const wasRescued = (s: Pick<FState, 'rescues'>, seat: SeatId): boolean => s.rescues.some((r) => r.seat === seat);
