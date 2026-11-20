import { BRISK_POOLS, CLASSIC_TABLES, DECKS, cardDef, type Faction, type IntelClass } from '@fogport/content';
import { counts, type FView, type PView } from '@fogport/rules';
import type { SeatId } from '@platform/game-sdk';
import { drifterMissionScore, missionCandidates, snapshotsWithChar, unmetShare, viewSnapshots, type PlayerSnapshot } from './mission';

export type Belief = Record<Faction, number>;

/** 由 view 推估每個座位的陣營機率（只用公開資訊與自己知道的事） */
export function beliefs(v: FView, me: SeatId): Belief[] {
  const pool: Faction[] = (v.ruleset === 'brisk' ? BRISK_POOLS[v.n] : CLASSIC_TABLES[v.n])!.slice();
  // 先扣掉已知身分，剩下的是未知座位的先驗
  for (const p of v.players) {
    if (!p.identity) continue;
    const i = pool.indexOf(p.identity.faction);
    if (i >= 0) pool.splice(i, 1);
  }
  const total = pool.length || 1;
  const prior: Belief = { tide: 0, amber: 0, drifter: 0 };
  for (const f of pool) prior[f] += 1 / total;
  const snaps = viewSnapshots(v);

  return v.players.map((p) => {
    if (p.identity) return { tide: 0, amber: 0, drifter: 0, [p.identity.faction]: 1 } as Belief;
    const k = counts(p.area);
    // 收下己方情報是有利的，所以情報區的組成是陣營的證據；被迫收下的雜訊用較小的係數抵銷
    const w: Belief = {
      tide: prior.tide * Math.exp(0.55 * k.tide - 0.3 * k.amber),
      amber: prior.amber * Math.exp(0.55 * k.amber - 0.3 * k.tide),
      drifter: prior.drifter * Math.exp(0.15 * k.trueCards - 0.1 * Math.abs(k.tide - k.amber)) * missionFit(v, snaps, p.seat),
    };
    const z = w.tide + w.amber + w.drifter || 1;
    void me;
    return { tide: w.tide / z, amber: w.amber / z, drifter: w.drifter / z };
  });
}

/** 游離者證據上限：公開的情報區朝候選任務收斂時，游離者的似然比最多放大到 e^0.9 ≈ 2.5 倍（保守，避免誤判隊友） */
const MISSION_FIT_LR = 0.9;
/** 每個候選任務都已成立卻還在進行：存活的游離者不可能如此，但保留一點機率以防資訊延遲 */
const MIN_UNMET = 0.02;

/**
 * 座位 q 是游離者的似然倍率。人物公開時用它的任務，蓋著時用候選任務的加權平均；只看公開資訊。
 * - 已成立的候選任務不可能（存活的游離者任務一成立就獲勝）：整個倍率乘上「尚未成立的權重比例」，
 *   所以「任務已成立、對局還在進行」的座位會被判成組織成員，而不是強烈的游離者證據；
 * - 其餘候選依公開的情報區離任務有多近（0–1）給出至多 e^0.9 的加成。
 */
function missionFit(v: FView, snaps: PlayerSnapshot[], q: SeatId): number {
  if (!v.players[q]!.alive) return 1;
  let total = 0;
  let acc = 0;
  for (const c of missionCandidates(v, q)) {
    const r = drifterMissionScore(v.ruleset, v.n, q, snapshotsWithChar(snaps, q, c.character));
    acc += c.weight * Math.min(1, Math.max(0, r.score) / 25);
    total += c.weight;
  }
  return Math.max(MIN_UNMET, unmetShare(v, q)) * Math.exp(MISSION_FIT_LR * (total ? acc / total : 0));
}

export function myFaction(v: FView, me: SeatId): Faction {
  return v.players[me]!.identity!.faction;
}

/** q 和我同隊的機率；游離者沒有隊友 */
export function teammate(b: Belief[], v: FView, me: SeatId, q: SeatId): number {
  if (q === me) return 1;
  const f = myFaction(v, me);
  if (f === 'drifter') return 0;
  return b[q]![f];
}

/** 未知牌的類別分布：用整副牌扣掉看得到的牌 */
export function unknownClassDist(v: FView): Record<IntelClass, number> {
  const seen = new Set<string>();
  for (const p of v.players) {
    for (const c of p.hand) seen.add(c);
    for (const e of p.area) seen.add(e.card);
  }
  for (const c of v.discard) seen.add(c);
  const d: Record<IntelClass, number> = { tide: 0, amber: 0, forgery: 0 };
  let n = 0;
  for (const c of DECKS[v.ruleset]) {
    if (seen.has(c.token)) continue;
    n++;
    for (const cls of c.intel.classes) d[cls]++;
  }
  if (!n) return { tide: 1 / 3, amber: 1 / 3, forgery: 1 / 3 };
  return { tide: d.tide / n, amber: d.amber / n, forgery: d.forgery / n };
}

export const classesOf = (token: string): IntelClass[] => cardDef(token).intel.classes;

export function playerOf(v: FView, seat: SeatId): PView {
  return v.players[seat]!;
}
