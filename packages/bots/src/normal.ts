import {
  cardDef,
  characterDef,
  skillDef,
  type ActionId,
  type IntelClass,
  type Mode,
  type SkillDef,
} from '@fogport/content';
import { counts, type FCmd, type FView, type Question, type StackItem } from '@fogport/rules';
import type { BotInput, SeatId } from '@platform/game-sdk';
import { beliefs, classesOf, myFaction, teammate, type Belief } from './belief';
import {
  acceptProb,
  drifterPickScore,
  enemyness,
  expectedGainUnknown,
  gainOf,
  keepScore,
  nextAlive,
  orgPickScore,
  orgWantsFaceUp,
  removalGainOf,
  skillBaseValue,
  stackItemValue,
} from './eval';
import { missionOfSeat } from './mission';
import { eliminationLoss } from './threat';

interface Ctx {
  v: FView;
  me: SeatId;
  b: Belief[];
}

type Play = Extract<FCmd, { t: 'play' }>;
type Skill = Extract<FCmd, { t: 'skill' }>;
type Pick = Extract<FCmd, { t: 'pick' }>;
type Transmit = Extract<FCmd, { t: 'transmit' }>;
type Choose = Extract<FCmd, { t: 'choose' }>;

const has = <T extends FCmd['t']>(legal: FCmd[], t: T): Extract<FCmd, { t: T }> | undefined =>
  legal.find((c): c is Extract<FCmd, { t: T }> => c.t === t);

const meP = (x: Ctx) => x.v.players[x.me]!;

function noiseOf(rng: BotInput<FView, FCmd>['rng']): () => number {
  return () => rng.float() * 0.04;
}

function topStack(x: Ctx): StackItem | undefined {
  return x.v.stack[x.v.stack.length - 1];
}

export function expectedRecipient(v: FView): SeatId | null {
  const xm = v.xmit;
  if (!xm) return null;
  if (xm.declared) return xm.declared.seat;
  if (xm.diverted !== null) return xm.diverted;
  if (xm.candidate !== null) return xm.candidate;
  if (xm.mode === 'courier') return xm.target;
  return nextAlive(v, xm.pos, xm.dir);
}

function xmitGainFor(x: Ctx, q: SeatId, originOverride?: SeatId): number {
  const xm = x.v.xmit;
  if (!xm) return 0;
  const meta = { mode: xm.mode, sender: xm.sender, origin: originOverride ?? xm.origin };
  return xm.card
    ? gainOf(x.v, x.b, x.me, classesOf(xm.card), q, meta)
    : expectedGainUnknown(x.v, x.b, x.me, xm.origin, q, meta);
}

function itemValue(x: Ctx, it: StackItem, depth = 0): number {
  return stackItemValue(x.v, x.b, x.me, it, depth, (target, d) => itemValue(x, target, d));
}

/** 沿方向傳遞（含最後繞回 sender）的期望收益 */
function chainGain(x: Ctx, dir: 'cw' | 'ccw', fromPos: SeatId): number {
  const v = x.v;
  const xm = v.xmit;
  if (!xm) return 0;
  const knownCls = xm.card ? classesOf(xm.card) : null;
  let left = 1;
  let val = 0;
  for (let i = 1; i < v.n; i++) {
    const q = dir === 'cw' ? (fromPos + i) % v.n : (fromPos - i + v.n) % v.n;
    if (!v.players[q]!.alive) continue;
    if (q === xm.sender) break;
    if (xm.skip.includes(q) && !xm.must.includes(q)) continue;
    const a = xm.must.includes(q) ? 1 : q === x.me ? (xmitGainFor(x, x.me) > 0 ? 1 : 0) : acceptProb(v, x.b, q, xm.mode, knownCls, xm.sender);
    val += left * a * xmitGainFor(x, q);
    left *= 1 - a;
  }
  val += left * xmitGainFor(x, xm.sender);
  return val;
}

function cardCost(x: Ctx, token: string): number {
  return 0.3 * keepScore(x.v, x.me, token);
}

function targetCost(x: Ctx, targets: SeatId[]): number {
  return targets.includes(x.me) ? 0.4 : 0;
}

// ───────────── 出牌 ─────────────

