import { DECKS, type IntelClass, type MissionId } from '@fogport/content';
import { PARAMS, counts, type AreaEntry, type FView } from '@fogport/rules';
import type { SeatId } from '@platform/game-sdk';
import { unknownClassDist, type Belief } from './belief';
import {
  areaStats,
  drifterMissionScore,
  missionCandidates,
  snapshotsWithChar,
  viewSnapshots,
  withAddedIntel,
  type IntelMeta,
  type MissionCand,
  type PlayerSnapshot,
} from './mission';

/**
 * 組織成員對游離者的反制估值（D-BOT-07）：
 * 一張情報進入座位 r 的情報區，對「可能是游離者」的每個座位 q 的機密任務進度造成的變化，
 * 乘上 q 是游離者的機率。只用 view 看得到的資訊：公開的情報區、公開人物（沒公開時依
 * 人物不重複與經典蓋牌規則推估候選任務）、機率來自 beliefs。
 */
export const THREAT = {
  /** 游離者因此達成任務（或輕快 true6）時，對組織的損失；與組織自己第 3 張真情報的權重相近 */
  met: 18,
  /** 任務進度的損失呈凸形：分數達 full 時為 met 的 partial 倍，越接近完成每一步越重要 */
  partial: 0.75,
  full: 15,
  /** 游離者機率低於此值的座位不計入（省計算量，也避免對隊友過度反應） */
  minP: 0.04,
  /**
   * 整體縮放（模擬調校，D-BOT-07）：輕快的 true6 讓每個座位都帶著進度，基準較低；
   * 經典每回合有兩次出牌機會，游離者較強，基準較高。
   */
  scale: { brisk: 0.3, classic: 0.35 } as Record<'brisk' | 'classic', number>,
  /** 沒有隊友（1／1／2 的單兵，或隊友已出局）只能靠自己湊 3 張，阻止游離者的比重加成（隨期望隊友數連續遞減） */
  solo: 8,
  /** 隊友很多（3 人隊）時每個人的個別責任較輕，比重打折 */
  big: 0.55,
};

/** 只有「全場」類任務會因為別人的情報區變化而改變進度 */
const GLOBAL_MISSIONS = new Set<MissionId>(['elimBy', 'outlast', 'forgeryPair']);

interface ViewMemo {
  snaps: PlayerSnapshot[];
  withChar: Map<string, PlayerSnapshot[]>;
  before: Map<string, number>;
  b: Belief[] | null;
  cost: Map<string, number>;
}

const memos = new WeakMap<FView, ViewMemo>();

function memoOf(v: FView): ViewMemo {
  let m = memos.get(v);
  if (!m) {
    m = { snaps: viewSnapshots(v), withChar: new Map(), before: new Map(), b: null, cost: new Map() };
    memos.set(v, m);
  }
  return m;
}

function snapsFor(v: FView, m: ViewMemo, q: SeatId, c: MissionCand): PlayerSnapshot[] {
  const key = `${q}:${c.character}`;
  let s = m.withChar.get(key);
  if (!s) {
    s = snapshotsWithChar(m.snaps, q, c.character);
    m.withChar.set(key, s);
  }
  return s;
}

const valueOf = (r: { met: boolean; score: number }): number => {
  if (r.met) return THREAT.met;
  const c = Math.min(1, Math.max(0, r.score) / THREAT.full);
  return THREAT.partial * THREAT.met * c * c;
};

function beforeValue(v: FView, m: ViewMemo, q: SeatId, c: MissionCand): number {
  const key = `${q}:${c.mission}`;
  let x = m.before.get(key);
  if (x === undefined) {
    x = valueOf(drifterMissionScore(v.ruleset, v.n, q, snapsFor(v, m, q, c)));
    m.before.set(key, x);
  }
  return x;
}

const tokenCache = new Map<string, string>();

/** 找一張類別相同的牌當作假想的情報區項目（情報區統計只看類別） */
function tokenFor(v: FView, classes: IntelClass[]): string {
  const key = `${v.ruleset}|${classes.join('+')}`;
  let t = tokenCache.get(key);
  if (!t) {
    const found = DECKS[v.ruleset].find((c) => c.intel.classes.join('+') === classes.join('+'));
    t = (found ?? DECKS[v.ruleset][0]!).token;
    tokenCache.set(key, t);
  }
  return t;
}

