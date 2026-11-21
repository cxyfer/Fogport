import {
  CHARACTERS,
  DECKS,
  cardDef,
  characterDef,
  skillDef,
  skillsOf as skillsOfCharacter,
  type CharacterDef,
  type Faction,
  type IntelClass,
  type MissionSpec,
  type Mode,
  type SkillDef,
  type SkillEffect,
} from '@fogport/content';
import { PARAMS, counts, isGender, type FView, type StackItem } from '@fogport/rules';
import type { SeatId } from '@platform/game-sdk';
import { myFaction, teammate, unknownClassDist, type Belief } from './belief';
import { skillImpl } from './core';
import {
  missionCandidates,
  patchView,
  progressAfterIntel,
  progressAs,
  tokenFor,
  type IntelMeta,
} from './mission';
import { drifterThreat, eliminationLoss } from './threat';

export { areaStats, type AreaStats, type IntelMeta } from './mission';

/** 游離者選角的任務難度（依規則組與人數；只用內容資料與公開狀態） */
export function drifterPickScore(v: FView, characterId: string): number {
  const ch = characterDef(characterId);
  const def = ch.missions[v.ruleset];
  if (!def) return 1;
  const ease = missionEase(v, def.spec);
  const style = ch.briskForm === 'state' ? 0.2 : 0;
  return ease + style;
}

function missionEase(v: FView, spec: MissionSpec): number {
  switch (spec.type) {
    case 'intelCount': {
      const base =
        spec.filter === 'any'
          ? 6 - spec.min * 0.55
          : spec.filter === 'real'
            ? 7 - spec.min * 0.6
            : 7.5 - spec.min * 0.7;
      return Math.max(0.8, base - (spec.max !== undefined ? 1.2 : 0));
    }
    case 'handCount':
      return spec.min >= 8 ? 2 : spec.min >= 5 ? 3.4 : 4.2;
    case 'handSet':
      return 5.2;
    case 'handCountOnOut':
      return 3.6;
    case 'campsEliminated':
      return 6.2;
    case 'campWiped':
      return 4.2;
    case 'eliminations': {
      const victim =
        spec.victim === 'withoutRealIntel'
          ? 0.6
          : spec.victim === 'withRealIntel3'
            ? -1
            : spec.victim === 'nonDrifter'
              ? 0.2
              : 0;
      const rank = spec.rank === 'secondOrLater' ? -0.8 : 0;
      return Math.max(1.2, 5.2 - spec.min * 0.9 + victim + rank + (spec.byYou ? 0 : 0.4));
    }
    case 'selfOutOrder':
      return spec.rank === 'first' ? 1.8 : 4.4;
    case 'genderWins': {
      const present = v.players.some((p) => p.alive && isGender(v, p.seat, spec.gender));
      return present ? 3.2 : 1.4;
    }
    case 'winDenied':
      return 3.2;
    case 'noEliminations':
      return 3;
    case 'borrowed':
      return 3.2;
    case 'all':
      return Math.min(...spec.of.map((s) => missionEase(v, s))) + 0.8;
    case 'any':
      return Math.max(...spec.of.map((s) => missionEase(v, s)));
  }
}

const TAG_VALUE: Record<'harm' | 'help' | 'info' | 'draw' | 'xmit' | 'defense', number> = {
  draw: 1.25,
  info: 0.7,
  harm: 0.8,
  defense: 0.72,
  help: 0.5,
  xmit: 0.62,
};

function metaScore(effect: SkillEffect): number {
  const meta = skillImpl(effect)?.meta;
  if (!meta) return 0.35;
  let s = 0;
  for (const t of meta.tags) s += TAG_VALUE[t];
  return s;
}

function skillScore(def: SkillDef): number {
  const kind = def.kind === 'active' ? 1 : def.kind === 'trigger' ? 0.82 : 0.9;
  const limited = def.ruleset === 'classic' && def.limited ? 0.18 : 0;
  return (metaScore(def.effect) + (def.kind === 'active' ? 0.25 : 0)) * kind + limited;
}

