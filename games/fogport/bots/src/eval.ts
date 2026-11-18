import {
  DECKS,
  cardDef,
  characterDef,
  passiveSkill,
  type Dir,
  type IntelClass,
  type MissionId,
  type Mode,
  type PassiveEffect,
  type RulesetKey,
} from '@fogport/content';
import { PARAMS, counts, type AreaEntry, type FView } from '@fogport/rules';
import type { SeatId } from '@platform/game-sdk';
import { myFaction, teammate, type Belief } from './belief';

export interface IntelMeta {
  mode?: Mode;
  sender?: SeatId;
  origin?: SeatId;
}

export interface AreaStats {
  tide: number;
  amber: number;
  forgery: number;
  compound: number;
  trueCards: number;
  total: number;
  open: number;
  courier: number;
  senders: Set<SeatId>;
  selfSent: number;
}

export interface PlayerSnapshot {
  seat: SeatId;
  alive: boolean;
  area: AreaEntry[];
  character: string | null;
  elimBy: number;
  missionMet: boolean;
  handCount: number;
}

export function missionOf(v: FView, seat: SeatId): MissionId | null {
  const ch = v.players[seat]?.character;
  return ch ? characterDef(ch).mission : null;
}

export function areaStats(area: AreaEntry[], me: SeatId): AreaStats {
  const k = counts(area);
  let open = 0;
  let courier = 0;
  let selfSent = 0;
  const senders = new Set<SeatId>();
  for (const e of area) {
    if (e.mode === 'open') open++;
    else if (e.mode === 'courier') courier++;
    if (e.sender === me) selfSent++;
    senders.add(e.sender);
  }
  return { ...k, open, courier, senders, selfSent };
}

function withAddedIntel(
  st: AreaStats,
  classes: IntelClass[],
  mode: Mode,
  sender: SeatId | undefined,
  me: SeatId,
): AreaStats {
  const senders = sender !== undefined && !st.senders.has(sender) ? new Set([...st.senders, sender]) : st.senders;
  return {
    tide: st.tide + (classes.includes('tide') ? 1 : 0),
    amber: st.amber + (classes.includes('amber') ? 1 : 0),
    forgery: st.forgery + (classes.includes('forgery') ? 1 : 0),
    compound: st.compound + (classes.length > 1 ? 1 : 0),
    trueCards: st.trueCards + (classes.includes('tide') || classes.includes('amber') ? 1 : 0),
    total: st.total + 1,
    open: st.open + (mode === 'open' ? 1 : 0),
    courier: st.courier + (mode === 'courier' ? 1 : 0),
    senders,
    selfSent: st.selfSent + (sender === me ? 1 : 0),
  };
}

function withRemovedCard(area: AreaEntry[], token: string, me: SeatId): AreaStats {
  const idx = area.findIndex((e) => e.card === token);
  if (idx < 0) return areaStats(area, me);
  const next = area.filter((_, i) => i !== idx);
  return areaStats(next, me);
}

