import {
  BRISK_POOLS,
  CHARACTERS,
  CLASSIC_TABLES,
  DECKS,
  activeSkill,
  characterDef,
  skillDef,
  type ActiveSkill,
} from '@fogport/content';
import { makeRng, rngStateFromSeed, type SeatId } from '@platform/game-sdk';
import { endGame, knockOut, runCheck } from './check';
import { commitReceive, EFFECTS, takeRandom } from './effects';
import { paramsById } from './params';
import { optionsSchema } from './schema';
import type { Decision, FCmd, FEvent, FState, PState, Step, StackItem } from './types';
import {
  aliveSeats,
  allSeats,
  card,
  charOf,
  drawCards,
  moveCard,
  nextAlive,
  P,
  passiveOn,
  push,
  removeFromHand,
  seatsFrom,
  toDiscard,
  union,
} from './util';

export function setup(rulesetId: string, options: unknown, n: number, seed: Uint8Array): FState {
  const params = paramsById(rulesetId);
  if (!Number.isInteger(n) || n < params.seats.min || n > params.seats.max)
    throw new Error(`${rulesetId}: seat count ${n} out of range`);
  const opts = optionsSchema.parse(options ?? {});
  const rngState = rngStateFromSeed(seed);
  const r = makeRng(rngState);

  const pool = params.key === 'brisk' ? BRISK_POOLS[n]! : CLASSIC_TABLES[n]!;
  const ids = r.shuffle(pool).map((faction, i) => ({ token: `i${i}`, faction }));
  const chars = r.shuffle(CHARACTERS.map((c) => c.id));
  const deck = r.shuffle(DECKS[params.key].map((c) => c.token));

  const players: PState[] = allSeats({ n }).map((seat) => ({
    seat,
    identity: ids[seat]!,
    idKnownBy: [],
    idRevealed: false,
    options: chars.slice(seat * params.pick, (seat + 1) * params.pick),
    character: null,
    pickFaceUp: null,
    faceUp: false,
    charPublic: false,
    hand: [],
    area: [],
    alive: true,
    out: null,
    turnUses: [],
    gameUses: [],
    rejectsThisTurn: 0,
    elimBy: 0,
    missionMet: false,
  }));

  const s: FState = {
    v: 1,
    ruleset: params.key,
    rulesetId,
    options: opts,
    n,
    rng: rngState,
    turn: 0,
    active: 0,
    first: r.int(n),
    deck,
    discard: [],
    players,
    idDiscard: ids.slice(n),
    xmit: null,
    stack: [],
    point: null,
    decision: { k: 'pick', waiting: allSeats({ n }) },
    flow: [],
    known: {},
    seq: 0,
    plays: 0,
    end: null,
  };
  const ev: FEvent[] = [];
  for (const p of players) drawCards(s, p.seat, params.startHand, ev);
  return s;
}

// ─── 主動技能的狀態限制 ───

/** 這個主動技能現在能不能用（不含時機與目標） */
export function skillUsable(
  rulesetKey: 'brisk' | 'classic',
  p: { alive: boolean; character: string | null; faceUp: boolean; turnUses: string[]; gameUses: string[] },
  sk: ActiveSkill,
): boolean {
  if (!p.alive || !p.character) return false;
  if (p.turnUses.includes(sk.id)) return false;
  if (rulesetKey === 'brisk') return sk.brisk === 'covert' ? !p.faceUp : p.faceUp;
  return !(sk.classicLimited && p.gameUses.includes(sk.id));
}

export function ownActive(p: { character: string | null }): ActiveSkill | null {
  return p.character ? activeSkill(characterDef(p.character)) : null;
}

// ─── 放上結算堆疊 ───

function flipForSkill(s: FState, p: PState, sk: ActiveSkill, ev: FEvent[]): void {
  if (s.ruleset === 'brisk') {
    const up = sk.brisk === 'covert';
    p.faceUp = up;
    if (up) p.charPublic = true;
    ev.push({ t: 'flip', seat: p.seat, faceUp: up, character: p.character });
  } else if (!p.faceUp) {
    p.faceUp = true;
    p.charPublic = true;
    ev.push({ t: 'flip', seat: p.seat, faceUp: true, character: p.character });
  }
}

