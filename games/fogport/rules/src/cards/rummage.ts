import { canTarget, extraTargetsFor } from '../mods';
import { discardCards } from '../prim/hand';
import { targetSets } from '../prim/multi';
import type { ArgSet, CardImpl } from '../registry';

/**
 * 抄檢（輕快，自己回合的出牌階段；c16.b1 可延伸到他人回合）：檢視一名玩家（含自己）的手牌，
 * 選 1 張棄置。詢問時把對方的整副手牌列為選項，其他人只看到張數（choose 的 redact）。
 * 多目標（ModHooks.extraTargets，c07.b1）：目標數＝1 + 額外數，逐一檢視並各棄 1 張；
 * 合法參數只列「恰好這麼多個」的組合，不枚舉所有子集（ENGINE_DESIGN §9）。
 * 當情報時是偽報、傳遞方式任選，由內容資料（IntelSpec.anyMode）處理。
 */
export const rummageCard: CardImpl = {
  effect: 'rummage',
  todo: false,
  meta: { tags: ['harm', 'info'], targetsHarm: true },
  bindsXmit: false,
  args(v, seat) {
    const candidates = v.players.filter((p) => p.alive && canTarget(v, 'rummage', seat, p.seat)).map((p) => p.seat);
    return targetSets(v, 'rummage', seat, candidates).map((targets): ArgSet => ({ targets }));
  },
  valid(s, act) {
    const n = act.targets.length;
    // 宣告時合法、結算時修飾器可能已失效：上限用現在的額外目標數重算；重複的目標不合法
    return n >= 1 && n <= 1 + extraTargetsFor(s, 'rummage', act.by) && new Set(act.targets).size === n;
  },
  resolve(ctx) {
    const { s, act, ev } = ctx;
    // phase n＝前 n 個目標都已問完；data＝上一個問題的目標座位（ask 時帶進下一個 phase）
    if (ctx.phase > 0) {
      const target = typeof ctx.data === 'number' ? ctx.data : null;
      const card = String(ctx.answer?.[0] ?? '');
      if (target !== null && card && s.players[target]!.hand.includes(card)) discardCards(s, target, [card], 'effect', ev);
    }
    // 依序找下一個還有手牌的目標；手牌為空的目標直接跳過（可以指定，但沒有牌可棄）
    for (let i = ctx.phase; i < act.targets.length; i++) {
      const target = act.targets[i]!;
      const hand = s.players[target]!.hand;
      if (!hand.length) continue;
      ctx.ask(
        act.by,
        { q: 'cards', zone: 'hand', owner: target, options: [...hand], pickMin: 1, pickMax: 1, done: false, label: 'rummageDiscard' },
        i + 1,
        target,
      );
      return;
    }
  },
};