/** 組織成員選角：只看自己的候選人物（技能內容是公開規則，沒有隱藏資訊） */
export function orgPickScore(characterId: string, ruleset: 'brisk' | 'classic'): number {
  const ch = characterDef(characterId);
  return skillsOfCharacter(ch, ruleset).reduce((s, d) => s + skillScore(d), 0);
}

/** 輕快／經典：這個人物希望蓋著還是翻開 */
export function orgWantsFaceUp(characterId: string, ruleset: 'brisk' | 'classic'): boolean {
  const ch = characterDef(characterId);
  let open = 0;
  let covered = 0;
  for (const d of skillsOfCharacter(ch, ruleset)) {
    const s = skillScore(d);
    if (d.requires === 'open') open += s;
    else covered += s;
  }
  return open >= covered;
}

/** 游離者的收下機率：依自己候選任務的進度變化 */
export function drifterAcceptProb(
  v: FView,
  q: SeatId,
  mode: Mode,
  known: IntelClass[] | null,
  _sender: SeatId,
): number {
  const cands = missionCandidates(v, q);
  if (!cands.length) return 0.5;
  const dist = known ? null : unknownClassDist(v);
  let total = 0;
  let acc = 0;
  for (const c of cands) {
    const base = progressAs(v, q, c.character, 'drifter');
    const delta = (cls: IntelClass[]) => progressAfterIntel(v, q, c.character, 'drifter', cls, { mode }) - base;
    let a: number;
    if (known) {
      a = delta(known) > -0.02 ? 0.88 : 0.12;
    } else {
      const e = dist!.tide * delta(['tide']) + dist!.amber * delta(['amber']) + dist!.forgery * delta(['forgery']);
      a = e > 0 ? 0.82 : 0.2;
    }
    total += c.weight;
    acc += c.weight * a;
  }
  return total ? acc / total : 0.5;
}

export function trueCardCount(area: ReadonlyArray<{ card: string }>): number {
  return counts(area).trueCards;
}

function rivalDrifterCost(v: FView, b: Belief[], me: SeatId, classes: IntelClass[], q: SeatId, meta: IntelMeta): number {
  let cost = 0;
  for (const p of v.players) {
    const r = p.seat;
    if (r === me || !p.alive) continue;
    const pd = b[r]!.drifter;
    if (pd < 0.05) continue;
    for (const c of missionCandidates(v, r)) {
      const before = progressAs(v, r, c.character, 'drifter');
      const after = r === q ? progressAfterIntel(v, r, c.character, 'drifter', classes, meta) : before;
      if (after > before) cost += (pd * c.weight * (after - before)) / 2;
    }
  }
  return cost * 6;
}

function drifterGainOf(v: FView, b: Belief[], me: SeatId, classes: IntelClass[], q: SeatId, meta: IntelMeta): number {
  const p = v.players[q]!;
  if (!p.alive) return 0;
  const k = counts(p.area);
  const trueCls = classes.filter((c) => c !== 'forgery');
  const forgery = classes.includes('forgery');
  if (q === me) {
    const before = progressAs(v, me, p.character, 'drifter');
    const after = progressAfterIntel(v, me, p.character, 'drifter', classes, meta);
    let g = (after - before) * 9;
    const params = PARAMS[v.ruleset];
    if (params.drifterTrueWin !== null) {
      const n = k.trueCards + (trueCls.length ? 1 : 0);
      g += n >= params.drifterTrueWin ? 12 : 0.35 * Math.min(params.drifterTrueWin, n);
    }
    if (forgery && k.forgery >= 2) g -= 14;
    return g;
  }

  const bq = b[q]!;
  let g = 0;
  for (const X of ['tide', 'amber'] as const) {
    if (!classes.includes(X)) continue;
    const after = k[X] + 1;
    const w = after >= 3 ? 11 : after === 2 ? 2.4 : 0.9;
    g -= bq[X] * w;
  }
  if (forgery) {
    const after = k.forgery + 1;
    g += (after >= 3 ? 7 : after === 2 ? 1.6 : 0.5) * (bq.drifter + bq.tide + bq.amber);
  }
  if (trueCls.length && PARAMS[v.ruleset].drifterTrueWin !== null && k.trueCards + 1 >= PARAMS[v.ruleset].drifterTrueWin!) {
    g -= bq.drifter * 10;
  }
  g -= rivalDrifterCost(v, b, me, classes, q, meta);
  return g;
}