/** 檢視快照中各位玩家的游離者任務進度分數（用於局面與局部變化評估） */
export function drifterMissionScore(
  ruleset: RulesetKey,
  n: number,
  meSeat: SeatId,
  players: PlayerSnapshot[],
  meAreaOverride?: AreaStats,
): { met: boolean; score: number } {
  const me = players[meSeat]!;
  if (!me.alive) return { met: false, score: -30 };
  const params = PARAMS[ruleset];
  const st = meAreaOverride ?? areaStats(me.area, meSeat);
  const mission = me.character ? characterDef(me.character).mission : null;

  const trueWin = params.drifterTrueWin !== null && st.trueCards >= params.drifterTrueWin;
  let mMet = false;
  switch (mission) {
    case 'mixed':
      mMet = st.tide >= 1 && st.amber >= 1 && st.forgery >= 2;
      break;
    case 'open3':
      mMet = st.open >= 3;
      break;
    case 'courier3':
      mMet = st.courier >= 3;
      break;
    case 'senders4':
      mMet = st.senders.size >= 4;
      break;
    case 'clean5':
      mMet = st.total >= 5 && st.forgery === 0;
      break;
    case 'hand7':
      mMet = me.missionMet;
      break;
    case 'elimBy':
      mMet = me.elimBy >= 1;
      break;
    case 'compound2':
      mMet = st.compound >= 2;
      break;
    case 'balance':
      mMet = st.tide === st.amber && st.amber === st.forgery && st.tide >= 2;
      break;
    case 'outlast':
      mMet = players.filter((p) => p.alive).length <= Math.floor(n / 2);
      break;
    case 'forgeryPair':
      mMet = players.filter((o) => o.seat !== meSeat && counts(o.area).forgery >= 2).length >= 2;
      break;
    case 'selfSend':
      mMet = st.selfSent >= 2;
      break;
    case 'pairs':
      mMet = st.tide >= 2 && st.amber >= 2;
      break;
  }

  // 經典：先判 3 偽報出局再判勝利；輕快：勝利優先
  if (!params.winFirst && st.forgery >= 3) return { met: false, score: -30 };
  if (mMet || trueWin) return { met: true, score: 25 };
  if (st.forgery >= 3) return { met: false, score: -30 };

  let mScore = 0;
  let forgeryPenalty = 0;
  const standardPenalty = () => (st.forgery === 1 ? 1.2 : st.forgery === 2 ? 4.8 : 0);

  switch (mission) {
    case 'mixed':
      mScore = 4 * Math.min(1, st.tide) + 4 * Math.min(1, st.amber) + 4 * Math.min(2, st.forgery);
      break;
    case 'open3':
      mScore = 5 * Math.min(3, st.open);
      forgeryPenalty = standardPenalty();
      break;
    case 'courier3':
      mScore = 5 * Math.min(3, st.courier);
      forgeryPenalty = standardPenalty();
      break;
    case 'senders4':
      mScore = 4 * Math.min(4, st.senders.size);
      forgeryPenalty = standardPenalty();
      break;
    case 'clean5':
      mScore = st.forgery === 0 ? 3.2 * Math.min(5, st.total) : 2.5 * Math.min(5, st.total - st.forgery) - 6 * st.forgery;
      break;
    case 'hand7':
      // 輕快受手牌上限 6 限制，幾乎無法靠自己達成 hand7，改由 trueCards 為主
      mScore = (ruleset === 'brisk' ? 0.5 : 2.2) * Math.min(7, me.handCount);
      forgeryPenalty = standardPenalty();
      break;
    case 'elimBy': {
      let pressure = 0;
      for (const o of players) {
        if (o.seat === meSeat || !o.alive) continue;
        const f = counts(o.area).forgery;
        pressure += f >= 2 ? 1.8 : f === 1 ? 0.7 : 0;
      }
      mScore = pressure;
      forgeryPenalty = standardPenalty();
      break;
    }
    case 'compound2': {
      mScore = 7 * Math.min(2, st.compound);
      if (ruleset === 'classic' && st.compound < 2) {
        // 經典所有複合牌都含偽報：非複合偽報會佔用唯二的安全偽報格
        const nonCompForg = Math.max(0, st.forgery - st.compound);
        mScore -= nonCompForg >= 2 && st.compound === 0 ? 12 : nonCompForg * 3.5;
      } else {
        forgeryPenalty = standardPenalty();
      }
      break;
    }
    case 'balance': {
      mScore = 3.5 * (Math.min(2, st.tide) + Math.min(2, st.amber) + Math.min(2, st.forgery));
      const over = Math.max(0, st.tide - 2) + Math.max(0, st.amber - 2) + Math.max(0, st.forgery - 2);
      mScore -= over * (ruleset === 'classic' ? 12 : 7);
      break;
    }
    case 'outlast': {
      const needed = Math.max(1, n - Math.floor(n / 2));
      const dead = players.filter((p) => !p.alive).length;
      let pressure = 0;
      for (const o of players) {
        if (o.seat === meSeat || !o.alive) continue;
        const f = counts(o.area).forgery;
        pressure += f >= 2 ? 1.5 : f === 1 ? 0.5 : 0;
      }
      mScore = 12 * Math.min(1, dead / needed) + pressure;
      forgeryPenalty = standardPenalty();
      break;
    }
    case 'forgeryPair': {
      let fp = 0;
      for (const o of players) {
        if (o.seat === meSeat) continue;
        const f = counts(o.area).forgery;
        fp += f >= 2 ? 7 : f === 1 ? 3 : 0;
      }
      mScore = fp;
      forgeryPenalty = standardPenalty();
      break;
    }
    case 'selfSend':
      mScore = 7 * Math.min(2, st.selfSent);
      forgeryPenalty = standardPenalty();
      break;
    case 'pairs':
      mScore = 4 * Math.min(2, st.tide) + 4 * Math.min(2, st.amber);
      forgeryPenalty = standardPenalty();
      break;
  }

  const trueWinScore =
    params.drifterTrueWin !== null
      ? 1.6 * Math.min(6, st.trueCards) + (st.trueCards >= 4 ? 1.5 * (st.trueCards - 3) : 0)
      : 0;
  const base = params.drifterTrueWin !== null ? Math.max(mScore, trueWinScore) + 0.25 * trueWinScore : mScore;
  return { met: false, score: base - forgeryPenalty };
}

