import { BRISK_POOLS, CHARACTERS, CLASSIC_TABLES, DECKS, characterDef } from '@fogport/content';
import { makeRng, rngStateFromSeed, type SeatInit, type SeatId } from '@platform/game-sdk';
import { execElimPipe, execWinPipe, handClaimDue, runCheck } from './check';
import { attachAnswer } from './choice';
import { emit, mkTrig } from './events';
import { closeOffer, closeWindow, execFx, execOffer, execResolve, execTrigRun, startAct } from './flow/stack';
import { execAbortTurn, execCleanup, execCoreFx, execDiscardLimit, execDraw, execNextTurn, execTurnEnd, execTurnStart, scanHandEmpty } from './flow/turn';
import { doReject, execArrive, execBack, execCommit, execDecide, execMove, execReceive, execXmit, handleReceiveAct, handleTransmit } from './flow/xmit';
import { paramsById } from './params';
import { discardCards } from './prim/hand';
import { optionsSchema } from './schema';
import type { FCmd, FEvent, FState, Gender, PState, Step } from './types';
import { aliveSeats, allSeats, drawCards, P, push, removeFromHand, seatsFrom, toDiscard } from './util';

// 核心引擎：setup、handle（把指令寫進 state）、run（一路 pop 流程步驟，直到出現 decision 或對局結束）。
// 這個檔案不出現任何技能 id、效果名或牌名；所有技能與牌的行為由註冊表提供（ENGINE_DESIGN §1、§5.3）。

function seatGender(seats: SeatInit[] | undefined, seat: SeatId): Gender | null {
  const gender = seats?.[seat]?.attributes?.gender;
  return gender === 'male' || gender === 'female' ? gender : null;
}

export function setup(rulesetId: string, options: unknown, n: number, seed: Uint8Array, seats?: SeatInit[]): FState {
  const params = paramsById(rulesetId);
  if (!Number.isInteger(n) || n < params.seats.min || n > params.seats.max)
    throw new Error(`${rulesetId}: seat count ${n} out of range`);
  const opts = optionsSchema.parse(options ?? {});
  const rngState = rngStateFromSeed(seed);
  const r = makeRng(rngState);

  const pool = params.key === 'brisk' ? BRISK_POOLS[n]! : CLASSIC_TABLES[n]!;
  const ids = r.shuffle(pool).map((faction, i) => ({ token: `i${i}`, faction }));
  const chars = r.shuffle(CHARACTERS.map((c) => c.id as string));
  const deck = r.shuffle(DECKS[params.key].map((c) => c.token));

  const players: PState[] = allSeats({ n }).map((seat) => ({
    seat,
    identity: ids[seat]!,
    origIdentity: null,
    idTakenBy: null,
    idKnownBy: [],
    idRevealed: false,
    idRevealUsed: false,
    options: chars.slice(seat * params.pick, (seat + 1) * params.pick),
    character: null,
    pickFaceUp: null,
    faceUp: false,
    charPublic: false,
    gender: seatGender(seats, seat),
    hand: [],
    area: [],
    alive: true,
    out: null,
    handEmptied: false,
    turnUses: {},
    gameUses: [],
    pointUses: [],
    rejectsThisTurn: 0,
    bond: null,
    borrowed: null,
    lent: null,
    extraMission: null,
    turnFlags: [],
    gainedThisTurn: [],
  }));

  const s: FState = {
    v: 2,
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
    exile: [],
    looks: [],
    elims: [],
    rescues: [],
    claims: [],
    trigSeq: 0,
    xmitLeft: 1,
    xmitConstraint: null,
    turnLocks: [],
    xmitSeq: 0,
    xmitNth: 0,
    turnEndStarted: false,
  };
  const ev: FEvent[] = [];
  for (const p of players) drawCards(s, p.seat, params.startHand, ev);
  return s;
}

