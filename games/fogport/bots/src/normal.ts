import {
  activeSkill,
  cardDef,
  characterDef,
  passiveSkill,
  skillDef,
  type ActiveSkill,
  type Dir,
  type IntelClass,
} from '@fogport/content';
import { counts, type FCmd, type FView, type StackItem } from '@fogport/rules';
import type { BotInput, BotPolicy, SeatId } from '@platform/game-sdk';
import { beliefs, classesOf, myFaction, teammate, type Belief } from './belief';
import { expectedMates, handDrainGain } from './threat';
import {
  acceptProb,
  drifterPickScore,
  expectedGainUnknown,
  gainOf,
  hasPassive,
  keepScore,
  missionOf,
  nextAlive,
  orgPickScore,
  orgWantsFaceUp,
  removalGainOf,
} from './eval';

interface Ctx {
  v: FView;
  me: SeatId;
  b: Belief[];
}

const effectOf = (c: FCmd): string | null =>
  c.t === 'play' ? cardDef(c.card).action : c.t === 'skill' ? (skillDef(c.skill) as ActiveSkill).effect : null;

function removalValue(x: Ctx, q: SeatId, token: string): number {
  return removalGainOf(x.v, x.b, x.me, token, q);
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

function revealValue(x: Ctx): number {
  const p = x.v.players[x.me]!;
  if (!p.character || p.faceUp) return 0;
  const ch = characterDef(p.character);
  const sk = activeSkill(ch);
  const pas = passiveSkill(ch);
  const mine = myFaction(x.v, x.me);
  if (x.v.ruleset === 'brisk' && sk?.brisk === 'overt') return 1.2;
  if (mine === 'drifter' && pas) {
    const mission = ch.mission;
    if (pas.effect === 'freeDir' || pas.effect === 'openDraw' || pas.effect === 'mourn' || pas.effect === 'compoundDraw') {
      return 0.9;
    }
    if (pas.effect === 'forgeryDraw' && mission !== 'clean5') return 0.8;
  }
  return 0.1;
}

function mainValue(x: Ctx, c: FCmd): number {
  if (c.t === 'reveal') return revealValue(x);
  const e = effectOf(c);
  if (!e) return 0;
  const t = 'target' in c && c.target !== undefined ? c.target : null;
  const enemy = t !== null ? 1 - teammate(x.b, x.v, x.me, t) : 0;
  const mine = myFaction(x.v, x.me);
  const drifter = mine === 'drifter';
  const mission = drifter ? missionOf(x.v, x.me) : null;
  const meP = x.v.players[x.me]!;
  let v = 0;

  if (mission === 'hand7' && x.v.ruleset === 'classic') {
    switch (e) {
      case 'dispatch':
        v = x.v.deckCount + x.v.discard.length >= 2 ? 4 : 0.1;
        return v - cardCost(x, c);
      case 'giveDraw':
        return 3.8;
      case 'steal':
        return 2.5;
      case 'draw':
        return x.v.deckCount + x.v.discard.length >= 1 ? 2.5 : 0;
      case 'burn':
      case 'burnPay': {
        const rv = removalValue(x, t!, (c as { ref: string }).ref);
        return rv > 3 ? rv - cardCost(x, c) : -2;
      }
      case 'cleanse':
        return removalValue(x, x.me, (c as { ref: string }).ref);
      default:
        return -1;
    }
  }

  switch (e) {
    case 'dispatch':
      v = x.v.deckCount + x.v.discard.length >= 3 ? 2 : 0.1;
      break;
    case 'draw':
      v = x.v.deckCount + x.v.discard.length >= 2 ? 1 : 0;
      break;
    case 'countersign':
      v = 0.4 + 2 * uncertainty(x, t!);
      break;
    case 'idPeek':
      if (drifter) {
        const targetLow = x.v.ruleset === 'classic' && x.v.players[t!]!.handCount === 0;
        v = targetLow ? -2 : 0.1 + uncertainty(x, t!);
      } else {
        v = 0.4 + 2 * uncertainty(x, t!);
      }
      break;
    case 'frisk':
    case 'steal': {
      v = 0.8 + 0.6 * enemy;
      // 組織成員：對可能是 hand7 的游離者，拿走牠的手牌是直接的反制
      if (!drifter && t !== null) v += handDrainGain(x.v, x.b, x.me, t);
      if (x.v.ruleset === 'classic' && t !== null && x.v.players[t]!.handCount === 1) {
        v += mission === 'outlast' ? 3.5 : 2;
      }
      break;
    }
    case 'lookHand':
      v = 0.3 + 0.4 * enemy;
      break;
    case 'burn':
    case 'burnPay':
      v = removalValue(x, t!, (c as { ref: string }).ref);
      break;
    case 'cleanse':
      v = drifter ? removalValue(x, x.me, (c as { ref: string }).ref) : 1 + counts(meP.area).forgery;
      break;
    case 'recall': {
      if (x.v.discard.length) {
        const topKeep = keepScore(x.v, x.me, x.v.discard[x.v.discard.length - 1]!);
        const minKeep = meP.hand.length ? Math.min(...meP.hand.map((h) => keepScore(x.v, x.me, h))) : 0;
        v = topKeep - minKeep - 0.3;
      }
      break;
    }
    case 'giveDraw':
      v = 1 + 0.4 * (1 - enemy);
      break;
    case 'trade':
      v = 0.2 * enemy;
      break;
  }
  return v - cardCost(x, c);
}

function expectedRecipient(v: FView): SeatId | null {
  const xm = v.xmit;
  if (!xm) return null;
  if (xm.declared) return xm.declared.seat;
  if (xm.candidate !== null) return xm.candidate;
  if (xm.mode === 'courier') return xm.target;
  return nextAlive(v, xm.pos, xm.dir);
}

function xmitGainFor(x: Ctx, q: SeatId, originOverride?: SeatId): number {
  const xm = x.v.xmit!;
  const meta = { mode: xm.mode, sender: xm.sender, origin: originOverride ?? xm.origin };
  return xm.card
    ? gainOf(x.v, x.b, x.me, classesOf(xm.card), q, meta)
    : expectedGainUnknown(x.v, x.b, x.me, meta.origin, q, meta);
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
      return it.ref ? removalValue(x, it.by, it.ref) : sign * 1.5;
    case 'intercept':
    case 'adjIntercept': {
      const r = expectedRecipient(x.v);
      return r !== null ? xmitGainFor(x, it.by) - xmitGainFor(x, r) : sign * 1.5;
    }
    case 'return':
    case 'returnRecv': {
      const decl = x.v.xmit?.declared;
      return decl ? -xmitGainFor(x, decl.seat) : sign * 1.2;
    }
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

/** 估計沿方向 dir 傳遞（含最後繞回 sender）的期望收益 */
function chainGain(x: Ctx, dir: Dir, fromPos: SeatId): number {
  const v = x.v;
  const xm = v.xmit!;
  const knownCls = xm.card ? classesOf(xm.card) : null;
  let left = 1;
  let val = 0;
  for (let i = 1; i < v.n; i++) {
    const q = dir === 'cw' ? (fromPos + i) % v.n : (fromPos - i + v.n) % v.n;
    if (!v.players[q]!.alive) continue;
    if (q === xm.sender) break;
    if (xm.skip.includes(q) && !xm.must.includes(q)) continue;
    const a = xm.must.includes(q)
      ? 1
      : q === x.me
        ? xmitGainFor(x, x.me) > 0
          ? 1
          : 0
        : acceptProb(v, x.b, q, xm.mode, knownCls, xm.sender);
    val += left * a * xmitGainFor(x, q);
    left *= 1 - a;
  }
  val += left * xmitGainFor(x, xm.sender);
  return val;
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
  const meP = v.players[x.me]!;
  const myForgery = counts(meP.area).forgery;
  const mine = myFaction(v, x.me);
  const mission = mine === 'drifter' ? missionOf(v, x.me) : null;

  // 對同一目標效果相同、重複生效也沒有差別的牌：堆疊上已經有一張還沒結算的就不再打
  if (IDEMPOTENT.has(e) && v.stack.some((s) => !s.voided && s.effect === e && s.target === t)) return -1;

  let val = 0;
  switch (e) {
    case 'void':
    case 'discardVoid':
      val = top && top.by !== x.me ? -itemValue(x, top) - 0.8 : -5;
      break;
    case 'return':
    case 'returnRecv':
      if (xm?.declared) {
        val = -xmitGainFor(x, xm.declared.seat) - 1.5;
        if (mission === 'selfSend' && xm.sender === x.me && xm.declared.seat !== x.me) val += 3.5;
      }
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
    case 'broadcast': {
      if (xm && !xm.faceUp) {
        const cls = xm.card ? classesOf(xm.card) : null;
        if (mission === 'selfSend' && xm.sender === x.me && cls?.includes('forgery') && myForgery < 2) {
          val = 2.5;
        } else if (!xm.card && (myForgery >= 2 || mission === 'clean5')) {
          val = 0.8;
        } else if (cls?.includes('forgery')) {
          const r = expectedRecipient(v);
          const ally = r !== null && teammate(x.b, v, x.me, r) > 0.6;
          val = ally ? 2 : -1;
        }
      }
      break;
    }
    case 'skipSelf': {
      if (xm && xm.sender !== x.me) {
        const lockDanger =
          xm.mode === 'courier' &&
          xm.target === x.me &&
          hasPassive(v.players[xm.sender]!, 'courierLock') &&
          xmitGainFor(x, x.me) < -1.5;
        const knownBad = xm.card ? xmitGainFor(x, x.me) <= -4 : false;
        if (lockDanger || knownBad || (!xm.card && myForgery >= 2 && teammate(x.b, v, x.me, xm.origin) < 0.5)) {
          val = 2.2;
        }
      }
      break;
    }
    case 'rush': {
      if (xm?.card && t !== null) {
        const g = xmitGainFor(x, t);
        val = g >= 4 ? g - 1 : 0;
      }
      break;
    }
    case 'blockade':
    case 'blockOther': {
      // 看不到內容時用牌庫未見牌的期望值：游離者差最後一張時，任何真情報都可能讓牠達成
      if (xm && t !== null && (xm.card || mine !== 'drifter')) {
        const g = xmitGainFor(x, t);
        val = g <= -4 ? -g - 1 : 0;
        if (mission === 'selfSend' && xm.card && xm.sender === x.me && t !== x.me && !classesOf(xm.card).includes('forgery')) {
          val += 1.5;
        }
      }
      break;
    }
    case 'reroute':
    case 'reverse': {
      if (!xm) break;
      if (xm.mode === 'courier' && t !== null && xm.target !== null) {
        const knownCls = xm.card ? classesOf(xm.card) : null;
        const evalCourier = (target: SeatId): number => {
          if (target === x.me) {
            const gMe = xmitGainFor(x, x.me);
            const locked = hasPassive(v.players[xm.sender]!, 'courierLock') || xm.must.includes(x.me);
            return locked ? gMe : Math.max(0, gMe);
          }
          const a = xm.must.includes(target) ? 1 : acceptProb(v, x.b, target, 'courier', knownCls, xm.sender);
          return a * xmitGainFor(x, target) + (1 - a) * xmitGainFor(x, xm.sender);
        };
        val = evalCourier(t) - evalCourier(xm.target) - 0.3;
      } else if (xm.mode !== 'courier') {
        const oppDir: Dir = xm.dir === 'cw' ? 'ccw' : 'cw';
        val = chainGain(x, oppDir, xm.pos) - chainGain(x, xm.dir, xm.pos) - 0.3;
      }
      break;
    }
    case 'switch': {
      if (!xm || c.t !== 'play') break;
      const r = expectedRecipient(v);
      if (r === null) break;
      const rest = meP.hand.filter((tok) => tok !== c.card);
      if (!rest.length) break;
      const curGain = xmitGainFor(x, r);
      const oldValue = xm.card ? keepScore(v, x.me, xm.card) : 1.4;
      let bestSwapVal = -Infinity;
      for (const tok of rest) {
        const cls = classesOf(tok);
        const meta = { mode: xm.mode, sender: xm.sender, origin: x.me };
        const rawGain = gainOf(v, x.b, x.me, cls, r, meta);
        let effGain = rawGain;
        if (r !== x.me) {
          if (xm.faceUp && !xm.must.includes(r)) {
            // 明傳換上偽報會讓對方改為拒收，而非吃下
            const a = acceptProb(v, x.b, r, 'open', cls, xm.sender);
            effGain = a * rawGain;
          } else if (!xm.must.includes(r)) {
            const a = acceptProb(v, x.b, r, xm.mode, cls, xm.sender);
            effGain = a * rawGain;
          }
        }
        const net = effGain - curGain + 0.2 * (oldValue - keepScore(v, x.me, tok));
        if (net > bestSwapVal) bestSwapVal = net;
      }
      val = bestSwapVal - 0.6;
      break;
    }
  }
  return val - cardCost(x, c) * (e === 'void' ? 0.5 : 1);
}

/** 估計一次傳遞的期望收益：依候選者順序與收下機率，最後繞回自己 */
function transmitValue(x: Ctx, c: Extract<FCmd, { t: 'transmit' }>): number {
  const v = x.v;
  const intel = cardDef(c.card).intel;
  const cls: IntelClass[] = intel.classes;
  const meta = { mode: intel.mode, sender: x.me, origin: x.me };
  const g = (q: SeatId) => gainOf(v, x.b, x.me, cls, q, meta);
  let val: number;
  if (intel.mode === 'courier') {
    const a = acceptProb(v, x.b, c.target!, 'courier', cls, x.me);
    val = a * g(c.target!) + (1 - a) * g(x.me);
  } else {
    const dir = c.dir ?? intel.dir;
    let left = 1;
    val = 0;
    for (let i = 1; i < v.n; i++) {
      const q = dir === 'cw' ? (x.me + i) % v.n : (x.me - i + v.n) % v.n;
      if (!v.players[q]!.alive) continue;
      const a = acceptProb(v, x.b, q, intel.mode, cls, x.me);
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

/**
 * 組織成員的收下決策：收下的價值對照「拒收後這張牌的去向」（交給後面的候選者，最後退回傳出者）。
 * 只看收下本身，會在游離者傳出牌時一律拒收，讓牌退回牠手上（selfSend、courier3 等）而不自知。
 */
function orgReceive(x: Ctx, accept: FCmd, reject: FCmd): FCmd {
  const v = x.v;
  const xm = v.xmit!;
  const me = x.me;
  const meP = v.players[me]!;
  if (!xm.card && counts(meP.area).forgery >= 2 && teammate(x.b, v, me, xm.origin) < 0.85) return reject;
  // 沒有隊友時，收下已知的第 3 張偽報＝出局＝我方必敗；拒收至少還有機會，所以一律拒收
  if (xm.card && counts(meP.area).forgery >= 2 && classesOf(xm.card).includes('forgery') && expectedMates(v, x.b, me) < 0.25) return reject;
  const acceptVal = xmitGainFor(x, me);
  const rejectVal = xm.mode === 'courier' ? xmitGainFor(x, xm.sender) : chainGain(x, xm.dir, xm.pos);
  return acceptVal >= rejectVal - 0.15 ? accept : reject;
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
      if (drifter) {
        const bestPick = best(
          legal,
          (c) => {
            if (c.t !== 'pick') return -Infinity;
            const base = drifterPickScore(v, c.character);
            if (v.ruleset !== 'brisk') return base;
            const sk = activeSkill(characterDef(c.character));
            const wantUp = sk?.brisk === 'overt';
            return base + (c.faceUp === wantUp ? 0.5 : 0);
          },
          noise,
        );
        return bestPick.cmd;
      }
      // 組織成員：依技能價值評分選角（只看自己的候選），輕快再依技能類型決定蓋或開
      return best(
        legal,
        (c) => {
          if (c.t !== 'pick') return -Infinity;
          const base = orgPickScore(c.character);
          return v.ruleset === 'brisk' ? base + (c.faceUp === orgWantsFaceUp(c.character) ? 0.3 : 0) : base;
        },
        noise,
      ).cmd;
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
      const meta = { mode: xm.mode, sender: xm.sender, origin: xm.origin };
      if (myFaction(v, seat) !== 'drifter') return orgReceive(x, accept, reject);
      if (xm.card) return gainOf(v, x.b, seat, classesOf(xm.card), seat, meta) > -0.2 ? accept : reject;
      if (counts(me.area).forgery >= 2 && teammate(x.b, v, seat, xm.origin) < 0.85) return reject;
      return expectedGainUnknown(v, x.b, seat, xm.origin, seat, meta) > 0 ? accept : reject;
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
      const r = xm.candidate ?? (xm.mode === 'courier' ? xm.target! : nextAlive(v, xm.pos, xm.dir));
      const meta = { mode: xm.mode, sender: xm.sender, origin: seat };
      return best(legal, (c) => gainOf(v, x.b, seat, classesOf((c as { card: string }).card), r, meta), noise).cmd;
    }
    case 'heir':
      return best(legal, (c) => teammate(x.b, v, seat, (c as { target: SeatId }).target), noise).cmd;
  }
}

/** 中級：從公開行為推估每位玩家的陣營機率，依期望收益與機密任務進度決策 */
export const normal: BotPolicy<FView, FCmd> = { level: 'normal', decide: normalDecide };
