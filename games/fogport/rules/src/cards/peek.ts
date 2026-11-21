import { cardDef, type IntelClass } from '@fogport/content';
import type { CardImpl, FxCtx } from '../registry';
import { drawCards, union } from '../util';

/** 經典的宣告用色：情報類別共三種（複合情報同時屬於兩個類別） */
const COLORS: IntelClass[] = ['tide', 'amber', 'forgery'];

/** 讓使用者知道傳遞中的情報：加入 known 並送出只給他的 peek 事件 */
function look(ctx: FxCtx): void {
  const x = ctx.s.xmit;
  if (!x) return;
  ctx.s.known[x.card] = union(ctx.s.known[x.card] ?? [], [ctx.act.by]);
  ctx.ev.push({ t: 'peek', seat: ctx.act.by, card: x.card });
}

/**
 * 窺鏡：
 * - 輕快（傳出宣告）：檢視一張未翻開的傳遞中情報，沒有猜色。
 * - 經典（情報傳到自己面前）：先宣告一種顏色再檢視；猜中可公開並抽 1 張，之後仍可收下或拒收。
 * 兩套規則組都只能看尚未翻開的情報。
 */
export const peekCard: CardImpl = {
  effect: 'peek',
  todo: false,
  meta: { tags: ['info'] },
  bindsXmit: true,
  args(v, seat, at) {
    const x = v.xmit;
    if (!x || x.faceUp) return [];
    if (v.ruleset === 'brisk') return at.at === 'point' && at.point === 'xmit' ? [{}] : [];
    // 經典：情報抵達自己面前（抵達窗口）時才能使用
    return at.at === 'point' && at.point === 'arrive' && x.candidate === seat ? [{}] : [];
  },
  valid(s, act) {
    const x = s.xmit;
    if (!x || x.faceUp) return false;
    return s.ruleset === 'brisk' || x.candidate === act.by;
  },
  resolve(ctx) {
    const x = ctx.s.xmit;
    if (!x) return ctx.fizzle('xmit-gone');
    if (ctx.s.ruleset === 'brisk') {
      look(ctx);
      return;
    }
    // 經典：先宣告顏色
    if (ctx.phase === 0) {
      ctx.ask(ctx.act.by, { q: 'color', options: [...COLORS], label: 'peekColor' }, 1);
      return;
    }
    if (ctx.phase === 1) {
      const guess = ctx.answer?.[0];
      // 重播資料缺失時視為沒有宣告：只檢視
      const color = typeof guess === 'string' && (COLORS as string[]).includes(guess) ? (guess as IntelClass) : null;
      if (color === null) {
        look(ctx);
        return;
      }
      ctx.ev.push({ t: 'announce', seat: ctx.act.by, what: 'color', value: color });
      look(ctx);
      // 猜中：由使用者決定是否公開並抽 1 張；不公開時其他人什麼都不知道
      if (cardDef(x.card).intel.classes.includes(color)) {
        ctx.ask(ctx.act.by, { q: 'option', options: ['reveal', 'keep'], label: 'peekReveal' }, 2, color);
      }
      return;
    }
    // 猜中後的選擇：顏色放在 data（模擬世界的 data 可能是 null）
    const color = typeof ctx.data === 'string' && (COLORS as string[]).includes(ctx.data) ? (ctx.data as IntelClass) : null;
    if (color === null || !cardDef(x.card).intel.classes.includes(color)) return;
    if (String(ctx.answer?.[0] ?? 'keep') !== 'reveal') return;
    x.faceUp = true;
    delete ctx.s.known[x.card];
    drawCards(ctx.s, ctx.act.by, 1, ctx.ev);
  },
};
