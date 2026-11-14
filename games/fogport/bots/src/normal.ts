import { cardDef, skillDef, type ActiveSkill, type IntelClass } from '@fogport/content';
import { counts, type FCmd, type FView, type StackItem } from '@fogport/rules';
import type { BotInput, BotPolicy, SeatId } from '@platform/game-sdk';
import { beliefs, classesOf, teammate, type Belief } from './belief';
import { expectedGainUnknown, gainOf, keepScore } from './eval';

interface Ctx {
  v: FView;
  me: SeatId;
  b: Belief[];
}

const effectOf = (c: FCmd): string | null =>
  c.t === 'play' ? cardDef(c.card).action : c.t === 'skill' ? (skillDef(c.skill) as ActiveSkill).effect : null;

/** 拿掉 q 情報區的一張牌，對我方的價值 */
function removalValue(x: Ctx, q: SeatId, token: string): number {
  const p = x.v.players[q]!;
  const without = { ...x.v, players: x.v.players.map((pp) => (pp.seat === q ? { ...pp, area: p.area.filter((e) => e.card !== token) } : pp)) };
  return -gainOf(without, x.b, x.me, classesOf(token), q);
}

function cardCost(x: Ctx, c: FCmd): number {
  if (c.t === 'play') return 0.35 * keepScore(x.v, x.me, c.card);
  if (c.t === 'skill' && c.cards?.length) return c.cards.reduce((s, k) => s + 0.5 * keepScore(x.v, x.me, k), 0);
  return 0;
}

function uncertainty(x: Ctx, q: SeatId): number {
  const bq = x.b[q]!;
  return 1 - Math.max(bq.tide, bq.amber, bq.drifter);
}

function mainValue(x: Ctx, c: FCmd): number {
  const e = effectOf(c);
  if (!e) return c.t === 'reveal' ? 0.1 : 0;
  const t = 'target' in c && c.target !== undefined ? c.target : null;
  const enemy = t !== null ? 1 - teammate(x.b, x.v, x.me, t) : 0;
  let v = 0;
  switch (e) {
    case 'dispatch':
      v = x.v.deckCount + x.v.discard.length >= 3 ? 2 : 0.1;
      break;
    case 'draw':
      v = x.v.deckCount + x.v.discard.length >= 2 ? 1 : 0;
      break;
    case 'countersign':
    case 'idPeek':
      v = 0.4 + 2 * uncertainty(x, t!);
      break;
    case 'frisk':
    case 'steal':
      v = 0.8 + 0.6 * enemy;
      break;
    case 'lookHand':
      v = 0.3 + 0.4 * enemy;
      break;
    case 'burn':
    case 'burnPay':
      v = removalValue(x, t!, (c as { ref: string }).ref);
      break;
    case 'cleanse':
      v = 1 + counts(x.v.players[x.me]!.area).forgery;
      break;
    case 'recall':
      v = x.v.discard.length ? keepScore(x.v, x.me, x.v.discard[x.v.discard.length - 1]!) - 0.6 : 0;
      break;
    case 'giveDraw':
      v = 1 + 0.4 * (1 - enemy);
      break;
    case 'trade':
      v = 0.2 * enemy;
      break;
  }
  return v - cardCost(x, c);
}

/** 估計一個堆疊項目結算後對我方的價值 */
function itemValue(x: Ctx, it: StackItem, depth = 0): number {
  const own = teammate(x.b, x.v, x.me, it.by);
  const sign = 2 * own - 1;
  switch (it.effect) {
    case 'void':
    case 'discardVoid': {
      const target = x.v.stack.find((s) => s.id === it.refItem);
      return target && depth < 6 ? -itemValue(x, target, depth + 1) : 0;
    }
    case 'burn':
    case 'burnPay':
      return it.target !== null && it.ref ? removalValue(x, it.target, it.ref) : 0;
    case 'cleanse':
      return sign * 1.5;
    case 'frisk':
    case 'steal':
    case 'lookHand':
    case 'idPeek':
    case 'countersign':
      return sign * 0.8 - (it.target === x.me ? 0.8 : 0);
    default:
      return sign * 0.8;
  }
}

function xmitGainFor(x: Ctx, q: SeatId): number {
  const xm = x.v.xmit!;
  return xm.card ? gainOf(x.v, x.b, x.me, classesOf(xm.card), q) : expectedGainUnknown(x.v, x.b, x.me, xm.origin, q);
}

const IDEMPOTENT = new Set(['rush', 'blockade', 'blockOther', 'skipSelf']);

