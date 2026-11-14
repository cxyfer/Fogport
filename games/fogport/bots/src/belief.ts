import { BRISK_POOLS, CLASSIC_TABLES, DECKS, cardDef, type Faction, type IntelClass } from '@fogport/content';
import { counts, type FView, type PView } from '@fogport/rules';
import type { SeatId } from '@platform/game-sdk';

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

  return v.players.map((p) => {
    if (p.identity) return { tide: 0, amber: 0, drifter: 0, [p.identity.faction]: 1 } as Belief;
    const k = counts(p.area);
    // 收下己方情報是有利的，所以情報區的組成是陣營的證據；被迫收下的雜訊用較小的係數抵銷
    const w: Belief = {
      tide: prior.tide * Math.exp(0.55 * k.tide - 0.3 * k.amber),
      amber: prior.amber * Math.exp(0.55 * k.amber - 0.3 * k.tide),
      drifter: prior.drifter * Math.exp(0.15 * k.trueCards - 0.1 * Math.abs(k.tide - k.amber)),
    };
    const z = w.tide + w.amber + w.drifter || 1;
    void me;
    return { tide: w.tide / z, amber: w.amber / z, drifter: w.drifter / z };
  });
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
