import type { SeatId } from '@platform/game-sdk';
import type { FCmd, FState, Question, QuestionRedacted, Step } from './types';
import { union } from './util';

// 通用選擇（ENGINE_DESIGN §2.6）：問一位玩家一個問題，答案以 { t: 'choose', pick } 送回。
// 組合列舉只允許 pickMax ≤ 2；要選 3 張以上就用「一次選一張」的迴圈（pickMax: 1，達到下限後 done: true）。

type Pick = Array<string | number>;

const choose = (pick: Pick): FCmd => ({ t: 'choose', pick });

function combos<T>(xs: T[], k: number): T[][] {
  if (k === 0) return [[]];
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i++) for (const rest of combos(xs.slice(i + 1), k - 1)) out.push([xs[i]!, ...rest]);
  return out;
}

/** 這個問題所有合法的回答（依規範排序：牌 token 字典序、座位號遞增） */
export function choiceLegal(q: Question): FCmd[] {
  switch (q.q) {
    case 'cards': {
      const opts = [...new Set(q.options)].sort();
      return picksOf(opts, q.pickMin, q.pickMax, q.done).map(choose);
    }
    case 'seats': {
      const opts = [...new Set(q.options)].sort((a, b) => a - b);
      return picksOf(opts, q.pickMin, q.pickMax, false).map(choose);
    }
    default:
      return q.options.map((o) => choose([o]));
  }
}

function picksOf<T extends string | number>(opts: T[], min: number, max: number, done: boolean): T[][] {
  const out: T[][] = [];
  const lo = Math.min(min, opts.length);
  for (let k = lo; k <= Math.min(max, opts.length); k++) {
    if (k === 0 && !(min === 0 || done)) continue;
    out.push(...combos(opts, k));
  }
  // 一次選一張的迴圈：還沒到下限就不能完成；達到下限後 [] 才合法
  if (done && !out.some((p) => p.length === 0)) out.unshift([]);
  return out;
}

/** 逾時預設（RULES §11）：牌取前 pickMin 張（下限 0 時完成）、座位取第一個、其餘取第一個選項 */
export function choiceTimeout(q: Question): FCmd {
  switch (q.q) {
    case 'cards': {
      const opts = [...new Set(q.options)].sort();
      return choose(q.pickMin === 0 ? [] : opts.slice(0, Math.min(q.pickMin, opts.length)));
    }
    case 'seats': {
      const opts = [...new Set(q.options)].sort((a, b) => a - b);
      return choose(q.pickMin === 0 ? [] : opts.slice(0, Math.min(q.pickMin, opts.length)));
    }
    default:
      return choose([q.options[0]!]);
  }
}

/** 非選擇者只看到種類與選項張數 */
export const redactQuestion = (q: Question): QuestionRedacted => ({
  q: q.q,
  label: q.label,
  count: q.q === 'cards' || q.q === 'seats' || q.q === 'option' || q.q === 'color' || q.q === 'faction' ? q.options.length : 0,
});

/**
 * 開一個 choose／setup decision。選項中的牌如果原本不公開（他人手牌、傳遞中、移出遊戲），
 * 選擇者從此知道它們是哪張（known 統一由這裡加入，再由 view 與 hiddenFacts 涵蓋）。
 */
export function ask(s: FState, seat: SeatId, q: Question, then: Step, kind: 'choose' | 'setup' = 'choose'): boolean {
  // 沒有合法答案（例如全員出局後的「選一位玩家」）：不要開一道永遠答不了的題，回報失敗讓呼叫端處理
  if (choiceLegal(q).length === 0) return false;
  if (q.q === 'cards') {
    const hidden = q.zone === 'hand' || q.zone === 'xmit' || q.zone === 'exile';
    if (hidden) for (const c of q.options) s.known[c] = union(s.known[c] ?? [], [seat]);
  }
  s.decision = { k: kind, seat, q, then };
  return true;
}

/** 把回答寫進接續步驟（fx 的 answer、win-pipe 的 picks） */
export function attachAnswer(then: Step, pick: Pick): Step {
  if (then.s === 'fx') return { ...then, answer: pick };
  if (then.s === 'win-pipe') return { ...then, picks: [...then.picks, ...(pick as number[])] };
  return then;
}
