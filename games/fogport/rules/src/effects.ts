import type { SeatId } from '@platform/game-sdk';
import type { FEvent, FState, StackItem, Xmit } from './types';
import { adjacent, allSeats, card, drawCards, isEncrypted, moveCard, P, push, rng, toDiscard, union } from './util';

/** 收下成立：情報面朝上進入情報區，接著判定勝負（R-XMIT-05、R-WIN-01） */
export function commitReceive(s: FState, seat: SeatId, ev: FEvent[]): void {
  const x = s.xmit!;
  s.players[seat]!.area.push({ card: x.card, mode: x.mode, origin: x.origin, sender: x.sender });
  delete s.known[x.card];
  s.xmit = null;
  ev.push({ t: 'received', seat, card: x.card, origin: x.origin, sender: x.sender, mode: x.mode });
  push(s, { s: 'check', by: x.origin }, { s: 'after-receive', seat, card: x.card, mode: x.mode });
}

/** 略過或必須收下。輕快：後結算的覆蓋先結算的；經典：必須收下壓過略過（R-RESP-03） */
function addFlag(s: FState, x: Xmit, seat: SeatId, flag: 'must' | 'skip', ev: FEvent[]): void {
  const precedence = P(s).precedence;
  if (flag === 'must') {
    if (!x.must.includes(seat)) x.must.push(seat);
    if (!precedence) x.skip = x.skip.filter((y) => y !== seat);
  } else {
    if (!x.skip.includes(seat)) x.skip.push(seat);
    if (!precedence) x.must = x.must.filter((y) => y !== seat);
  }
  ev.push({ t: 'flag', seat, flag });
}

function burnFrom(s: FState, owner: SeatId, token: string, by: SeatId, ev: FEvent[], forgeryOnly = false): void {
  const p = s.players[owner]!;
  const i = p.area.findIndex((e) => e.card === token);
  if (i < 0 || isEncrypted(s, token)) return;
  if (forgeryOnly && !card(token).intel.classes.includes('forgery')) return;
  p.area.splice(i, 1);
  toDiscard(s, token);
  ev.push({ t: 'burn', seat: owner, card: token, by });
  push(s, { s: 'check', by: null });
}

function redirect(s: FState, x: Xmit, target: SeatId | null, ev: FEvent[]): void {
  if (x.mode === 'courier') {
    if (target === null || target === x.sender || !s.players[target]!.alive) return;
    x.target = target;
  } else {
    x.dir = x.dir === 'cw' ? 'ccw' : 'cw';
  }
  ev.push({ t: 'redirect', dir: x.dir, target: x.target });
}

function peek(s: FState, by: SeatId, ev: FEvent[]): boolean {
  const x = s.xmit;
  if (!x || x.faceUp) return false;
  s.known[x.card] = union(s.known[x.card] ?? [], [by]);
  ev.push({ t: 'peek', seat: by, card: x.card });
  return true;
}

function voidTop(s: FState, it: StackItem): void {
  const t = s.stack.find((x) => x.id === it.refItem);
  if (t) t.voided = true;
}

/** 正在被詢問或已宣告收下的人 */
function recipient(x: Xmit): SeatId | null {
  return x.declared ? x.declared.seat : x.candidate;
}

function intercept(s: FState, by: SeatId, ev: FEvent[], needAdjacent: boolean): void {
  const x = s.xmit;
  if (!x || !s.players[by]!.alive) return;
  const r = recipient(x);
  if (r === null || r === by) return;
  if (needAdjacent && !adjacent(s, by, r)) return;
  commitReceive(s, by, ev);
}

export function takeRandom(s: FState, by: SeatId, from: SeatId, ev: FEvent[], exclude: string | null = null): void {
  const pool = s.players[from]!.hand.filter((c) => c !== exclude);
  if (!pool.length) return;
  const c = rng(s).pick(pool);
  moveCard(s, from, by, c, [by, from]);
  ev.push({ t: 'take', seat: by, from, card: c });
}

type Effect = (s: FState, it: StackItem, ev: FEvent[]) => void;

const targetAlive = (s: FState, it: StackItem) => it.target !== null && s.players[it.target]!.alive;