function playValue(x: Ctx, c: Play): number {
  const v = x.v;
  const def = cardDef(c.card);
  const effect = (c.as ?? def.action) as ActionId;
  const targets = c.targets ?? [];
  const ref = c.ref;
  const xm = v.xmit;
  const meK = counts(meP(x).area);
  let val = 0;

  switch (effect) {
    case 'void': {
      const top = topStack(x);
      val = top && top.by !== x.me && !top.voided ? -itemValue(x, top) - 0.6 : -2;
      break;
    }
    case 'peek':
      val = 0.85;
      break;
    case 'intercept': {
      const r = expectedRecipient(v);
      val = r !== null ? xmitGainFor(x, x.me) - xmitGainFor(x, r) - 1 : 0.3;
      break;
    }
    case 'consign': {
      const q = targets[0];
      val = q !== undefined ? xmitGainFor(x, q) - xmitGainFor(x, x.me) - 0.7 : 0;
      break;
    }
    case 'lock': {
      const q = targets[0];
      if (q !== undefined && xm) val = Math.max(-2, Math.min(3, xmitGainFor(x, q))) - 0.4;
      else val = q !== undefined && enemyness(v, x.b, x.me, q) > 0.6 ? 0.6 : 0;
      break;
    }
    case 'swap': {
      const sender = xm?.sender ?? x.me;
      const gainNew = gainOf(v, x.b, x.me, classesOf(c.card), sender, { mode: 'open', sender, origin: x.me });
      val = gainNew - xmitGainFor(x, sender) - 0.6;
      break;
    }
    case 'burn': {
      const owner = targets[0] ?? x.me;
      const token = ref;
      if (!token) break;
      const k = counts(v.players[owner]!.area);
      const ally = teammate(x.b, v, x.me, owner);
      const forgery = classesOf(token).includes('forgery');
      if (ally > 0.55) val = forgery ? (k.forgery >= 2 ? 3.4 : 1.4) : -1.2;
      else val = forgery ? (k.forgery >= 2 ? -3 : -1.1) : 1.7;
      break;
    }
    case 'resupply':
      val = 1.15 + 0.45 * meK.forgery;
      break;
    case 'dossier': {
      const trueAll = v.players.reduce((s, p) => s + counts(p.area).trueCards, 0);
      val = trueAll > 7 ? 3 : trueAll > 4 ? 2.1 : -2;
      break;
    }
    case 'rummage': {
      const q = targets[0];
      if (q !== undefined) {
        const e = enemyness(v, x.b, x.me, q);
        val = (v.players[q]!.handCount > 0 ? 1.1 : -0.2) * e + (v.players[q]!.handCount > 0 ? 0.2 : 0);
      }
      break;
    }
    case 'probe': {
      const q = targets[0];
      val = q !== undefined ? enemyness(v, x.b, x.me, q) * 0.9 : 0.2;
      break;
    }
    case 'commission': {
      const q = targets[0];
      val = q !== undefined ? 0.35 + 0.7 * enemyness(v, x.b, x.me, q) : 0.3;
      break;
    }
    case 'notice': {
      const q = targets[0];
      val = q !== undefined ? 0.5 + 0.35 * enemyness(v, x.b, x.me, q) : 0.3;
      break;
    }
    case 'skip': {
      const q = targets[0];
      if (q !== undefined) val = xm ? Math.max(0, xmitGainFor(x, q)) + 0.35 : 0.4;
      break;
    }
    case 'wager': {
      const q = targets[0];
      if (q !== undefined) val = expectedGainUnknown(v, x.b, x.me, x.me, q);
      break;
    }
    case 'rebalance':
      val = meP(x).hand.length >= 2 ? 0.9 : -1;
      break;
    case 'fog':
      val = 0.8;
      break;
    case 'divert':
      val = topStack(x)?.by !== x.me ? 0.9 : 0.1;
      break;
    case 'cancelRecv': {
      const seat = xm?.declared?.seat;
      val = seat !== undefined ? -xmitGainFor(x, seat) - 1 : 0.3;
      break;
    }
  }
  return val - cardCost(x, c.card) - targetCost(x, targets);
}

// ───────────── 技能 ─────────────

