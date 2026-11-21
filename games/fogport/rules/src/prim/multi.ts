import type { SeatId } from '@platform/game-sdk';
import { extraTargetsFor } from '../mods';
import type { FxCtx } from '../registry';
import type { Act, ViewLike } from '../types';

// 原語 13：多目標與按需選擇。選擇一律走 ctx.ask；多目標用 Act.targets。
// 組合列舉只允許 pickMax ≤ 2，所以選 3 張以上用「一次選一張」的迴圈：達到下限後可用 [] 表示完成。

export interface CardLoop {
  zone: 'hand' | 'area' | 'discard' | 'look' | 'xmit' | 'exile';
  owner: SeatId | null;
  /** 還可以選的牌 */
  options: string[];
  /** 已經選好的牌 */
  picked: string[];
  min: number;
  max: number;
  label: string;
}

/** 問下一張：還沒到上限就繼續問；達到下限時多一個「完成」。已選好的牌放在 data 帶進下一個 phase */
export function askCardLoop(ctx: FxCtx, seat: SeatId, l: CardLoop, nextPhase: number): void {
  ctx.ask(
    seat,
    {
      q: 'cards',
      zone: l.zone,
      owner: l.owner,
      options: l.options.filter((c) => !l.picked.includes(c)),
      pickMin: l.picked.length >= l.min ? 0 : 1,
      pickMax: 1,
      done: l.picked.length >= l.min,
      label: l.label,
    },
    nextPhase,
    l.picked,
  );
}

/**
 * 迴圈的回答：回傳 { picked, finished }。pick 為空代表完成；達到上限也算完成。
 * 呼叫端在 finished 為 false 時以新的 picked 再呼叫 askCardLoop。
 */
export function stepCardLoop(l: CardLoop, answer: Array<string | number>): { picked: string[]; finished: boolean } {
  if (!answer.length) return { picked: l.picked, finished: true };
  const picked = [...l.picked, String(answer[0])];
  return { picked, finished: picked.length >= l.max };
}

/** 多目標的牌被改變目標（挑撥）：只改第一個目標 */
export function retarget(act: Act, seat: SeatId): void {
  if (act.targets.length) act.targets = [seat, ...act.targets.slice(1)];
}

/**
 * 多目標效果（ModHooks.extraTargets）的合法目標組合。
 * 依 extraTargetsFor 算出「恰好 base + 額外數」個目標，只枚舉這個數量、不枚舉所有子集，
 * 避免 legal 指令數隨人數爆炸（ENGINE_DESIGN §9）；候選不足時用全部候選，效果仍然可用。
 * 候選依傳入順序（座位號）排列，組合也是遞增順序，讓合法指令的 canonical 穩定。
 */
export function targetSets(v: ViewLike, effect: string, by: SeatId, candidates: SeatId[], base = 1): SeatId[][] {
  const want = base + Math.max(0, extraTargetsFor(v, effect, by));
  const k = Math.min(want, candidates.length);
  if (k <= 0) return [];
  const out: SeatId[][] = [];
  const walk = (start: number, acc: SeatId[]): void => {
    if (acc.length === k) {
      out.push([...acc]);
      return;
    }
    for (let i = start; i < candidates.length; i++) {
      acc.push(candidates[i]!);
      walk(i + 1, acc);
      acc.pop();
    }
  };
  walk(0, []);
  return out;
}
