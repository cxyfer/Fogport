import {
  DECKS,
  activeSkill,
  cardDef,
  characterDef,
  passiveSkill,
  type ActiveEffect,
  type Dir,
  type IntelClass,
  type MissionId,
  type Mode,
  type PassiveEffect,
} from '@fogport/content';
import { PARAMS, counts, type FView } from '@fogport/rules';
import type { SeatId } from '@platform/game-sdk';
import { myFaction, teammate, type Belief } from './belief';
import { THREAT, drifterAcceptProb, drifterThreat, eliminationLoss } from './threat';
import {
  areaStats,
  drifterMissionScore,
  missionOf,
  viewSnapshots,
  withAddedIntel,
  withRemovedCard,
  type IntelMeta,
} from './mission';

export { areaStats, drifterMissionScore, missionOf, type AreaStats, type IntelMeta, type PlayerSnapshot } from './mission';

/**
 * 評估游離者選角時的優先度（依規則組與人數）。
 * 分數＝依全中級模擬（兩套規則組各 2,400 局，已含組織反制 D-BOT-07 與單兵出局修正）量到的各任務勝率，
 * 以「20 × 勝率」換算，樣本少時以 20 局的權重向前一版分數收縮（D-BOT-09）；
 * 勝率明顯隨人數改變的任務（selfSend、hand7、elimBy、outlast、courier3 等）依人數分段。
 * 這是模擬擬合的結果，與組織策略互相牽動：組織策略再改動後應重新擬合。
 */
export function drifterPickScore(v: FView, characterId: string): number {
  const m = characterDef(characterId).mission;
  const n = v.n;
  if (v.ruleset === 'brisk') {
    const scores: Record<MissionId, number> = {
      mixed: 8.7,
      courier3: 5.9,
      forgeryPair: 4.9,
      selfSend: n === 3 ? 9.9 : n <= 5 ? 5.8 : 3.6,
      outlast: n <= 4 ? 4.6 : 2.6,
      pairs: 4.7,
      open3: n >= 6 ? 3.6 : 5,
      senders4: n < 4 ? -100 : n === 4 ? 3.2 : n === 5 ? 7.5 : 3.5,
      elimBy: 4.5,
      clean5: 2.5,
      compound2: 2.6,
      balance: 1.7,
      // 輕快手牌上限 6，hand7 只能靠真情報張數取勝
      hand7: 1.5,
    };
    return scores[m];
  }
  const scores: Record<MissionId, number> = {
    mixed: 7.6,
    forgeryPair: 7.8,
    courier3: (n >= 7 ? 9.4 : 5.1) + (characterId === 'h08' ? 1.4 : 0),
    compound2: n >= 8 ? 5.4 : 6.8,
    selfSend: n <= 4 ? 7 : n <= 7 ? 3.7 : 3.5,
    hand7: n <= 4 ? 8.6 : n <= 7 ? 2.2 : 1.3,
    elimBy: n <= 4 ? 9.3 : n <= 7 ? 4.7 : 2.2,
    outlast: n <= 4 ? 5.3 : 0.9,
    senders4: n === 4 ? 1 : 2.2,
    open3: n <= 5 ? 2.8 : 2,
    pairs: 0.9,
    clean5: 1.3,
    balance: 1.1,
  };
  return scores[m];
}

/** 組織成員的主動技能價值：以全中級模擬（各 2,400 局）量到的各人物座位勝率（相對公平基準）歸納，抽牌類與手牌經濟類最穩定（D-BOT-09） */
const ORG_ACTIVE: Partial<Record<ActiveEffect, number>> = {
  giveDraw: 2,
  draw: 1.6,
  recall: 1.5,
  idPeek: 1.4,
  burnPay: 1.2,
  steal: 1.2,
  cleanse: 1,
  rush: 0.8,
  adjIntercept: 0.6,
  skipSelf: 0.5,
  reverse: 0.4,
  returnRecv: 0.4,
  discardVoid: 0.3,
};

const ORG_PASSIVE: Partial<Record<PassiveEffect, number>> = {
  lowHand: 0.6,
  mourn: 0.6,
  rejectDraw: 0.5,
  compoundDraw: 0.4,
  voidedDraw: 0.3,
  legacy: 0.3,
  openDraw: 0.2,
  freeDir: 0.2,
};

/** 組織成員選角：只看自己的候選人物（技能內容是公開規則，沒有任何隱藏資訊） */
export function orgPickScore(characterId: string): number {
  const ch = characterDef(characterId);
  const act = activeSkill(ch);
  const pas = passiveSkill(ch);
  return (act ? (ORG_ACTIVE[act.effect] ?? 0) : 0) + (pas ? (ORG_PASSIVE[pas.effect] ?? 0) : 0);
}

/** 輕快：組織成員的人物蓋或開。被動技能要翻開才生效；蓋著只能用 covert 主動技能 */
export function orgWantsFaceUp(characterId: string): boolean {
  const ch = characterDef(characterId);
  const act = activeSkill(ch);
  const pas = passiveSkill(ch);
  if (act?.brisk === 'overt') return true;
  return (pas ? (ORG_PASSIVE[pas.effect] ?? 0) : 0) >= 0.4;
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
    if (q === me && after >= 3) {
      // 自己出局：損失與游離者達成任務同一尺度，單兵出局＝我方必敗（D-BOT-07）
      g -= eliminationLoss(v, b, me);
    } else {
      const w = after >= 3 ? 7 : after === 2 ? 1.5 : 0.6;
      const t = teammate(b, v, me, q);
      g += (1 - 2 * t) * w;
    }
  }
  // 可能的游離者因此推進機密任務的損失（D-BOT-07）
  g -= drifterThreat(v, b, me, classes, q, meta);
  return g;
}

/** 拿掉 q 情報區的牌 token 對我方的期望收益 */
export function removalGainOf(v: FView, b: Belief[], me: SeatId, token: string, q: SeatId): number {
  const p = v.players[q]!;
  if (!p.alive) return 0;
  const mine = myFaction(v, me);
  const cls = cardDef(token).intel.classes;
  if (mine !== 'drifter') {
    const entry = p.area.find((e) => e.card === token);
    const without = {
      ...v,
      players: v.players.map((pp) => (pp.seat === q ? { ...pp, area: p.area.filter((e) => e.card !== token) } : pp)),
    };
    // 帶上這張牌進來時的傳遞方式與傳出者：游離者任務（open3、courier3、selfSend、senders4）看的是這些
    const meta = entry ? { mode: entry.mode, sender: entry.sender, origin: entry.origin } : undefined;
    return -gainOf(without, b, me, cls, q, meta);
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

/** 估計座位 q 收到此情報時會主動收下的機率：非游離者依經驗規則，游離者依其任務進度，依 q 是游離者的機率混合 */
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
  const base = baseAcceptProb(v, b, q, mode, knownClasses);
  const pd = b[q]!.drifter;
  if (pd < THREAT.minP) return base;
  return (1 - pd) * base + pd * drifterAcceptProb(v, q, mode, knownClasses, sender);
}

function baseAcceptProb(v: FView, b: Belief[], q: SeatId, mode: Mode, knownClasses: IntelClass[] | null): number {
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