function skillValue(x: Ctx, c: Skill): number {
  const def: SkillDef = skillDef(c.skill);
  const targets = c.targets ?? [];
  let val = skillBaseValue(x.v, x.b, x.me, def, targets);
  if (def.kind === 'active') val += 0.2;
  if (def.ruleset === 'classic' && def.limited) val += 0.25;
  // 作廢類：堆疊上有他人尚未結算的項目時，價值改用該項目的反向值
  if (def.effect === 'voidAnyCard' || def.effect === 'seizeVoid') {
    const top = topStack(x);
    if (top && top.by !== x.me && !top.voided) val = Math.max(val, -itemValue(x, top) - 0.4);
  }
  const cost = (c.cards ?? []).reduce((s, token) => s + 0.35 * keepScore(x.v, x.me, token), 0);
  return val - cost - targetCost(x, targets);
}

function revealValue(x: Ctx): number {
  const p = meP(x);
  if (!p.character || p.faceUp) return 0;
  const ch = characterDef(p.character);
  let open = 0;
  let covered = 0;
  for (const d of ch.skills[x.v.ruleset]) {
    const s = 0.4 + (d.kind === 'active' ? 0.3 : 0.15);
    if (d.requires === 'open') open += s;
    else covered += s;
  }
  let val = open > covered ? 0.8 : 0.15;
  if (myFaction(x.v, x.me) === 'drifter') val -= 0.25;
  return val;
}

// ───────────── 傳遞與接收 ─────────────

function transmitValue(x: Ctx, c: Transmit): number {
  const v = x.v;
  const intel = cardDef(c.card).intel;
  const classes = intel.classes;
  const mode: Mode = c.mode ?? intel.mode;
  const meta = { mode, sender: x.me, origin: x.me };
  const g = (q: SeatId) => gainOf(v, x.b, x.me, classes, q, meta);
  let val = 0;
  if (mode === 'courier') {
    const target = c.target ?? nextAlive(v, x.me, 'cw');
    const a = acceptProb(v, x.b, target, 'courier', classes, x.me);
    val = a * g(target) + (1 - a) * g(x.me);
  } else {
    const dir = c.dir ?? intel.dir;
    let left = 1;
    for (let i = 1; i < v.n; i++) {
      const q = dir === 'cw' ? (x.me + i) % v.n : (x.me - i + v.n) % v.n;
      if (!v.players[q]!.alive) continue;
      const a = acceptProb(v, x.b, q, mode, classes, x.me);
      val += left * a * g(q);
      left *= 1 - a;
    }
    val += left * g(x.me);
  }
  return val - 0.15 * keepScore(v, x.me, c.card);
}

function receiveValue(x: Ctx, c: FCmd): number {
  const v = x.v;
  const xm = v.xmit;
  if (!xm) return 0;
  if (c.t === 'accept') {
    let val = xmitGainFor(x, x.me);
    const k = counts(meP(x).area);
    if (xm.card && classesOf(xm.card).includes('forgery') && k.forgery >= 2 && myFaction(v, x.me) !== 'drifter') {
      val -= eliminationLoss(v, x.b, x.me);
    }
    return val;
  }
  if (c.t === 'reject') {
    return xm.mode === 'courier' ? xmitGainFor(x, xm.sender) : chainGain(x, xm.dir, xm.candidate ?? xm.pos);
  }
  return windowValue(x, c);
}

function windowValue(x: Ctx, c: FCmd): number {
  if (c.t === 'play') return playValue(x, c);
  if (c.t === 'skill') return skillValue(x, c);
  return 0;
}

// ───────────── 選角 ─────────────

function pickValue(x: Ctx, c: Pick): number {
  const v = x.v;
  const drifter = myFaction(v, x.me) === 'drifter';
  let s = drifter ? drifterPickScore(v, c.character) : orgPickScore(c.character, v.ruleset);
  if (v.ruleset === 'brisk') s += c.faceUp === orgWantsFaceUp(c.character, 'brisk') ? 0.35 : 0;
  return s;
}

// ───────────── 通用選擇 ─────────────

const GIVE_LABELS = new Set([
  'raidReturn',
  'drawThreeReturnOne',
  'drawSixReturnTwo',
  'redrawExtraSend',
  'lockDrawGiveCard',
  'bribeGift',
  'forfeitForgery',
  'witherDiscard',
  'witherChoice',
  'assassinDiscard',
  'rummageDiscard',
  'discardLoop',
  'scavengeDiscard',
]);

const TAKE_LABELS = new Set([
  'lootCard',
  'bribeIntel',
  'sellGain',
  'reclaimRealIntel',
  'scavengeDiscard',
  'swapRealIntel',
  'plantIntelOnForgery',
]);

