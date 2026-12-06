import type { CardImpl } from '../registry';
import type { StackItem } from '../types';

/**
 * 作廢：使堆疊最上層的一張功能牌失效（只針對牌；作廢可以被作廢）。
 * D-RULE-23：目標嚴格是放上堆疊時的最上層項目；技能不是合法目標；unvoidable 的項目不列。
 * 經典只能回應他人使用的牌（ActionSpec.othersOnly，由 legal 的通用條件處理）。
 */
export const voidCard: CardImpl = {
  effect: 'void',
  todo: false,
  meta: { tags: ['defense'] },
  refTop: true,
  bindsXmit: false,
  args(v) {
    const top = v.stack[v.stack.length - 1];
    return top && !top.voided && !top.unvoidable && top.src === 'card' ? [{}] : [];
  },
  valid(s, act) {
    const id = (act as StackItem).refItem;
    const t = s.stack.find((x) => x.id === id);
    // 只能作廢牌：技能項目（src==='skill'）不是合法目標（內容與 §11.3 的紅線）
    return !!t && !t.voided && !t.unvoidable && t.src === 'card';
  },
  resolve(ctx) {
    const t = ctx.s.stack.find((x) => x.id === ctx.item?.refItem);
    if (!t) return ctx.fizzle('cond');
    t.voided = true;
    t.data.voidedBy = ctx.act.by;
  },
};