function windowValue(x: Ctx, c: FCmd): number {
  const e = effectOf(c);
  if (!e) return 0;
  const v = x.v;
  const xm = v.xmit;
  const point = v.point?.kind;
  const top = v.stack[v.stack.length - 1];
  const t = 'target' in c && c.target !== undefined ? c.target : null;
  const myForgery = counts(v.players[x.me]!.area).forgery;
  // 對同一目標效果相同、重複生效也沒有差別的牌：堆疊上已經有一張還沒結算的就不再打（避免連打三張急件）
  if (IDEMPOTENT.has(e) && v.stack.some((s) => !s.voided && s.effect === e && s.target === t)) return -1;
  let val = 0;
  switch (e) {
    case 'void':
    case 'discardVoid':
      val = top && top.by !== x.me ? -itemValue(x, top) - 0.8 : -5;
      break;
    case 'return':
    case 'returnRecv':
      if (xm?.declared) val = -xmitGainFor(x, xm.declared.seat) - 1.5;
      break;
    case 'intercept':
    case 'adjIntercept': {
      const r = point === 'recv' ? xm?.declared?.seat : xm?.candidate;
      if (xm && r !== undefined && r !== null) val = xmitGainFor(x, x.me) - xmitGainFor(x, r) - 2;
      break;
    }
    case 'periscope':
      val = 1;
      break;
    case 'peekXmit':
      val = 0.5;
      break;
    case 'skipSelf':
      if (xm && !xm.card && myForgery >= 2 && teammate(x.b, v, x.me, xm.origin) < 0.5) val = 2;
      break;
    case 'rush':
      if (xm?.card && t !== null) {
        const g = gainOf(v, x.b, x.me, classesOf(xm.card), t);
        val = g >= 4 ? g - 1 : 0;
      }
      break;
    case 'blockade':
    case 'blockOther':
      if (xm?.card && t !== null) {
        const g = gainOf(v, x.b, x.me, classesOf(xm.card), t);
        val = g <= -4 ? -g - 1 : 0;
      }
      break;
  }
  return val - cardCost(x, c) * (e === 'void' ? 0.5 : 1);
}

/** 估計一次傳遞的期望收益：依候選者順序，各自有一定機率收下，最後繞回自己 */
function transmitValue(x: Ctx, c: Extract<FCmd, { t: 'transmit' }>): number {
  const v = x.v;
  const intel = cardDef(c.card).intel;
  const cls: IntelClass[] = intel.classes;
  const g = (q: SeatId) => gainOf(v, x.b, x.me, cls, q);
  let val: number;
  if (intel.mode === 'courier') {
    val = 0.5 * g(c.target!) + 0.5 * g(x.me);
  } else {
    const dir = c.dir ?? intel.dir;
    let left = 1;
    val = 0;
    for (let i = 1; i < v.n; i++) {
      const q = dir === 'cw' ? (x.me + i) % v.n : (x.me - i + v.n) % v.n;
      if (!v.players[q]!.alive) continue;
      let a = 0.45;
      if (intel.mode === 'open') {
        const bq = x.b[q]!;
        a = (cls.includes('tide') ? bq.tide : 0) * 0.85 + (cls.includes('amber') ? bq.amber : 0) * 0.85 + 0.1;
        if (cls.includes('forgery')) a -= 0.5;
        a = Math.min(0.95, Math.max(0.05, a));
      }
      val += left * a * g(q);
      left *= 1 - a;
    }
    val += left * g(x.me);
  }
  return val - 0.15 * keepScore(v, x.me, c.card);
}

function best(cands: FCmd[], score: (c: FCmd) => number, rngNoise: () => number): { cmd: FCmd; value: number } {
  let top = cands[0]!;
  let topV = -Infinity;
  for (const c of cands) {
    const s = score(c) + rngNoise();
    if (s > topV) {
      top = c;
      topV = s;
    }
  }
  return { cmd: top, value: topV };
}

export function normalDecide({ view: v, seat, legal, rng }: BotInput<FView, FCmd>): FCmd {
  if (legal.length === 1) return legal[0]!;
  const d = v.decision!;
  const x: Ctx = { v, me: seat, b: beliefs(v, seat) };
  const noise = () => rng.float() * 0.05;
  const has = (t: FCmd['t']) => legal.find((c) => c.t === t);
  const me = v.players[seat]!;
  switch (d.k) {
    case 'pick': {
      const drifter = me.identity?.faction === 'drifter';
      const wantUp = v.ruleset === 'brisk' ? !drifter && rng.float() < 0.5 : null;
      const ok = legal.filter((c) => c.t === 'pick' && (wantUp === null || c.faceUp === wantUp));
      return rng.pick(ok.length ? ok : legal);
    }
    case 'main': {
      const r = best(
        legal.filter((c) => c.t !== 'end'),
        (c) => mainValue(x, c),
        noise,
      );
      return r.value > 0.6 ? r.cmd : has('end')!;
    }
    case 'transmit':
      return best(legal, (c) => transmitValue(x, c as Extract<FCmd, { t: 'transmit' }>), () => rng.float() * 0.1).cmd;
    case 'receive': {
      const accept = has('accept')!;
      const reject = has('reject');
      if (!reject) return accept;
      const xm = v.xmit!;
      if (xm.card) return gainOf(v, x.b, seat, classesOf(xm.card), seat) > -0.2 ? accept : reject;
      if (counts(me.area).forgery >= 2 && teammate(x.b, v, seat, xm.origin) < 0.85) return reject;
      return expectedGainUnknown(v, x.b, seat, xm.origin, seat) > 0 ? accept : reject;
    }
    case 'window': {
      const opts = legal.filter((c) => c.t !== 'pass');
      if (!opts.length) return has('pass')!;
      const r = best(opts, (c) => windowValue(x, c), noise);
      return r.value > 0.4 ? r.cmd : has('pass')!;
    }
    case 'discard':
    case 'recall-discard':
    case 'give':
      return best(legal, (c) => -keepScore(v, seat, (c as { card: string }).card), noise).cmd;
    case 'swap': {
      const xm = v.xmit!;
      const r = xm.candidate ?? xm.sender;
      return best(legal, (c) => gainOf(v, x.b, seat, classesOf((c as { card: string }).card), r), noise).cmd;
    }
    case 'heir':
      return best(legal, (c) => teammate(x.b, v, seat, (c as { target: SeatId }).target), noise).cmd;
  }
}

/** 中級：從公開行為推估每位玩家的陣營機率，依期望收益決策 */
export const normal: BotPolicy<FView, FCmd> = { level: 'normal', decide: normalDecide };