const ALLY_SEAT_LABELS = new Set(['coWinner', 'winWithFemale', 'drawFourGiveOne', 'lockDrawGiveCard']);

function cardPickValue(x: Ctx, q: Extract<Question, { q: 'cards' }>, token: string): number {
  const owner = q.owner;
  const v = x.v;
  const take = TAKE_LABELS.has(q.label);
  const give = GIVE_LABELS.has(q.label);
  if (take) return keepScore(v, x.me, token);
  if (give) return -keepScore(v, x.me, token);
  if (q.zone === 'hand') {
    if (owner === x.me || owner === null) return -keepScore(v, x.me, token);
    return keepScore(v, x.me, token);
  }
  if (q.zone === 'area') {
    if (owner === null) return keepScore(v, x.me, token);
    const ally = teammate(x.b, v, x.me, owner);
    const cls = classesOf(token);
    const forgery = cls.includes('forgery');
    const k = counts(v.players[owner]!.area);
    if (ally > 0.55) return forgery ? (k.forgery >= 2 ? 3 : 1.2) : -1.4;
    return forgery ? (k.forgery >= 2 ? -3 : -1) : 1.6;
  }
  // discard／look／xmit／exile：預設為取得
  return keepScore(v, x.me, token);
}

function seatPickValue(x: Ctx, label: string, q: SeatId): number {
  const v = x.v;
  if (ALLY_SEAT_LABELS.has(label)) {
    return teammate(x.b, v, x.me, q);
  }
  const danger = counts(v.players[q]!.area).trueCards * 0.2 + v.players[q]!.handCount * 0.05;
  return enemyness(v, x.b, x.me, q) + danger;
}

function optionValue(x: Ctx, q: Extract<Question, { q: 'option' }>, opt: string): number {
  const v = x.v;
  const hand = meP(x).hand.length;
  switch (q.label) {
    case 'idActionChoice':
      return opt === 'draw2' ? 1 : opt === 'discard1' ? 0.2 : 0;
    case 'witherChoice':
      if (opt === 'discard2') return hand >= 2 ? 0.9 : -1.5;
      if (opt === 'burn') return 0.3;
      return 0;
    case 'declareGiveOrTake': {
      const r = expectedRecipient(v);
      const enemy = r !== null ? enemyness(v, x.b, x.me, r) : 0.5;
      if (opt === 'take') return 0.4 + 0.6 * enemy;
      if (opt === 'give') return 0.4 + 0.6 * (1 - enemy);
      return 0;
    }
    case 'employerBondDraw':
      return opt === 'draw' ? 1 : 0.1;
    case 'peekReveal':
    case 'quickPeekReveal':
    case 'peekSwapTopReveal':
      return opt === 'reveal' ? 0.6 : 0.15;
    case 'peekSwapTop':
      return opt === 'keep' ? 0.2 : 0.1;
    case 'drawMode':
      return opt === 'std' ? 0.5 : 0.2;
    default: {
      let s = 0;
      if (/draw|take|gain|reveal|add|yes/i.test(opt)) s += 0.8;
      if (/discard|burn|lose|no|skip/i.test(opt)) s -= 0.5;
      if (/keep/i.test(opt)) s += 0.05;
      return s;
    }
  }
}

function colorValue(x: Ctx, color: IntelClass): number {
  const v = x.v;
  const xm = v.xmit;
  if (xm?.card && classesOf(xm.card).includes(color)) return 1.5;
  const mine = myFaction(v, x.me);
  const mission = missionOfSeat(v, x.me);
  const needs = mission?.spec;
  if (mine === 'drifter' && needs) {
    const own = counts(meP(x).area);
    if (needs.type === 'intelCount' && needs.filter === color && own[color] < needs.min) return 1.1;
    if (needs.type === 'handSet' && (color === 'tide' || color === 'amber')) return 0.8;
  }
  if (color === mine) return 1;
  if (color === 'forgery') return 0.4;
  return 0.2;
}

function factionValue(x: Ctx, faction: 'tide' | 'amber' | 'drifter', label: string): number {
  const v = x.v;
  const mine = myFaction(v, x.me);
  if (/guess|declare/i.test(label)) return faction === mine ? 0.2 : faction === 'drifter' ? 0.5 : 0.9;
  if (faction === mine) return 1;
  if (faction === 'drifter') return 0.3;
  return 0.1;
}