function putOnStack(s: FState, seat: SeatId, cmd: FCmd, response: boolean, ev: FEvent[]): void {
  const p = s.players[seat]!;
  const top = s.stack[s.stack.length - 1];
  if (cmd.t === 'play') {
    removeFromHand(p, cmd.card);
    delete s.known[cmd.card];
    const action = card(cmd.card).action;
    const item: StackItem = {
      id: s.seq++,
      by: seat,
      src: 'card',
      card: cmd.card,
      skill: null,
      effect: action,
      target: cmd.target ?? null,
      ref: cmd.ref ?? null,
      refItem: action === 'void' ? (top?.id ?? null) : null,
      cards: [],
      voided: false,
    };
    s.stack.push(item);
    ev.push({ t: 'play', seat, card: cmd.card, item: item.id, target: item.target, ref: item.ref, response });
    return;
  }
  if (cmd.t !== 'skill') throw new Error(`putOnStack: ${cmd.t}`);
  const sk = skillDef(cmd.skill) as ActiveSkill;
  const cards = cmd.cards ?? [];
  const pays = sk.effect === 'discardVoid' || sk.effect === 'burnPay';
  if (pays) {
    for (const c of cards) {
      removeFromHand(p, c);
      toDiscard(s, c);
      ev.push({ t: 'discard', seat, card: c, reason: 'cost' });
    }
  }
  p.turnUses.push(sk.id);
  if (s.ruleset === 'classic' && sk.classicLimited) p.gameUses.push(sk.id);
  flipForSkill(s, p, sk, ev);
  const item: StackItem = {
    id: s.seq++,
    by: seat,
    src: 'skill',
    card: null,
    skill: sk.id,
    effect: sk.effect,
    target: cmd.target ?? null,
    ref: cmd.ref ?? null,
    refItem: sk.effect === 'discardVoid' ? (top?.id ?? null) : null,
    cards: pays ? [] : cards,
    voided: false,
  };
  s.stack.push(item);
  ev.push({
    t: 'skill',
    seat,
    skill: sk.id,
    item: item.id,
    target: item.target,
    ref: item.ref,
    paid: pays ? cards : [],
    response,
  });
}

// ─── 指令處理 ───

function closeWindow(s: FState, d: Extract<Decision, { k: 'window' }>, ev: FEvent[]): void {
  const dir = d.point !== 'card' && s.xmit && s.xmit.mode !== 'courier' ? s.xmit.dir : 'cw';
  let responder: SeatId | null = null;
  for (const seat of seatsFrom(d.actor, dir, s.n)) {
    const sub = d.subs[seat];
    if (sub && sub.t !== 'pass') {
      responder = seat;
      break;
    }
  }
  s.decision = null;
  ev.push({ t: 'window-closed', id: d.id, responder });
  if (responder !== null) {
    putOnStack(s, responder, d.subs[responder]!, true, ev);
    push(s, { s: 'point', kind: d.point, actor: responder });
  } else {
    s.point = null;
    push(s, { s: 'resolve' });
  }
}

function doReject(s: FState, seat: SeatId, voluntary: boolean, ev: FEvent[]): void {
  const x = s.xmit!;
  const p = s.players[seat]!;
  if (voluntary) {
    p.rejectsThisTurn++;
    if (p.rejectsThisTurn === 1 && passiveOn(p, 'rejectDraw')) drawCards(s, seat, 1, ev);
  }
  if (x.mode === 'courier') x.returned = true;
  push(s, { s: 'move' });
}

