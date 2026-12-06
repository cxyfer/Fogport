import { BRISK_POOLS, CLASSIC_TABLES, DECKS, cardDef, type Faction, type IntelClass } from '@fogport/content';
import { counts, type FView, type PView } from '@fogport/rules';
import type { SeatId } from '@platform/game-sdk';
import { missionCandidates, progressAs } from './mission';

export type Belief = Record<Faction, number>;

/** 游離者證據上限：公開情報區朝候選任務收斂時，似然比最多放大到 e^0.9 ≈ 2.5 倍（保守，避免誤判隊友） */
const MISSION_FIT_LR = 0.9;
/** 每個候選任務都已成立卻還在進行：保留一點機率以防資訊延遲 */
const MIN_UNMET = 0.02;

const beliefCache = new WeakMap<FView, Map<SeatId, Belief[]>>();

/** 由 view 推估每個座位的陣營機率（只用公開資訊與自己知道的事） */
export function beliefs(v: FView, me: SeatId): Belief[] {
  let perView = beliefCache.get(v);
  if (!perView) {
    perView = new Map();
    beliefCache.set(v, perView);
  }
  const hit = perView.get(me);
  if (hit) return hit;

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

  const out = v.players.map((p): Belief => {
    if (p.identity) return { tide: 0, amber: 0, drifter: 0, [p.identity.faction]: 1 } as Belief;
    const k = counts(p.area);
    // 收下己方情報是有利的，所以情報區的組成是陣營的證據；被迫收下的雜訊用較小的係數抵銷
    const w: Belief = {
      tide: prior.tide * Math.exp(0.55 * k.tide - 0.3 * k.amber),
      amber: prior.amber * Math.exp(0.55 * k.amber - 0.3 * k.tide),
      drifter: prior.drifter * Math.exp(0.15 * k.trueCards - 0.1 * Math.abs(k.tide - k.amber)) * missionFit(v, p.seat),
    };
    const z = w.tide + w.amber + w.drifter || 1;
    return { tide: w.tide / z, amber: w.amber / z, drifter: w.drifter / z };
  });
  perView.set(me, out);
  return out;
}

/** 公開情報離候選任務越近，游離者的似然越高；已達成的候選任務排除 */
function missionFit(v: FView, q: SeatId): number {
  if (!v.players[q]!.alive) return 1;
  const cands = missionCandidates(v, q);
  if (!cands.length) return 1;
  let total = 0;
  let acc = 0;
  let unmet = 0;
  for (const c of cands) {
    const p = progressAs(v, q, c.character, 'drifter');
    acc += c.weight * p;
    total += c.weight;
    if (p < 1) unmet += c.weight;
  }
  const share = total ? unmet / total : 1;
  return Math.max(MIN_UNMET, share) * Math.exp(MISSION_FIT_LR * (total ? acc / total : 0));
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

/** 未知牌的類別分布：用整副牌扣掉看得到的牌（複合牌在每個類別各算一次） */
export function unknownClassDist(v: FView): Record<IntelClass, number> {
  const seen = new Set<string>();
  for (const p of v.players) {
    for (const c of p.hand) seen.add(c);
    for (const e of p.area) seen.add(e.card);
  }
  for (const c of v.discard) seen.add(c);
  for (const it of v.stack) if (it.card) seen.add(it.card);
  if (v.xmit?.card) seen.add(v.xmit.card);
  for (const c of v.exile) if (c) seen.add(c);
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