function chooseValue(x: Ctx, q: Question, pick: Array<string | number>): number {
  if (!pick.length) return 0;
  switch (q.q) {
    case 'cards':
      return pick.reduce((s: number, t) => s + cardPickValue(x, q, String(t)), 0);
    case 'seats':
      return pick.reduce((s: number, t) => s + seatPickValue(x, q.label, Number(t)), 0);
    case 'option':
      return pick.reduce((s: number, t) => s + optionValue(x, q, String(t)), 0);
    case 'color':
      return pick.reduce((s: number, t) => s + colorValue(x, String(t) as IntelClass), 0);
    case 'faction':
      return pick.reduce((s: number, t) => s + factionValue(x, String(t) as 'tide' | 'amber' | 'drifter', q.label), 0);
  }
  return 0;
}

// ───────────── 決策 ─────────────

function best(cands: FCmd[], score: (c: FCmd) => number, noise: () => number): { cmd: FCmd; value: number } {
  let top = cands[0]!;
  let topV = -Infinity;
  for (const c of cands) {
    const s = score(c) + noise();
    if (s > topV) {
      top = c;
      topV = s;
    }
  }
  return { cmd: top, value: topV };
}

export function normalDecide({ view: v, seat, legal, rng }: BotInput<FView, FCmd>): FCmd {
  if (!legal.length) throw new Error('normal: no legal command');
  if (legal.length === 1) return legal[0]!;
  const d = v.decision;
  if (!d) return legal[0]!;
  const x: Ctx = { v, me: seat, b: beliefs(v, seat) };
  const noise = noiseOf(rng);

  switch (d.k) {
    case 'pick':
      return best(
        legal,
        (c) => (c.t === 'pick' ? pickValue(x, c) : -Infinity),
        noise,
      ).cmd;

    case 'main': {
      const opts = legal.filter((c) => c.t !== 'end');
      if (!opts.length) return has(legal, 'end') ?? legal[0]!;
      const r = best(
        opts,
        (c) => (c.t === 'reveal' ? revealValue(x) : windowValue(x, c)),
        noise,
      );
      return r.value > 0.45 ? r.cmd : (has(legal, 'end') ?? legal[0]!);
    }

    case 'transmit':
      return best(
        legal,
        (c) => (c.t === 'transmit' ? transmitValue(x, c) : -Infinity),
        () => rng.float() * 0.08,
      ).cmd;

    case 'receive':
      return best(
        legal,
        (c) => receiveValue(x, c),
        noise,
      ).cmd;

    case 'window': {
      const opts = legal.filter((c) => c.t !== 'pass');
      if (!opts.length) return has(legal, 'pass') ?? legal[0]!;
      const r = best(opts, (c) => windowValue(x, c), noise);
      return r.value > 0.35 ? r.cmd : (has(legal, 'pass') ?? legal[0]!);
    }

    case 'offer': {
      const opts = legal.filter((c) => c.t !== 'pass');
      if (!opts.length) return has(legal, 'pass') ?? legal[0]!;
      const r = best(opts, (c) => windowValue(x, c), noise);
      return r.value > 0.3 ? r.cmd : (has(legal, 'pass') ?? legal[0]!);
    }

    case 'choose':
    case 'setup': {
      if (!('options' in d.q)) return legal[0]!;
      return best(
        legal,
        (c) => (c.t === 'choose' ? chooseValue(x, d.q as Question, c.pick) : -Infinity),
        noise,
      ).cmd;
    }

    case 'discard':
      return best(
        legal,
        (c) => (c.t === 'discard' ? -keepScore(v, seat, c.card) : -Infinity),
        noise,
      ).cmd;
  }
}

/** 中級：從公開行為推估每位玩家的陣營機率，依期望收益與機密任務進度決策 */
export const normal = { level: 'normal' as const, decide: normalDecide };

/** 以分數選出最佳傳出（測試與除錯用） */
export function bestTransmit(v: FView, seat: SeatId, legal: FCmd[], rng: BotInput<FView, FCmd>['rng']): Transmit | null {
  const x: Ctx = { v, me: seat, b: beliefs(v, seat) };
  const cands = legal.filter((c): c is Transmit => c.t === 'transmit');
  if (!cands.length) return null;
  return best(cands, (c) => transmitValue(x, c as Transmit), () => rng.float() * 0.05).cmd as Transmit;
}

export type { Choose, Skill };