export function handle(s: FState, seat: SeatId, cmd: FCmd, ev: FEvent[]): void {
  const d = s.decision!;
  const p = s.players[seat]!;
  switch (d.k) {
    case 'pick': {
      if (cmd.t !== 'pick') break;
      p.character = cmd.character;
      p.pickFaceUp = cmd.faceUp;
      d.waiting = d.waiting.filter((x) => x !== seat);
      ev.push({ t: 'picked', seat, character: cmd.character });
      if (!d.waiting.length) {
        s.decision = null;
        push(s, { s: 'pick-done' });
      }
      return;
    }
    case 'main': {
      s.decision = null;
      if (cmd.t === 'end') return;
      s.plays++;
      push(s, { s: 'main', after: d.after });
      if (cmd.t === 'reveal') {
        p.faceUp = true;
        p.charPublic = true;
        ev.push({ t: 'flip', seat, faceUp: true, character: p.character });
        return;
      }
      putOnStack(s, seat, cmd, false, ev);
      push(s, { s: 'point', kind: 'card', actor: seat });
      return;
    }
    case 'transmit': {
      if (cmd.t !== 'transmit') break;
      const intel = card(cmd.card).intel;
      removeFromHand(p, cmd.card);
      const faceUp = intel.mode === 'open';
      if (faceUp) delete s.known[cmd.card];
      else s.known[cmd.card] = [seat];
      s.xmit = {
        sender: seat,
        origin: seat,
        card: cmd.card,
        mode: intel.mode,
        dir: cmd.dir ?? intel.dir,
        target: intel.mode === 'courier' ? (cmd.target ?? null) : null,
        faceUp,
        candidate: null,
        pos: seat,
        delivered: false,
        returned: false,
        must: [],
        skip: [],
        declared: null,
      };
      ev.push({
        t: 'transmit',
        seat,
        mode: intel.mode,
        dir: s.xmit.dir,
        target: s.xmit.target,
        card: cmd.card,
        fromDeck: false,
      });
      s.decision = null;
      push(s, { s: 'point', kind: 'xmit', actor: seat }, { s: 'move' });
      return;
    }
    case 'receive': {
      s.decision = null;
      if (cmd.t === 'accept') {
        ev.push({ t: 'accept', seat });
        push(s, { s: 'receive', seat, forced: !d.canReject });
      } else {
        ev.push({ t: 'reject', seat });
        doReject(s, seat, true, ev);
      }
      return;
    }
    case 'window': {
      d.subs[seat] = cmd;
      if (d.seats.every((x) => d.subs[x])) closeWindow(s, d, ev);
      return;
    }
    case 'discard': {
      if (cmd.t !== 'discard') break;
      removeFromHand(p, cmd.card);
      toDiscard(s, cmd.card);
      ev.push({ t: 'discard', seat, card: cmd.card, reason: 'limit' });
      s.decision = null;
      push(s, { s: 'discard' });
      return;
    }
    case 'give': {
      if (cmd.t !== 'give') break;
      moveCard(s, seat, d.to, cmd.card, [seat, d.to]);
      ev.push({ t: 'give', from: seat, to: d.to, card: cmd.card });
      s.decision = null;
      return;
    }
    case 'swap': {
      if (cmd.t !== 'swap') break;
      const x = s.xmit!;
      const old = x.card;
      const before = s.known[old] ?? [];
      removeFromHand(p, cmd.card);
      p.hand.push(old);
      x.card = cmd.card;
      x.origin = seat;
      s.known[old] = x.faceUp ? allSeats(s) : union(before, [seat]);
      if (x.faceUp) delete s.known[cmd.card];
      else s.known[cmd.card] = [seat];
      ev.push({ t: 'swap', seat, faceUp: x.faceUp, card: cmd.card, out: old, outTo: s.known[old] ?? [] });
      s.decision = null;
      return;
    }
    case 'heir': {
      if (cmd.t !== 'heir') break;
      for (const c of [...p.hand]) {
        moveCard(s, seat, cmd.target, c, [seat, cmd.target]);
        ev.push({ t: 'give', from: seat, to: cmd.target, card: c });
      }
      s.decision = null;
      return;
    }
    case 'recall-discard': {
      if (cmd.t !== 'discard') break;
      removeFromHand(p, cmd.card);
      toDiscard(s, cmd.card);
      ev.push({ t: 'discard', seat, card: cmd.card, reason: 'recall' });
      s.decision = null;
      return;
    }
  }
  throw new Error(`handle: ${cmd.t} not valid for ${d.k}`);
}

// ─── 流程 ───