function viewSnapshots(v: FView): PlayerSnapshot[] {
  return v.players.map((p) => ({
    seat: p.seat,
    alive: p.alive,
    area: p.area,
    character: p.character,
    elimBy: p.elimBy,
    missionMet: p.missionMet,
    handCount: p.handCount,
  }));
}

/** 評估游離者選角時的優先度（依規則組與人數） */
export function drifterPickScore(v: FView, characterId: string): number {
  const m = characterDef(characterId).mission;
  if (v.ruleset === 'brisk') {
    const scores: Record<MissionId, number> = {
      open3: 9,
      pairs: 8.8,
      selfSend: 8.2,
      clean5: 8,
      mixed: 7.8,
      courier3: 7.6,
      forgeryPair: 7.5,
      elimBy: 6.2,
      compound2: 5.5,
      outlast: v.n <= 4 ? 7.2 : 5,
      balance: 4.8,
      senders4: v.n < 4 ? -100 : v.n === 4 ? 3.5 : 6.8,
      hand7: 2,
    };
    return scores[m];
  }
  const scores: Record<MissionId, number> = {
    hand7: 10,
    compound2: 9.5,
    pairs: 8.5,
    open3: 8.2,
    selfSend: 8,
    mixed: 7.4,
    courier3: characterId === 'h08' ? 5.2 : 7.2,
    clean5: 6.8,
    outlast: v.n <= 5 ? 7.5 : 4.5,
    forgeryPair: 6,
    elimBy: 5.8,
    balance: 4.5,
    senders4: v.n === 4 ? 2.5 : v.n <= 6 ? 5.5 : 7.5,
  };
  return scores[m];
}

function drifterGainOf(v: FView, b: Belief[], me: SeatId, classes: IntelClass[], q: SeatId, meta?: IntelMeta): number {
  const target = v.players[q]!;
  if (!target.alive) return 0;
  const mode = meta?.mode ?? 'sealed';
  const sender = meta?.sender;
  const origin = meta?.origin ?? sender;

  if (q === me) {
    const snaps = viewSnapshots(v);
    const beforeSt = areaStats(target.area, me);
    const afterSt = withAddedIntel(beforeSt, classes, mode, sender, me);
    return drifterMissionScore(v.ruleset, v.n, me, snaps, afterSt).score - drifterMissionScore(v.ruleset, v.n, me, snaps, beforeSt).score;
  }

  const kq = counts(target.area);
  const bq = b[q]!;
  const mission = missionOf(v, me);
  let g = 0;

  // 防止敵對陣營湊滿 3 張同類真情報獲勝
  for (const X of ['tide', 'amber'] as const) {
    if (!classes.includes(X)) continue;
    const after = kq[X] + 1;
    const w = after >= 3 ? 14 : after === 2 ? 2.5 : 0.8;
    g -= bq[X] * w;
  }

  if (classes.includes('forgery')) {
    const afterF = kq.forgery + 1;
    if (afterF >= 3) {
      if (mission === 'elimBy' && origin === me) return 28;
      if (mission === 'outlast') g += 8;
      else if (mission === 'forgeryPair') {
        g += PARAMS[v.ruleset].elimDiscardArea ? -6 : 1.5;
      } else {
        g += 3.5;
      }
      if (kq.tide >= 2 || kq.amber >= 2) g += 4;
      if (mission === 'senders4' && v.players.filter((p) => p.alive).length <= 4) {
        const seen = areaStats(v.players[me]!.area, me).senders;
        if (!seen.has(q)) g -= 3;
      }
    } else {
      if (mission === 'forgeryPair') {
        if (afterF === 2) {
          const alreadyTwo = v.players.some((o) => o.seat !== me && o.seat !== q && counts(o.area).forgery >= 2);
          g += alreadyTwo ? 25 : 7.5;
        } else {
          g += 3;
        }
      } else if (mission === 'elimBy') {
        g += afterF === 2 ? 3.5 : 1.5;
      } else if (mission === 'outlast') {
        g += afterF === 2 ? 2.5 : 1;
      } else {
        g += afterF === 2 ? 1.5 : 0.6;
      }
    }
  }
  return g;
}

