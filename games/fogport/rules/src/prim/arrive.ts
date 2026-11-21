import type { SeatId } from '@platform/game-sdk';
import type { FEvent, FState } from '../types';
import { P, push } from '../util';

// 原語 6：候選者到達。核心的 arrive 步驟已經處理「經典開全員窗口、輕快併進接收決策」；
// 這裡提供批次實作者會用到的兩個操作：直接讓某人成為候選者（過手），以及把傳遞改交給某人（攔截）。

/** 讓 seat 成為目前的候選者（清掉原本的宣告），之後走一般的抵達流程 */
export function arriveAt(s: FState, seat: SeatId): boolean {
  const x = s.xmit;
  if (!x || !s.players[seat]?.alive) return false;
  x.declared = null;
  x.candidate = null;
  push(s, { s: 'arrive', seat });
  return true;
}

/**
 * 把傳遞改交給 seat（攔截）。他可以收下，或不收下讓傳遞繼續：
 * 輕快從攔截者繼續往下傳；經典回到原路徑的位置。傳出者自己不能被指定。
 */
export function divertXmit(s: FState, seat: SeatId, ev: FEvent[]): boolean {
  const x = s.xmit;
  if (!x || !s.players[seat]?.alive || seat === x.sender) {
    ev.push({ t: 'fizzle', item: null, skill: null, reason: x ? 'cond' : 'xmit-gone' });
    return false;
  }
  x.diverted = seat;
  if (P(s).arrivalWindow === 'candidate') {
    x.pos = seat;
    x.resumeAt = null;
  } else {
    x.resumeAt = { pos: x.pos, candidate: x.candidate };
  }
  return arriveAt(s, seat);
}