function exec(s: FState, step: Step, ev: FEvent[]): void {
  const params = P(s);
  switch (step.s) {
    case 'pick-done': {
      for (const p of s.players) {
        p.faceUp = params.characterHidden === 'choose' ? !!p.pickFaceUp : !characterDef(p.character!).classicHidden;
        p.charPublic = p.faceUp;
        p.pickFaceUp = null;
      }
      ev.push({
        t: 'characters',
        chars: s.players.map((p) => ({ seat: p.seat, character: p.faceUp ? p.character : null, faceUp: p.faceUp })),
      });
      s.active = s.first;
      push(s, { s: 'turn-start' });
      return;
    }
    case 'turn-start': {
      s.turn++;
      if (s.turn > params.turnCap) {
        endGame(s, [], 'cap', ev);
        return;
      }
      for (const p of s.players) {
        p.turnUses = [];
        p.rejectsThisTurn = 0;
      }
      s.plays = 0;
      ev.push({ t: 'turn', seat: s.active, turn: s.turn });
      const steps: Step[] = [{ s: 'turn-check' }, { s: 'draw' }, { s: 'main', after: false }, { s: 'xmit' }];
      if (params.playAfterTransmit) steps.push({ s: 'main', after: true });
      steps.push({ s: 'turn-end' });
      push(s, ...steps);
      return;
    }
    case 'turn-check': {
      const p = s.players[s.active]!;
      const c = charOf(p);
      if (c?.mission === 'hand7' && p.hand.length >= 7 && !p.missionMet) {
        p.missionMet = true;
        if (p.identity.faction === 'drifter') ev.push({ t: 'mission', seat: p.seat });
        push(s, { s: 'check', by: null });
      }
      if (passiveOn(p, 'lowHand') && p.hand.length <= 1) drawCards(s, p.seat, 1, ev);
      return;
    }
    case 'draw':
      drawCards(s, s.active, params.drawPerTurn, ev);
      return;
    case 'main':
      s.decision = { k: 'main', seat: s.active, after: step.after };
      return;
    case 'xmit': {
      const p = s.players[s.active]!;
      if (!p.hand.length) {
        if (params.emptyHand === 'knockout') {
          knockOut(s, p.seat, ev);
          // knockOut 已排入 cleanup；接著重新判定（可能只剩一人），然後中止本回合
          const cleanup = s.flow.pop()!;
          push(s, cleanup, { s: 'check', by: null }, { s: 'abort-turn' });
          return;
        }
        const got = drawCards(s, p.seat, 1, ev);
        if (!got.length) {
          ev.push({ t: 'no-intel', seat: p.seat });
          return;
        }
      }
      s.decision = { k: 'transmit', seat: p.seat };
      return;
    }
    case 'point': {
      s.point = { kind: step.kind, actor: step.actor };
      const id = `w${s.seq++}`;
      s.decision = { k: 'window', id, point: step.kind, actor: step.actor, seats: aliveSeats(s), subs: {} };
      ev.push({ t: 'window', id, point: step.kind });
      return;
    }
    case 'resolve': {
      const item = s.stack.pop();
      if (!item) return;
      if (s.stack.length) push(s, { s: 'resolve' });
      if (item.voided) {
        const owner = s.players[item.by]!;
        if (passiveOn(owner, 'voidedDraw')) drawCards(s, owner.seat, 1, ev);
      } else {
        EFFECTS[item.effect]!(s, item, ev);
      }
      if (item.card) toDiscard(s, item.card);
      ev.push({ t: 'resolve', item: item.id, voided: item.voided });
      return;
    }
    case 'move': {
      const x = s.xmit;
      if (!x) return;
      x.declared = null;
      x.candidate = null;
      const skipped = (seat: SeatId) => x.skip.includes(seat) && !(params.precedence && x.must.includes(seat));
      if (x.mode === 'courier') {
        let cand = x.sender;
        if (!x.returned && !x.delivered && x.target !== null && s.players[x.target]!.alive && !skipped(x.target)) {
          cand = x.target;
          x.delivered = true;
        }
        push(s, { s: 'arrive', seat: cand });
        return;
      }
      let pos = x.pos;
      for (let i = 0; i < s.n; i++) {
        pos = (x.dir === 'cw' ? pos + 1 : pos + s.n - 1) % s.n;
        if (pos === x.sender) break;
        if (s.players[pos]!.alive && !skipped(pos)) break;
      }
      x.pos = pos;
      push(s, { s: 'arrive', seat: pos });
      return;
    }
    case 'arrive': {
      const x = s.xmit;
      if (!x) return;
      x.candidate = step.seat;
      ev.push({ t: 'arrive', seat: step.seat });
      if (step.seat === x.sender) {
        push(s, { s: 'receive', seat: step.seat, forced: true });
        return;
      }
      if (params.arrivalWindow) push(s, { s: 'point', kind: 'arrive', actor: step.seat }, { s: 'decide', seat: step.seat });
      else push(s, { s: 'decide', seat: step.seat });
      return;
    }
    case 'decide': {
      const x = s.xmit;
      if (!x || x.candidate !== step.seat || x.declared) return;
      const sender = s.players[x.sender]!;
      const locked = x.mode === 'courier' && step.seat === x.target && passiveOn(sender, 'courierLock');
      const canReject = !x.must.includes(step.seat) && !locked;
      s.decision = { k: 'receive', seat: step.seat, canReject };
      return;
    }
    case 'receive': {
      const x = s.xmit;
      if (!x) return;
      x.declared = { seat: step.seat, forced: step.forced };
      ev.push({ t: 'declare', seat: step.seat, forced: step.forced });
      push(s, { s: 'point', kind: 'recv', actor: step.seat }, { s: 'commit' });
      return;
    }
    case 'commit': {
      const x = s.xmit;
      if (!x) return;
      if (!x.declared) {
        // 被「退件」取消：視為拒收（D-RULE-07：不觸發拒收類被動技能）
        doReject(s, x.candidate!, false, ev);
        return;
      }
      commitReceive(s, x.declared.seat, ev);
      return;
    }
    case 'after-receive': {
      const p = s.players[step.seat]!;
      const cls = card(step.card).intel.classes;
      if (passiveOn(p, 'forgeryDraw') && cls.includes('forgery')) drawCards(s, p.seat, 2, ev);
      if (passiveOn(p, 'openDraw') && step.mode === 'open') drawCards(s, p.seat, 1, ev);
      if (passiveOn(p, 'compoundDraw') && cls.length > 1) drawCards(s, p.seat, 1, ev);
      return;
    }
    case 'check':
      runCheck(s, step.by, ev);
      return;
    case 'cleanup': {
      const p = s.players[step.seat]!;
      if (step.phase === 0) {
        const heirs = aliveSeats(s).filter((x) => x !== p.seat);
        push(s, { s: 'cleanup', seat: p.seat, phase: 1 });
        // 出局時觸發的技能（尾聲、燈號）：人物已在出局時翻開
        if (p.faceUp && p.hand.length && heirs.length) {
          const c = charOf(p);
          if (c?.skills.some((k) => k.kind === 'passive' && k.effect === 'legacy')) s.decision = { k: 'heir', seat: p.seat };
        }
        return;
      }
      for (const c of [...p.hand]) {
        removeFromHand(p, c);
        toDiscard(s, c);
        ev.push({ t: 'discard', seat: p.seat, card: c, reason: 'elim' });
      }
      if (params.elimDiscardArea) {
        for (const e of [...p.area]) {
          toDiscard(s, e.card);
          ev.push({ t: 'discard', seat: p.seat, card: e.card, reason: 'elim' });
        }
        p.area = [];
      }
      return;
    }
    case 'draw-n':
      if (s.players[step.seat]!.alive) drawCards(s, step.seat, step.n, ev);
      return;
    case 'take-random':
      if (s.players[step.seat]!.alive && s.players[step.from]!.alive) takeRandom(s, step.seat, step.from, ev);
      return;
    case 'mourn': {
      const p = s.players[step.seat]!;
      if (passiveOn(p, 'mourn')) drawCards(s, p.seat, 2, ev);
      return;
    }
    case 'abort-turn': {
      for (const it of s.stack) if (it.card) toDiscard(s, it.card);
      s.stack = [];
      s.point = null;
      if (s.xmit) {
        toDiscard(s, s.xmit.card);
        s.xmit = null;
      }
      s.decision = null;
      s.flow = [{ s: 'next-turn' }];
      return;
    }
    case 'turn-end':
      push(s, ...(params.handLimit !== null ? ([{ s: 'discard' }, { s: 'next-turn' }] as Step[]) : [{ s: 'next-turn' } as Step]));
      return;
    case 'discard': {
      const p = s.players[s.active]!;
      if (params.handLimit !== null && p.alive && p.hand.length > params.handLimit) s.decision = { k: 'discard', seat: p.seat };
      return;
    }
    case 'next-turn':
      s.active = nextAlive(s, s.active, 'cw');
      push(s, { s: 'turn-start' });
      return;
  }
}

/** 一直執行到需要玩家決策或對局結束 */
export function run(s: FState, ev: FEvent[]): void {
  let guard = 0;
  while (!s.decision && !s.end) {
    const step = s.flow.pop();
    if (!step) throw new Error('flow exhausted without decision');
    exec(s, step, ev);
    if (++guard > 100_000) throw new Error('run: runaway flow');
  }
}