/**
 * 情報 `classes` 進入座位 q 的情報區，對我方的期望收益。
 * 正值＝對我有利。勝負與出局的臨界點給很大的權重。
 */
export function gainOf(v: FView, b: Belief[], me: SeatId, classes: IntelClass[], q: SeatId, meta?: IntelMeta): number {
  const p = v.players[q]!;
  if (!p.alive) return 0;
  const mine = myFaction(v, me);
  if (mine === 'drifter') return drifterGainOf(v, b, me, classes, q, meta);

  const k = counts(p.area);
  let g = 0;
  for (const X of ['tide', 'amber'] as const) {
    if (!classes.includes(X)) continue;
    const pX = q === me ? (mine === X ? 1 : 0) : b[q]![X];
    const after = k[X] + 1;
    const w = after >= 3 ? 12 : after === 2 ? 2 : 1;
    const sign = mine === X ? 1 : -1;
    g += sign * pX * w;
  }
  if (classes.includes('forgery')) {
    const after = k.forgery + 1;
    const w = after >= 3 ? 7 : after === 2 ? 1.5 : 0.6;
    const t = teammate(b, v, me, q);
    g += (1 - 2 * t) * w;
  }
  return g;
}

/** 拿掉 q 情報區的牌 token 對我方的期望收益 */
export function removalGainOf(v: FView, b: Belief[], me: SeatId, token: string, q: SeatId): number {
  const p = v.players[q]!;
  if (!p.alive) return 0;
  const mine = myFaction(v, me);
  const cls = cardDef(token).intel.classes;
  if (mine !== 'drifter') {
    const without = {
      ...v,
      players: v.players.map((pp) => (pp.seat === q ? { ...pp, area: p.area.filter((e) => e.card !== token) } : pp)),
    };
    return -gainOf(without, b, me, cls, q);
  }

  if (q === me) {
    const snaps = viewSnapshots(v);
    const beforeSt = areaStats(p.area, me);
    const afterSt = withRemovedCard(p.area, token, me);
    return drifterMissionScore(v.ruleset, v.n, me, snaps, afterSt).score - drifterMissionScore(v.ruleset, v.n, me, snaps, beforeSt).score;
  }

  const kq = counts(p.area);
  const bq = b[q]!;
  const mission = missionOf(v, me);
  let g = 0;
  for (const X of ['tide', 'amber'] as const) {
    if (!cls.includes(X)) continue;
    g += bq[X] * (kq[X] >= 2 ? 5 : 1.2);
  }
  if (cls.includes('forgery')) {
    if (mission === 'forgeryPair') g -= kq.forgery === 2 ? 8 : 3;
    else if (mission === 'elimBy' || mission === 'outlast') g -= 2.5 * kq.forgery;
    else g -= 0.8 * kq.forgery;
  }
  return g;
}

/** 看不到內容的情報：依未知牌組合分布與傳出者陣營傾向求期望 */
export function expectedGainUnknown(
  v: FView,
  b: Belief[],
  me: SeatId,
  sender: SeatId,
  q: SeatId,
  meta?: IntelMeta,
): number {
  const seen = new Set<string>();
  for (const p of v.players) {
    for (const c of p.hand) seen.add(c);
    for (const e of p.area) seen.add(e.card);
  }
  for (const c of v.discard) seen.add(c);
  for (const it of v.stack) if (it.card) seen.add(it.card);

  const buckets = new Map<string, { classes: IntelClass[]; count: number }>();
  for (const c of DECKS[v.ruleset]) {
    if (seen.has(c.token)) continue;
    const key = c.intel.classes.join('+');
    const cur = buckets.get(key);
    if (cur) cur.count++;
    else buckets.set(key, { classes: c.intel.classes, count: 1 });
  }

  if (!buckets.size) {
    return gainOf(v, b, me, ['tide'], q, meta);
  }

  const mine = myFaction(v, me);
  const t = teammate(b, v, me, sender);
  const shift = mine === 'drifter' ? 0 : 2 * t - 1;

  let z = 0;
  let total = 0;
  for (const { classes, count } of buckets.values()) {
    let mult = 1;
    if (shift !== 0) {
      if (classes.includes(mine as 'tide')) mult *= 1 + 0.6 * shift;
      else if (!classes.includes('forgery')) mult *= 1 - 0.3 * shift;
      if (classes.includes('forgery')) mult *= 1 - 0.6 * shift;
    }
    const w = count * Math.max(0.05, mult);
    z += w;
    total += w * gainOf(v, b, me, classes, q, meta);
  }
  return z ? total / z : 0;
}