/** 假想「classes 進入 r 的情報區」後的快照；偽報讓 r 出局時，連帶算出局者與責任歸屬 */
function hypothetical(v: FView, snaps: PlayerSnapshot[], r: SeatId, classes: IntelClass[], meta: IntelMeta): PlayerSnapshot[] {
  const pr = snaps[r]!;
  const entry: AreaEntry = {
    card: tokenFor(v, classes),
    mode: meta.mode ?? 'sealed',
    origin: meta.origin ?? meta.sender ?? r,
    sender: meta.sender ?? r,
  };
  const area = [...pr.area, entry];
  const dies = pr.alive && classes.includes('forgery') && counts(area).forgery >= 3;
  const origin = meta.origin ?? meta.sender;
  return snaps.map((p) => {
    if (p.seat === r) return { ...p, area: dies && PARAMS[v.ruleset].elimDiscardArea ? [] : area, alive: dies ? false : p.alive };
    if (dies && origin !== undefined && p.seat === origin) return { ...p, elimBy: p.elimBy + 1 };
    return p;
  });
}

/** q 若是游離者且任務為 c，這張情報進入 r 的情報區讓牠的處境變好多少（以損失值計） */
function candDelta(v: FView, m: ViewMemo, q: SeatId, c: MissionCand, r: SeatId, classes: IntelClass[], meta: IntelMeta): number {
  if (q === r) {
    const st0 = areaStats(v.players[q]!.area, q);
    const st1 = withAddedIntel(st0, classes, meta.mode ?? 'sealed', meta.sender, q);
    return valueOf(drifterMissionScore(v.ruleset, v.n, q, snapsFor(v, m, q, c), st1)) - beforeValue(v, m, q, c);
  }
  if (!classes.includes('forgery') || !GLOBAL_MISSIONS.has(c.mission)) return 0;
  const after = hypothetical(v, snapsFor(v, m, q, c), r, classes, meta);
  return valueOf(drifterMissionScore(v.ruleset, v.n, q, after)) - beforeValue(v, m, q, c);
}

/**
 * 情報 `classes` 進入座位 r 的情報區，對組織成員 me 的游離者威脅損失（正值＝對我不利）。
 * 結果依 (view, beliefs) 快取：同一個決策內傳遞、回應窗口會重複估同一批組合。
 */
export function drifterThreat(v: FView, b: Belief[], me: SeatId, classes: IntelClass[], r: SeatId, meta: IntelMeta = {}): number {
  const m = memoOf(v);
  if (m.b !== b) {
    m.b = b;
    m.cost.clear();
  }
  const key = `${me}|${r}|${classes.join('+')}|${meta.mode ?? ''}|${meta.sender ?? -1}|${meta.origin ?? -1}`;
  const hit = m.cost.get(key);
  if (hit !== undefined) return hit;

  let cost = 0;
  for (const p of v.players) {
    const q = p.seat;
    if (q === me || !p.alive) continue;
    const pd = b[q]!.drifter;
    if (pd < THREAT.minP) continue;
    const cands = missionCandidates(v, q);
    let total = 0;
    let sum = 0;
    for (const c of cands) {
      total += c.weight;
      sum += c.weight * candDelta(v, m, q, c, r, classes, meta);
    }
    if (total) cost += (pd * sum) / total;
  }
  cost *= threatScale(v, b, me);
  m.cost.set(key, cost);
  return cost;
}

/** 預期的存活隊友數（機率加總）；游離者沒有隊友 */
export function expectedMates(v: FView, b: Belief[], me: SeatId): number {
  const f = v.players[me]!.identity?.faction;
  if (!f || f === 'drifter') return 0;
  let mates = 0;
  for (const p of v.players) if (p.seat !== me && p.alive) mates += b[p.seat]![f];
  return mates;
}

/** 在 (x0, y0)–(x1, y1) 之間線性內插，兩端以外取端點值 */
const ramp = (x: number, x0: number, y0: number, x1: number, y1: number): number =>
  x <= x0 ? y0 : x >= x1 ? y1 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);