// ─── 指令處理 ───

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
      if (cmd.t !== 'play' && cmd.t !== 'skill') break;
      const point: Step = { s: 'point', kind: 'card', actor: seat };
      startAct(s, seat, cmd, false, null, { stacked: [point], direct: [] }, ev);
      return;
    }
    case 'transmit': {
      if (cmd.t !== 'transmit') break;
      handleTransmit(s, seat, cmd, ev);
      return;
    }
    case 'receive': {
      if (cmd.t === 'play' || cmd.t === 'skill') {
        handleReceiveAct(s, seat, cmd, ev);
        return;
      }
      s.decision = null;
      if (cmd.t === 'accept') {
        ev.push({ t: 'accept', seat });
        push(s, { s: 'receive', seat, forced: !d.canReject });
      } else {
        ev.push({ t: 'reject', seat });
        doReject(s, seat, true);
      }
      return;
    }
    case 'window': {
      d.subs[seat] = cmd;
      if (d.seats.every((x) => d.subs[x])) {
        const dir = d.point !== 'card' && s.xmit && s.xmit.mode !== 'courier' ? s.xmit.dir : 'cw';
        closeWindow(s, d, seatsFrom(d.actor, dir, s.n), ev);
      }
      return;
    }
    case 'offer': {
      d.subs[seat] = cmd;
      if (d.seats.every((x) => d.subs[x])) closeOffer(s, d, ev);
      return;
    }
    case 'choose':
    case 'setup': {
      if (cmd.t !== 'choose') break;
      s.decision = null;
      push(s, attachAnswer(d.then, cmd.pick));
      return;
    }
    case 'discard': {
      if (cmd.t !== 'discard') break;
      s.decision = null;
      push(s, { s: 'discard' });
      // 棄牌觸發（discarded）在下一次棄牌決策之前結算
      discardCards(s, seat, [cmd.card], 'limit', ev);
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
        // 測試接縫：kit 可以讓座位沒有人物（character=null）；正式對局不會出現
        if (!p.character) {
          p.faceUp = false;
          p.charPublic = false;
          p.pickFaceUp = null;
          continue;
        }
        const fixed = characterDef(p.character).briskForm === 'fixed';
        p.faceUp = params.characterHidden === 'choose' ? fixed || !!p.pickFaceUp : !characterDef(p.character).classicHidden;
        p.charPublic = p.faceUp;
        p.pickFaceUp = null;
      }
      ev.push({
        t: 'characters',
        chars: s.players.map((p) => ({ seat: p.seat, character: p.faceUp ? p.character : null, faceUp: p.faceUp })),
      });
      s.active = s.first;
      push(s, { s: 'emit', trig: mkTrig('gameStart') }, { s: 'turn-start' });
      return;
    }
    case 'turn-start':
      return execTurnStart(s, ev);
    case 'draw':
      return execDraw(s, ev, step.stage === 0 ? 0 : 1);
    case 'main':
      s.decision = { k: 'main', seat: s.active, after: step.after };
      return;
    case 'xmit':
      return execXmit(s, step, ev);
    case 'point': {
      // 時間點編號：新的時間點配發新號，重開窗口沿用（B11）
      const seq = step.seq ?? ++s.trigSeq;
      s.point = { kind: step.kind, actor: step.actor, seq };
      const id = `w${s.seq++}`;
      s.decision = { k: 'window', id, point: step.kind, actor: step.actor, seq, seats: aliveSeats(s), subs: {} };
      ev.push({ t: 'window', id, point: step.kind });
      return;
    }
    case 'resolve':
      return execResolve(s, ev);
    case 'move':
      return execMove(s);
    case 'arrive':
      return execArrive(s, step, ev);
    case 'decide':
      return execDecide(s, step);
    case 'receive':
      return execReceive(s, step, ev);
    case 'commit':
      return execCommit(s, step, ev);
    case 'back':
      return execBack(s, step);
    case 'check':
      return runCheck(s, step.by, step.cause, ev, { claimsOnly: !!step.claimsOnly, force: step.force });
    case 'elim-pipe':
      return execElimPipe(s, step, ev);
    case 'win-pipe':
      return execWinPipe(s, step, ev);
    case 'cleanup':
      return execCleanup(s, step.seat, ev);
    case 'abort-turn':
      return execAbortTurn(s, ev);
    case 'turn-end':
      return execTurnEnd(s);
    case 'discard':
      return execDiscardLimit(s);
    case 'next-turn':
      return execNextTurn(s);
    case 'emit':
      return emit(s, step.trig);
    case 'offer':
      return execOffer(s, step, ev);
    case 'trigRun':
      return execTrigRun(s, step, ev);
    case 'fx':
      if (step.impl.startsWith('core:')) return execCoreFx(s, step);
      return execFx(s, step, ev);
  }
}

/** 安全邊界：會等玩家決策（或結束回合）的步驟。手牌任務的勝利判定排在這些步驟之前（A3） */
const BOUNDARY = new Set<Step['s']>(['main', 'xmit', 'point', 'offer', 'decide', 'discard', 'turn-end', 'back']);

/** 一直執行到需要玩家決策或對局結束 */
export function run(s: FState, ev: FEvent[]): void {
  let guard = 0;
  while (!s.decision && !s.end) {
    scanHandEmpty(s);
    const step = s.flow.pop();
    if (!step) throw new Error('flow exhausted without decision');
    if (BOUNDARY.has(step.s) && handClaimDue(s)) {
      s.flow.push(step);
      push(s, { s: 'check', by: null, cause: null, claimsOnly: true });
      continue;
    }
    exec(s, step, ev);
    if (++guard > 100_000) throw new Error('run: runaway flow');
  }
}