/**
 * 情報 `classes` 進入座位 q 的情報區，對我方的期望收益。
 * 正值＝對我有利。勝負與出局的臨界點給很大的權重。
 */
export function gainOf(v: FView, b: Belief[], me: SeatId, classes: IntelClass[], q: SeatId, meta: IntelMeta = {}): number {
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
    const w = after >= 3 ? 13 : after === 2 ? 2.4 : 0.9;
    const sign = mine === X ? 1 : -1;
    g += sign * pX * w;
  }
  if (classes.includes('forgery')) {
    const after = k.forgery + 1;
    if (q === me) {
      if (after >= 3) g -= eliminationLoss(v, b, me);
      else g -= after === 2 ? 2.4 : 0.6;
    } else {
      const t = teammate(b, v, me, q);
      g += (1 - 2 * t) * (after >= 3 ? 8 : after === 2 ? 1.7 : 0.6);
    }
  }
  // 可能的游離者因此推進機密任務的損失
  g -= drifterThreat(v, b, me, classes, q, meta);
  return g;
}

/** 拿掉 q 情報區的牌 token 對我方的期望收益 */
export function removalGainOf(v: FView, b: Belief[], me: SeatId, token: string, q: SeatId): number {
  const p = v.players[q]!;
  if (!p.alive) return 0;
  const cls = cardDef(token).intel.classes;
  const mine = myFaction(v, me);
  const without = patchView(v, new Map([[q, { area: p.area.filter((e) => e.card !== token) }]]));
  if (mine !== 'drifter') {
    const entry = p.area.find((e) => e.card === token);
    const meta = entry ? { mode: entry.mode, sender: entry.sender, origin: entry.origin } : undefined;
    return -gainOf(without, b, me, cls, q, meta);
  }
  if (q === me) {
    const before = progressAs(v, me, p.character, 'drifter');
    const after = progressAs(without, me, p.character, 'drifter');
    return (after - before) * 7;
  }
  const k = counts(p.area);
  let g = 0;
  for (const X of ['tide', 'amber'] as const) {
    if (!cls.includes(X)) continue;
    g += b[q]![X] * (k[X] >= 2 ? 5 : 1.2);
  }
  if (cls.includes('forgery')) g -= k.forgery >= 2 ? 5 : 1.4;
  return g;
}

