import { divertXmit } from '../prim/arrive';
import type { CardImpl } from '../registry';

/**
 * 攔截：
 * - 輕快（接收宣告）：他人宣告收下時，取消這次接收，把情報改傳到自己面前；可以收下，或從自己的位置繼續往下傳。
 * - 經典（傳出宣告）：他人回合傳出時，把情報改傳到自己面前；不收下就回到原本的路徑。
 * 兩個規則組都由 divertXmit 處理（傳出者自己不能攔截）。
 */
export const interceptCard: CardImpl = {
  effect: 'intercept',
  todo: false,
  meta: { tags: ['xmit', 'defense'] },
  bindsXmit: true,
  args(v, seat, at) {
    const x = v.xmit;
    if (!x || x.sender === seat) return [];
    if (v.ruleset === 'brisk') {
      return at.at === 'point' && at.point === 'recv' && !!x.declared && x.declared.seat !== seat ? [{}] : [];
    }
    return at.at === 'point' && at.point === 'xmit' ? [{}] : [];
  },
  valid(s, act) {
    const x = s.xmit;
    if (!x || x.sender === act.by) return false;
    return s.ruleset === 'brisk' ? !!x.declared && x.declared.seat !== act.by : true;
  },
  resolve(ctx) {
    // 改傳到攔截者面前，之後由一般的抵達流程接手
    divertXmit(ctx.s, ctx.act.by, ctx.ev);
  },
};