export function hasPassive(
  p: { alive: boolean; faceUp: boolean; character: string | null },
  effect: PassiveEffect,
): boolean {
  if (!p.alive || !p.faceUp || !p.character) return false;
  return passiveSkill(characterDef(p.character))?.effect === effect;
}

export function nextAlive(v: FView, from: SeatId, dir: Dir): SeatId {
  for (let i = 1; i < v.n; i++) {
    const q = dir === 'cw' ? (from + i) % v.n : (from - i + v.n) % v.n;
    if (v.players[q]!.alive) return q;
  }
  return from;
}

/** 估計座位 q 收到此情報時會主動收下的機率 */
export function acceptProb(
  v: FView,
  b: Belief[],
  q: SeatId,
  mode: Mode,
  knownClasses: IntelClass[] | null,
  sender: SeatId,
): number {
  const senderP = v.players[sender]!;
  if (mode === 'courier' && hasPassive(senderP, 'courierLock')) return 1;
  const kq = counts(v.players[q]!.area);
  const bq = b[q]!;
  if (mode === 'open' && knownClasses) {
    if (knownClasses.includes('forgery')) {
      if (kq.forgery >= 2) return 0.03;
      if (kq.forgery === 1) return 0.08;
      return 0.12;
    }
    const a = (knownClasses.includes('tide') ? bq.tide : 0) * 0.85 + (knownClasses.includes('amber') ? bq.amber : 0) * 0.85 + 0.15;
    return Math.min(0.95, Math.max(0.05, a));
  }
  if (kq.forgery >= 2) return 0.15;
  if (kq.forgery === 1) return 0.35;
  return 0.5;
}

/** 手牌保留價值：行動用途＋當情報傳出的用途 */
export function keepScore(v: FView, me: SeatId, token: string): number {
  const c = cardDef(token);
  const mine = myFaction(v, me);
  const actionValue: Record<string, number> = {
    void: 2.5,
    dispatch: 2,
    intercept: 1.6,
    return: 1.4,
    burn: 1.5,
    switch: 1.2,
    rush: 1.1,
    blockade: 0.9,
    reroute: 0.9,
    periscope: 1,
    countersign: 1,
    frisk: 1.2,
  };
  let s = actionValue[c.action] ?? 1;

  if (mine !== 'drifter') {
    for (const cls of c.intel.classes) {
      if (cls === mine) s += 1.5;
      else if (cls === 'forgery') s += 0.8;
      else s -= 0.3;
    }
    return s;
  }

  const mission = missionOf(v, me);
  const st = areaStats(v.players[me]!.area, me);
  const cls = c.intel.classes;
  switch (mission) {
    case 'hand7':
      if (c.action === 'dispatch') s += 2;
      if (v.ruleset === 'classic') s += 1.5;
      break;
    case 'clean5':
      s += cls.includes('forgery') ? -0.4 : 1.5;
      break;
    case 'compound2':
      if (cls.length > 1) s += 2.5;
      else if (v.ruleset === 'classic' && cls.includes('forgery')) s -= 0.5;
      break;
    case 'mixed':
      if (cls.includes('tide') && st.tide === 0) s += 1.4;
      if (cls.includes('amber') && st.amber === 0) s += 1.4;
      if (cls.includes('forgery') && st.forgery < 2) s += 1.4;
      break;
    case 'balance':
      for (const x of cls) s += st[x] < 2 ? 1.5 : -0.6;
      break;
    case 'pairs':
      if (cls.includes('tide') && st.tide < 2) s += 1.4;
      if (cls.includes('amber') && st.amber < 2) s += 1.4;
      break;
    case 'open3':
      if (c.intel.mode === 'open') s += 1.8;
      break;
    case 'courier3':
      if (c.intel.mode === 'courier') s += 1.5;
      break;
    case 'selfSend':
      if (c.action === 'return') s += 2;
      if (c.action === 'blockade' || c.action === 'rush') s += 1;
      if (c.intel.mode === 'courier' || (c.intel.mode === 'open' && cls.includes('forgery') && st.forgery < 2)) s += 1.6;
      break;
    case 'elimBy':
    case 'forgeryPair':
    case 'outlast':
      if (cls.includes('forgery')) s += 1.6;
      if (c.action === 'switch' || c.action === 'rush') s += 1.8;
      break;
    default:
      for (const x of cls) s += x === 'forgery' ? 0.8 : 0.6;
      break;
  }
  return s;
}
