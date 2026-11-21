import type { SeatId } from '@platform/game-sdk';
import type { FEvent, FState, Step } from '../types';
import { push } from '../util';

// 原語 12：輸掉遊戲（c19 的固定規則）。不是出局：不寫 ElimRecord、不觸發出局技能、不算進「最先出局」。
// 本人一律判輸（out: 'lost'），即使隊伍贏了。之後如果只剩一人存活，照常判最後存活者獲勝。

/**
 * follow＝true（技能呼叫）：推入清理 → 判定 → 本人是行動者時中止本回合（A9）。
 * runCheck 一次判多人時傳 false，自己把後續流程合併推入
 */
export function loseGame(s: FState, seat: SeatId, ev: FEvent[], follow = true): boolean {
  const p = s.players[seat]!;
  if (!p.alive) return false;
  p.alive = false;
  p.out = 'lost';
  p.idRevealed = true;
  if (p.character) {
    p.faceUp = true;
    p.charPublic = true;
  }
  ev.push({ t: 'lost', seat, identity: { ...p.identity }, character: p.character });
  // 棄手牌；情報區處理同出局（經典棄、輕快保留）
  if (follow) {
    const steps: Step[] = [{ s: 'cleanup', seat }, { s: 'check', by: null, cause: null }];
    if (seat === s.active) steps.push({ s: 'abort-turn' });
    push(s, ...steps);
  }
  return true;
}
