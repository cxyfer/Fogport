import type { FEvent, FState, Step } from '../types';
import { push } from '../util';

// 原語 7：傳回傳出者。核心的 back 步驟開全員窗口，之後傳出者必須收下；
// 如果情報在窗口中被換單重新傳遞（Xmit.id 改變），就不再強制收下。

/** 與傳遞狀態機有關、換單重傳時必須作廢的待辦步驟 */
const XMIT_STEPS: ReadonlySet<Step['s']> = new Set(['move', 'arrive', 'decide', 'receive', 'commit', 'back']);

/** 把情報立刻送回傳出者（不再經過其他候選者）：走一般的抵達流程，傳出者必須收下 */
export function returnToSender(s: FState): boolean {
  const x = s.xmit;
  if (!x) return false;
  x.declared = null;
  x.candidate = null;
  push(s, { s: 'arrive', seat: x.sender });
  return true;
}

/**
 * 重新傳遞：Xmit.id 遞增，從傳出者重新開始。舊傳遞留在流程中的待辦步驟全部作廢，改推一個 move。
 * 堆疊上綁定舊 xmitId 的效果在結算時失敗（xmit-gone）。
 */
export function restartXmit(s: FState, ev: FEvent[]): boolean {
  const x = s.xmit;
  if (!x) {
    ev.push({ t: 'fizzle', item: null, skill: null, reason: 'xmit-gone' });
    return false;
  }
  x.id = ++s.xmitSeq;
  x.pos = x.sender;
  x.candidate = null;
  x.declared = null;
  x.delivered = false;
  x.returned = false;
  x.diverted = null;
  x.resumeAt = null;
  s.flow = s.flow.filter((st) => !XMIT_STEPS.has(st.s));
  push(s, { s: 'move' });
  return true;
}