/** 看不到內容的情報：依未見牌的類別分布與傳出者陣營傾向求期望 */
export function expectedGainUnknown(
  v: FView,
  b: Belief[],
  me: SeatId,
  sender: SeatId,
  q: SeatId,
  meta: IntelMeta = {},
): number {
  const dist = unknownClassDist(v);
  const mine = myFaction(v, me);
  const t = teammate(b, v, me, sender);
  const shift = mine === 'drifter' ? 0 : 2 * t - 1;
  const buckets: Array<{ classes: IntelClass[]; w: number }> = [];
  for (const X of ['tide', 'amber'] as const) {
    const mult = shift !== 0 ? 1 + 0.5 * shift * (mine === X ? 1 : -1) : 1;
    buckets.push({ classes: [X], w: Math.max(0.05, dist[X] * mult) });
  }
  buckets.push({ classes: ['forgery'], w: Math.max(0.05, dist.forgery * (shift !== 0 ? 1 - 0.5 * shift : 1)) });
  const z = buckets.reduce((s, x) => s + x.w, 0);
  return z ? buckets.reduce((s, x) => s + x.w * gainOf(v, b, me, x.classes, q, meta), 0) / z : 0;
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
  const xm = v.xmit;
  if (xm?.must.includes(q) && !xm.skip.includes(q)) return 1;
  const base = baseAcceptProb(v, b, q, mode, knownClasses);
  const pd = b[q]!.drifter;
  if (pd < 0.04) return base;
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

const ACTION_KEEP: Record<string, number> = {
  void: 2.4,
  peek: 1.05,
  intercept: 1.7,
  consign: 1.25,
  cancelRecv: 1.4,
  lock: 1.2,
  swap: 1.1,
  burn: 1.35,
  divert: 1.15,
  resupply: 1.3,
  dossier: 1.15,
  rummage: 1.5,
  probe: 1.3,
  commission: 1,
  notice: 1,
  skip: 1,
  wager: 1.1,
  rebalance: 0.8,
  fog: 1,
};

/** 手牌保留價值：行動用途＋情報面＋機密任務需要 */
export function keepScore(v: FView, me: SeatId, token: string): number {
  const c = cardDef(token);
  const mine = myFaction(v, me);
  let s = ACTION_KEEP[c.action] ?? 1;

  if (mine !== 'drifter') {
    for (const cls of c.intel.classes) {
      if (cls === mine) s += 1.25;
      else if (cls === 'forgery') s += 0.7;
      else s -= 0.25;
    }
    if (c.intel.classes.length > 1) s += 0.35;
    return s;
  }

  const p = v.players[me]!;
  const before = progressAs(v, me, p.character, 'drifter');
  const after = progressAs(
    patchView(v, new Map([[me, { hand: [...p.hand, token] }]])),
    me,
    p.character,
    'drifter',
  );
  s += (after - before) * 7;
  const params = PARAMS[v.ruleset];
  if (params.drifterTrueWin !== null && c.intel.classes.some((x) => x === 'tide' || x === 'amber')) {
    s += counts(p.area).trueCards < params.drifterTrueWin ? 0.35 : 0;
  }
  if (c.intel.classes.includes('forgery')) s += 0.4;
  return s;
}

export function nextAlive(v: FView, from: SeatId, dir: 'cw' | 'ccw'): SeatId {
  for (let i = 1; i < v.n; i++) {
    const q = dir === 'cw' ? (from + i) % v.n : (from - i + v.n) % v.n;
    if (v.players[q]!.alive) return q;
  }
  return from;
}

/** 可能的目標敵意（0–1）；用於技能 meta 的 harm 估值 */
export function enemyness(v: FView, b: Belief[], me: SeatId, q: SeatId): number {
  return 1 - teammate(b, v, me, q);
}

export function hasSkillEffect(ch: CharacterDef, ruleset: 'brisk' | 'classic', effect: SkillEffect): boolean {
  return skillsOfCharacter(ch, ruleset).some((d) => d.effect === effect);
}

/** 排序用的穩定分數：技能 meta 的總值（供測試與除錯） */
export function effectMetaScore(effect: SkillEffect): number {
  return metaScore(effect);
}

/** 未知牌類別分布（轉出給其他模組） */
export { unknownClassDist };

/** 卡片效果的常數名稱（避免 bots 散落字串） */
export const CARD_EFFECTS = {
  void: 'void',
  peek: 'peek',
  intercept: 'intercept',
  consign: 'consign',
  cancelRecv: 'cancelRecv',
  lock: 'lock',
  swap: 'swap',
  burn: 'burn',
  divert: 'divert',
  resupply: 'resupply',
  dossier: 'dossier',
  rummage: 'rummage',
  probe: 'probe',
  commission: 'commission',
  notice: 'notice',
  skip: 'skip',
  wager: 'wager',
  rebalance: 'rebalance',
  fog: 'fog',
} as const;

export function stackItemValue(
  v: FView,
  b: Belief[],
  me: SeatId,
  it: StackItem,
  depth = 0,
  valueOfItem: (item: StackItem, depth: number) => number,
): number {
  const own = teammate(b, v, me, it.by);
  const sign = 2 * own - 1;
  switch (it.effect) {
    case 'void': {
      const target = it.refItem !== null ? v.stack.find((s) => s.id === it.refItem) : undefined;
      return target && depth < 6 ? -valueOfItem(target, depth + 1) : 0;
    }
    case 'burn':
      return it.targets.length && it.ref ? removalGainOf(v, b, me, it.ref, it.targets[0]!) : sign * 1.2;
    case 'consign':
    case 'lock':
    case 'skip':
    case 'wager':
    case 'probe':
    case 'rummage':
    case 'notice':
      return sign * 0.9 - (it.targets.includes(me) ? 0.7 : 0);
    case 'resupply':
    case 'dossier':
      return sign * 0.7;
    default:
      return sign * 0.8;
  }
}

/** 由效果與目標估計一次技能使用的基礎價值（不認得每個效果時用 meta） */
export function skillBaseValue(v: FView, b: Belief[], me: SeatId, def: SkillDef, targets: SeatId[]): number {
  const meta = skillImpl(def.effect)?.meta;
  if (!meta) return 0.3;
  let s = 0;
  for (const tag of meta.tags) {
    switch (tag) {
      case 'draw':
        s += TAG_VALUE.draw;
        break;
      case 'info':
        s += TAG_VALUE.info;
        break;
      case 'defense':
        s += TAG_VALUE.defense;
        break;
      case 'xmit':
        s += TAG_VALUE.xmit;
        break;
      case 'help':
        s += targets.length
          ? TAG_VALUE.help * (targets.reduce((t, q) => t + teammate(b, v, me, q), 0) / targets.length)
          : TAG_VALUE.help * 0.6;
        break;
      case 'harm':
        s +=
          TAG_VALUE.harm *
          (targets.length ? targets.reduce((t, q) => t + enemyness(v, b, me, q), 0) / targets.length : 0.5);
        break;
    }
  }
  return s;
}

/** 找出候選人物的技能列表（測試與選角用） */
export function candidateSkills(characterId: string, ruleset: 'brisk' | 'classic'): SkillDef[] {
  return skillsOfCharacter(characterDef(characterId), ruleset);
}

/** 未知牌的類別分布快取輔助：傳出時的期望值 */
export function intelTokenOfClasses(v: FView, classes: IntelClass[]): string {
  return tokenFor(v.ruleset, classes);
}

/** 由 DECKS 找一張符合條件的牌（測試用） */
export function findDeckCard(
  ruleset: 'brisk' | 'classic',
  pred: (c: (typeof DECKS)['brisk'][number]) => boolean,
  exclude: string[] = [],
): string {
  const found = DECKS[ruleset].find((c) => !exclude.includes(c.token) && pred(c));
  if (!found) throw new Error('no card');
  return found.token;
}

/** 人物的全部技能（內容層；bots 用來說明與除錯） */
export function characterSkills(ch: CharacterDef, ruleset: 'brisk' | 'classic'): SkillDef[] {
  return skillsOfCharacter(ch, ruleset);
}

/** 人物在規則組的性別（供選角與任務估值） */
export function characterGender(characterId: string): CharacterDef['gender'] {
  return characterDef(characterId).gender;
}

/** 目前存活且被視為該性別的座位 */
export function genderSeats(v: FView, g: 'male' | 'female'): SeatId[] {
  return v.players.filter((p) => p.alive && isGender(v, p.seat, g)).map((p) => p.seat);
}

/** 全部人物（測試與候選任務用） */
export { CHARACTERS };

/** 技能效果 id 的別名（避免呼叫端直接依賴字串） */
export type { SkillEffect, SkillDef, Faction };