export const EFFECTS: Record<string, Effect> = {
  // ─── 行動牌 ───
  void: (s, it) => voidTop(s, it),
  dispatch: (s, it, ev) => void drawCards(s, it.by, 2, ev),
  countersign: (s, it, ev) => {
    if (!targetAlive(s, it)) return;
    const a = s.players[it.by]!;
    const b = s.players[it.target!]!;
    b.idKnownBy = union(b.idKnownBy, [a.seat]);
    a.idKnownBy = union(a.idKnownBy, [b.seat]);
    ev.push({ t: 'id-seen', seat: a.seat, of: b.seat, identity: { ...b.identity } });
    ev.push({ t: 'id-seen', seat: b.seat, of: a.seat, identity: { ...a.identity } });
  },
  frisk: (s, it) => {
    if (!targetAlive(s, it) || !s.players[it.target!]!.hand.length) return;
    s.decision = { k: 'give', seat: it.target!, to: it.by };
  },
  burn: (s, it, ev) => {
    if (it.target !== null && it.ref) burnFrom(s, it.target, it.ref, it.by, ev);
  },
  periscope: (s, it, ev) => {
    if (peek(s, it.by, ev)) drawCards(s, it.by, 1, ev);
  },
  switch: (s, it) => {
    if (!s.xmit || !s.players[it.by]!.hand.length) return;
    s.decision = { k: 'swap', seat: it.by };
  },
  reroute: (s, it, ev) => {
    if (s.xmit) redirect(s, s.xmit, it.target, ev);
  },
  blockade: (s, it, ev) => {
    const x = s.xmit;
    if (x && targetAlive(s, it) && it.target !== x.sender) addFlag(s, x, it.target!, 'skip', ev);
  },
  rush: (s, it, ev) => {
    const x = s.xmit;
    if (x && targetAlive(s, it) && it.target !== x.sender) addFlag(s, x, it.target!, 'must', ev);
  },
  return: (s, it, ev) => {
    const x = s.xmit;
    if (!x || !x.declared || x.declared.forced) return;
    ev.push({ t: 'cancel', seat: x.declared.seat });
    x.declared = null;
  },
  intercept: (s, it, ev) => intercept(s, it.by, ev, false),

  // ─── 主動技能 ───
  peekXmit: (s, it, ev) => void peek(s, it.by, ev),
  giveDraw: (s, it) => {
    if (!targetAlive(s, it) || !s.players[it.by]!.hand.length) return;
    // 交哪張牌在結算時才選，避免放上堆疊時公開（D-RULE-11）
    push(s, { s: 'draw-n', seat: it.by, n: 2 });
    s.decision = { k: 'give', seat: it.by, to: it.target! };
  },
  skipSelf: (s, it, ev) => {
    const x = s.xmit;
    if (x && it.by !== x.sender) addFlag(s, x, it.by, 'skip', ev);
  },
  idPeek: (s, it, ev) => {
    if (!targetAlive(s, it)) return;
    const t = s.players[it.target!]!;
    t.idKnownBy = union(t.idKnownBy, [it.by]);
    ev.push({ t: 'id-seen', seat: it.by, of: t.seat, identity: { ...t.identity } });
    drawCards(s, t.seat, 1, ev);
  },
  lookHand: (s, it, ev) => {
    if (!targetAlive(s, it)) return;
    const t = s.players[it.target!]!;
    for (const c of t.hand) s.known[c] = union(s.known[c] ?? [t.seat], [it.by]);
    ev.push({ t: 'hand-seen', seat: it.by, of: t.seat, cards: [...t.hand] });
  },
  cleanse: (s, it, ev) => {
    if (it.ref) burnFrom(s, it.by, it.ref, it.by, ev, true);
  },
  recall: (s, it, ev) => {
    const top = s.discard.pop();
    if (!top) return;
    const p = s.players[it.by]!;
    p.hand.push(top);
    // 棄牌堆是公開的，所以所有人都知道這張牌到了誰手上
    s.known[top] = allSeats(s);
    ev.push({ t: 'recall', seat: it.by, card: top });
    if (p.hand.length) s.decision = { k: 'recall-discard', seat: it.by };
  },
  reverse: (s, it, ev) => {
    if (s.xmit) redirect(s, s.xmit, it.target, ev);
  },
  discardVoid: (s, it) => voidTop(s, it),
  adjIntercept: (s, it, ev) => intercept(s, it.by, ev, true),
  trade: (s, it) => {
    if (!targetAlive(s, it) || !s.players[it.by]!.hand.length) return;
    push(s, { s: 'take-random', seat: it.by, from: it.target! });
    s.decision = { k: 'give', seat: it.by, to: it.target! };
  },
  returnRecv: (s, it, ev) => EFFECTS.return!(s, it, ev),
  blockOther: (s, it, ev) => EFFECTS.blockade!(s, it, ev),
  broadcast: (s, _it, ev) => {
    const x = s.xmit;
    if (!x || x.faceUp) return;
    x.faceUp = true;
    delete s.known[x.card];
    ev.push({ t: 'broadcast', card: x.card });
  },
  draw: (s, it, ev) => void drawCards(s, it.by, 1, ev),
  steal: (s, it, ev) => {
    if (targetAlive(s, it)) takeRandom(s, it.by, it.target!, ev);
  },
  burnPay: (s, it, ev) => EFFECTS.burn!(s, it, ev),
};