/**
 * 隊友數對威脅比重的倍率，連續變化（避免在某個機率門檻突然跳變）：
 * 沒有隊友（期望隊友 ≤ 0）×solo，到期望隊友 0.5 降為 ×1；隊友很多（≥ 1.5 到 2.0）再線性降到 ×big。
 */
function mateFactor(mates: number): number {
  return mates < 1 ? ramp(mates, 0, THREAT.solo, 0.5, 1) : ramp(mates, 1.5, 1, 2, THREAT.big);
}

/**
 * 沒有隊友的組織成員（輕快 3 人、經典 4 人的 1／1／2，或隊友已出局）只能靠自己湊 3 張真情報，
 * 阻止游離者的比重要更高；有隊友時用一般比重。
 */
export function threatScale(v: FView, b: Belief[], me: SeatId): number {
  const f = v.players[me]!.identity?.faction;
  if (!f || f === 'drifter') return 0;
  return THREAT.scale[v.ruleset] * mateFactor(expectedMates(v, b, me));
}

/** 自己因第 3 張偽報出局的基本損失：還有隊友可以繼續（組織獲勝時已出局的隊友也算勝） */
const ELIMINATION_BASE = 7;

/**
 * 自己出局的損失，與游離者達成任務（met × threatScale）同一把尺：
 * 沒有隊友時出局＝我方必敗，損失等同游離者必定獲勝；有隊友時只是少一個人，維持基本損失。
 */
export function eliminationLoss(v: FView, b: Belief[], me: SeatId): number {
  return Math.max(ELIMINATION_BASE, THREAT.met * threatScale(v, b, me));
}

/**
 * 估計游離者座位 q 收到此情報時會收下的機率（游離者依自己任務進度的差值決定，
 * 與 normal 的收下規則一致）；知道內容用內容，不知道內容用牌庫未見牌的類別分布。
 */
export function drifterAcceptProb(v: FView, q: SeatId, mode: IntelMeta['mode'], known: IntelClass[] | null, sender: SeatId): number {
  const m = memoOf(v);
  const cands = missionCandidates(v, q);
  const st0 = areaStats(v.players[q]!.area, q);
  const dist = known ? null : unknownClassDist(v);
  let total = 0;
  let acc = 0;
  for (const c of cands) {
    const snaps = snapsFor(v, m, q, c);
    const base = drifterMissionScore(v.ruleset, v.n, q, snaps, st0).score;
    const delta = (cls: IntelClass[]) =>
      drifterMissionScore(v.ruleset, v.n, q, snaps, withAddedIntel(st0, cls, mode ?? 'sealed', sender, q)).score - base;
    let a: number;
    if (known) {
      a = delta(known) > -0.2 ? 0.9 : 0.1;
    } else {
      const e = dist!.tide * delta(['tide']) + dist!.amber * delta(['amber']) + dist!.forgery * delta(['forgery']);
      a = e > 0 ? 0.85 : 0.2;
    }
    total += c.weight;
    acc += c.weight * a;
  }
  return total ? acc / total : 0.5;
}

/**
 * 讓座位 q 少一張手牌（偷、搜身）對組織成員 me 的價值：q 可能是 hand7 游離者時，
 * 手牌越接近 7 張越高（輕快手牌上限 6，hand7 不可能，不計）。
 */
export function handDrainGain(v: FView, b: Belief[], me: SeatId, q: SeatId): number {
  const p = v.players[q]!;
  if (!p.alive || p.handCount === 0 || v.ruleset === 'brisk') return 0;
  const pd = b[q]!.drifter;
  if (pd < THREAT.minP) return 0;
  const cands = missionCandidates(v, q);
  const hand7 = cands.find((c) => c.mission === 'hand7');
  if (!hand7) return 0;
  const total = cands.reduce((t, c) => t + c.weight, 0);
  const m = memoOf(v);
  const snaps = snapsFor(v, m, q, hand7);
  const at = (h: number) => valueOf(drifterMissionScore(v.ruleset, v.n, q, snaps.map((x) => (x.seat === q ? { ...x, handCount: h } : x))));
  return ((pd * hand7.weight) / total) * (at(p.handCount) - at(p.handCount - 1)) * threatScale(v, b, me);
}
