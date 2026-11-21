import type { IntelClass, Mode } from '@fogport/content';
import { PARAMS, counts, type FView } from '@fogport/rules';
import type { SeatId } from '@platform/game-sdk';
import type { Belief } from './belief';
import {
  missionCandidates,
  progressAfterElim,
  progressAfterIntel,
  progressAs,
  type IntelMeta,
} from './mission';

/**
 * 組織成員對游離者的反制估值：一張情報進入座位 r 的情報區，
 * 對每個「可能是游離者」的座位 q 的機密任務進度造成的變化，乘上 q 是游離者的機率。
 * 只用 view 看得到的資訊：公開情報區、公開人物與候選任務；機率來自 beliefs。
 */
export const THREAT = {
  /** 游離者因此達成任務（或輕快真情報達標）時，對組織的損失；與組織自己第 3 張真情報的權重相近 */
  met: 18,
  /** 任務進度呈凸形：越接近完成，每一步越重要 */
  partial: 0.75,
  /** 游離者機率低於此值的座位不計入 */
  minP: 0.04,
  /** 整體縮放：輕快有真情報達標，每個人都有進度，基準較低；經典回合較長，基準較高 */
  scale: { brisk: 0.3, classic: 0.35 } as Record<'brisk' | 'classic', number>,
  /** 沒有隊友（單兵或隊友已出局）時阻止游離者的比重加成 */
  solo: 8,
  /** 隊友很多時每個人的個別責任較輕 */
  big: 0.55,
};

const valueOfProgress = (p: number): number => {
  const c = Math.min(1, Math.max(0, p));
  return c >= 1 ? THREAT.met : THREAT.partial * THREAT.met * c * c;
};

export function expectedMates(v: FView, b: Belief[], me: SeatId): number {
  const f = v.players[me]!.identity?.faction;
  if (!f || f === 'drifter') return 0;
  let mates = 0;
  for (const p of v.players) if (p.seat !== me && p.alive) mates += b[p.seat]![f];
  return mates;
}

const ramp = (x: number, x0: number, y0: number, x1: number, y1: number): number =>
  x <= x0 ? y0 : x >= x1 ? y1 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);

function mateFactor(mates: number): number {
  return mates < 1 ? ramp(mates, 0, THREAT.solo, 0.5, 1) : ramp(mates, 1.5, 1, 2, THREAT.big);
}

export function threatScale(v: FView, b: Belief[], me: SeatId): number {
  const f = v.players[me]!.identity?.faction;
  if (!f || f === 'drifter') return 0;
  return THREAT.scale[v.ruleset] * mateFactor(expectedMates(v, b, me));
}

const ELIMINATION_BASE = 7;

/** 自己因第 3 張偽報出局的損失，與游離者達成任務同一把尺 */
export function eliminationLoss(v: FView, b: Belief[], me: SeatId): number {
  return Math.max(ELIMINATION_BASE, THREAT.met * threatScale(v, b, me));
}

interface ThreatMemo {
  b: Belief[] | null;
  cost: Map<string, number>;
}

const memos = new WeakMap<FView, ThreatMemo>();

function memoOf(v: FView): ThreatMemo {
  let m = memos.get(v);
  if (!m) {
    m = { b: null, cost: new Map() };
    memos.set(v, m);
  }
  return m;
}

function eliminates(r: { area: ReadonlyArray<{ card: string }>; alive: boolean }, classes: readonly string[]): boolean {
  return classes.includes('forgery') && counts(r.area).forgery >= 2;
}

/**
 * 情報 `classes` 進入座位 r 的情報區，對組織成員 me 的游離者威脅損失（正值＝對我不利）。
 * 同一個 view 內依參數快取；回應窗口會重複估同一批組合。
 */
export function drifterThreat(
  v: FView,
  b: Belief[],
  me: SeatId,
  classes: IntelClass[],
  r: SeatId,
  meta: IntelMeta = {},
): number {
  const m = memoOf(v);
  if (m.b !== b) {
    m.b = b;
    m.cost.clear();
  }
  const key = `${me}|${r}|${classes.join('+')}|${meta.mode ?? ''}|${meta.sender ?? -1}|${meta.origin ?? -1}`;
  const hit = m.cost.get(key);
  if (hit !== undefined) return hit;

  const pr = v.players[r]!;
  const rDies = pr.alive && eliminates(pr, classes);
  let cost = 0;
  for (const p of v.players) {
    const q = p.seat;
    if (q === me || !p.alive) continue;
    const pd = b[q]!.drifter;
    if (pd < THREAT.minP) continue;
    const cands = missionCandidates(v, q);
    if (!cands.length) continue;
    let total = 0;
    let sum = 0;
    for (const c of cands) {
      const before = progressAs(v, q, c.character, 'drifter');
      let after = before;
      if (q === r) {
        after = rDies
          ? progressAfterElim(v, q, q, meta.origin ?? meta.sender ?? null, c.character, 'drifter')
          : progressAfterIntel(v, q, c.character, 'drifter', classes, meta);
      } else if (rDies) {
        after = progressAfterElim(v, q, r, meta.origin ?? meta.sender ?? null, c.character, 'drifter');
      }
      total += c.weight;
      sum += c.weight * (valueOfProgress(after) - valueOfProgress(before));
    }
    cost += total ? (pd * sum) / total : 0;
  }

  // 輕快：真情報張數達標也是勝利條件
  const trueWin = PARAMS[v.ruleset].drifterTrueWin;
  if (trueWin !== null && r !== me && pr.alive && classes.some((c) => c === 'tide' || c === 'amber')) {
    const pd = b[r]!.drifter;
    const before = counts(pr.area).trueCards;
    if (before < trueWin && before + 1 >= trueWin) cost += pd * THREAT.met;
  }

  cost *= threatScale(v, b, me);
  m.cost.set(key, cost);
  return cost;
}
