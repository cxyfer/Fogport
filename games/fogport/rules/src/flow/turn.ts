import { ask } from '../choice';
import { endGame } from '../check';
import { mkTrig } from '../events';
import { drawAlts, drawCountFor } from '../mods';
import { returnBorrowed } from '../prim/borrow';
import type { Act, FEvent, FState, Step } from '../types';
import { drawCards, nextAlive, P, push, removeFromHand, retireCard, toDiscard } from '../util';

// 回合流程：回合開始 → 抽牌 → 出牌 ⇄ 傳遞 → 回合結束（輕快：棄到手牌上限）→ 下一位。
// 回合階段的觸發點（turnStart、afterDraw、turnEnd）由這裡 emit，技能只訂閱。

const emitStep = (id: Parameters<typeof mkTrig>[0], seat: number): Step => ({ s: 'emit', trig: mkTrig(id, { seat }) });

export function execTurnStart(s: FState, ev: FEvent[]): void {
  const params = P(s);
  s.turn++;
  if (s.turn > params.turnCap) {
    endGame(s, [], 'cap', ev);
    return;
  }
  for (const p of s.players) {
    p.turnUses = {};
    p.pointUses = [];
    p.rejectsThisTurn = 0;
    p.turnFlags = [];
    p.gainedThisTurn = [];
  }
  s.plays = 0;
  s.xmitLeft = 1;
  s.xmitNth = 0;
  s.xmitConstraint = null;
  s.turnLocks = [];
  s.turnEndStarted = false;
  ev.push({ t: 'turn', seat: s.active, turn: s.turn });
  const steps: Step[] = [emitStep('turnStart', s.active), { s: 'draw', stage: 0 }, emitStep('afterDraw', s.active), { s: 'main', after: false }, { s: 'xmit' }];
  if (params.playAfterTransmit) steps.push({ s: 'main', after: true });
  steps.push({ s: 'turn-end' });
  push(s, ...steps);
}

const coreAct = (seat: number): Act => ({
  by: seat,
  src: 'skill',
  effect: '',
  card: null,
  as: null,
  from: null,
  skill: null,
  targets: [],
  ref: null,
  cards: [],
  data: {},
});

/**
 * 抽牌階段：先 emit drawPhase（修飾技的抽牌階段效果，stage 0），再抽牌（stage 1）。
 * 有替代方式（drawPhase 修飾器）時先問回合玩家；張數由 drawCount 修飾器串接
 */
export function execDraw(s: FState, ev: FEvent[], stage: 0 | 1 = 1): void {
  const seat = s.active;
  const p = s.players[seat]!;
  if (!p.alive || p.turnFlags.includes('skipDraw')) return;
  if (stage === 0) {
    push(s, { s: 'emit', trig: mkTrig('drawPhase', { seat }) }, { s: 'draw' });
    return;
  }
  const alts = drawAlts(s, seat);
  if (alts.length && !p.turnFlags.some((f) => f.startsWith('drawAlt:'))) {
    ask(
      s,
      seat,
      { q: 'option', options: ['std', ...alts.map((a) => a.id)], label: 'drawMode' },
      { s: 'fx', impl: 'core:draw', act: coreAct(seat), phase: 1, data: null, answer: null, itemId: null, trig: null },
    );
    return;
  }
  drawCards(s, seat, drawCountFor(s, seat, P(s).drawPerTurn), ev);
}

/** 核心自己的 fx（抽牌方式的回答） */
export function execCoreFx(s: FState, step: Extract<Step, { s: 'fx' }>): void {
  if (step.impl === 'core:draw') {
    const choice = String(step.answer?.[0] ?? 'std');
    s.players[s.active]!.turnFlags.push(`drawAlt:${choice}`);
    push(s, { s: 'draw' });
  }
}

export function execTurnEnd(s: FState): void {
  const params = P(s);
  push(s, ...(params.handLimit !== null ? ([{ s: 'discard' }] as Step[]) : []), emitStep('turnEnd', s.active), { s: 'next-turn' });
}

export function execDiscardLimit(s: FState): void {
  const params = P(s);
  const p = s.players[s.active]!;
  if (params.handLimit !== null && p.alive && p.hand.length > params.handLimit) s.decision = { k: 'discard', seat: p.seat };
}

export function execNextTurn(s: FState): void {
  returnBorrowed(s);
  s.active = nextAlive(s, s.active, 'cw');
  push(s, { s: 'turn-start' });
}

/** 出局者（或被淘汰、輸掉遊戲者）的清理：棄手牌；經典也棄情報區（D-RULE-07） */
export function execCleanup(s: FState, seat: number, ev: FEvent[]): void {
  const p = s.players[seat]!;
  for (const c of [...p.hand]) {
    removeFromHand(p, c);
    toDiscard(s, c);
    ev.push({ t: 'discard', seat, card: c, reason: 'elim' });
  }
  if (P(s).elimDiscardArea) {
    for (const e of [...p.area]) {
      toDiscard(s, e.card);
      ev.push({ t: 'discard', seat, card: e.card, reason: 'elim' });
    }
    p.area = [];
  }
}

/**
 * D-RULE-14：行動者在自己回合出局，本回合立刻中止：堆疊上的牌與傳遞中的情報棄掉，換下一位。
 * 仍然 emit 一次 turnEnd（B12：其他座位的回合結束效果照常；行動者本人已出局，不參與）
 */
export function execAbortTurn(s: FState, ev: FEvent[]): void {
  for (const it of s.stack) retireCard(s, it, ev);
  s.stack = [];
  s.point = null;
  if (s.xmit) {
    toDiscard(s, s.xmit.card);
    s.xmit = null;
  }
  s.decision = null;
  // 回合結束的觸發已經開始結算：保留流程中尚未執行的部分（其他座位的 turnEnd 觸發），不重送
  if (s.turnEndStarted) return;
  // 巢狀出局（出局觸發又造成出局）時，外層管線還沒跑完：中止回合只丟掉本回合的普通步驟，
  // 保留所有與出局／勝負有關的待辦（其他座位已成立的出局、清理、判定），跑完才 turnEnd、換下一位。
  // 流程是 LIFO：待辦放在陣列尾端先執行，turnEnd 次之，next-turn 最後
  const keep = s.flow.filter(afterAbort);
  s.flow = [{ s: 'next-turn' }, emitStep('turnEnd', s.active), ...keep];
}

/** 中止回合後仍要跑完的待辦：出局／勝負管線與其收尾步驟 */
function afterAbort(st: Step): boolean {
  if (st.s === 'elim-pipe' || st.s === 'win-pipe' || st.s === 'check' || st.s === 'cleanup') return true;
  if (st.s === 'emit' || st.s === 'offer') return isElimTrig(st.trig.id);
  // 出局事件已排入的訂閱（trigRun）也要跑完，否則外層其他座位的出局掛鉤會被丟掉
  if (st.s === 'trigRun') return isElimTrig(st.trig.id);
  return false;
}

function isElimTrig(id: string): boolean {
  return id === 'beforeElim' || id === 'elimPreReveal' || id === 'eliminated';
}

/** 手牌數變成 0 的事件：每個座位歸零時只通知一次，補牌後才重新武裝 */
export function scanHandEmpty(s: FState): void {
  if (s.turn === 0) return;
  for (const p of s.players) {
    if (!p.alive) continue;
    if (p.hand.length > 0) p.handEmptied = false;
    else if (!p.handEmptied) {
      p.handEmptied = true;
      push(s, { s: 'emit', trig: mkTrig('handEmpty', { seat: p.seat }) });
    }
  }
}
