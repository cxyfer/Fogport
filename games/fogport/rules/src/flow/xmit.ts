import type { SeatId } from '@platform/game-sdk';
import { cardDef } from '@fogport/content';
import { knockOut } from '../check';
import { emit, intelEffectStep, mkTrig } from '../events';
import type { FCmd, FEvent, FState, Step, Xmit } from '../types';
import { drawCards, P, push, removeFromHand, toDiscard } from '../util';
import { triggersBeforeCheck } from '../mods';
import { startAct } from './stack';

// 傳遞狀態機：傳出 → 移動 → 抵達 → 決定 → 接收宣告 → 收下成立。ENGINE_DESIGN §1.8、§3 #6／#7。

type TransmitCmd = Extract<FCmd, { t: 'transmit' }>;

/** 玩家宣告傳出一張情報 */
export function handleTransmit(s: FState, seat: SeatId, cmd: TransmitCmd, ev: FEvent[]): void {
  const p = s.players[seat]!;
  const intel = cardDef(cmd.card).intel;
  removeFromHand(p, cmd.card);
  const mode = cmd.mode ?? intel.mode;
  const faceUp = mode === 'open';
  if (faceUp) delete s.known[cmd.card];
  else s.known[cmd.card] = [seat];
  const x: Xmit = {
    id: ++s.xmitSeq,
    sender: seat,
    origin: seat,
    card: cmd.card,
    mode,
    dir: cmd.dir ?? intel.dir,
    target: mode === 'courier' ? (cmd.target ?? null) : null,
    faceUp,
    candidate: null,
    pos: seat,
    delivered: false,
    returned: false,
    must: [...s.turnLocks],
    skip: [],
    forcedBy: [],
    declared: null,
    diverted: null,
    resumeAt: null,
    immune: [],
    nth: ++s.xmitNth,
  };
  s.xmit = x;
  s.xmitConstraint = null;
  ev.push({ t: 'transmit', seat, mode, dir: x.dir, target: x.target, card: cmd.card, fromDeck: false });
  s.decision = null;
  // 傳出宣告的觸發的卡面：暗傳尚未公開，所以事件只帶座位
  const trig = mkTrig('transmitted', { seat, by: seat, sender: seat, origin: seat, card: faceUp ? cmd.card : null, cls: faceUp ? intel.classes : [] });
  push(s, { s: 'emit', trig }, { s: 'point', kind: 'xmit', actor: seat }, { s: 'move' });
}

/** 沒有手牌可傳（D-RULE-17、R-ELIM-03）：回傳 true＝可以繼續選牌 */
function handReady(s: FState, seat: SeatId, ev: FEvent[]): boolean {
  const p = s.players[seat]!;
  if (p.hand.length) return true;
  if (s.xmitNth > 0) return false; // 第二次起無牌就跳過，不會被淘汰
  if (P(s).emptyHand === 'knockout') {
    knockOut(s, seat, ev);
    s.flow = [];
    push(s, { s: 'cleanup', seat }, { s: 'check', by: null, cause: null }, { s: 'abort-turn' });
    return false;
  }
  if (!drawCards(s, seat, 1, ev).length) {
    ev.push({ t: 'no-intel', seat });
    return false;
  }
  return true;
}

/**
 * 傳遞階段：沒有手牌的處理，然後問回合玩家要傳哪張。
 * 輕快先 emit preXmit 並開「選牌之前」的回應點（K1，委託在這裡限制顏色），之後才選牌（stage 1）
 */
export function execXmit(s: FState, step: Extract<Step, { s: 'xmit' }>, ev: FEvent[]): void {
  const p = s.players[s.active]!;
  if (step.stage === 1) {
    if (!p.alive || !handReady(s, p.seat, ev)) return;
    s.decision = { k: 'transmit', seat: p.seat };
    return;
  }
  if (s.xmitLeft <= 0) return;
  if (!p.alive) return;
  s.xmitLeft--;
  // 額外傳出（c13.b2）：這次傳遞全部結束後再回來看一次
  push(s, { s: 'xmit' });
  if (!handReady(s, p.seat, ev)) return;
  if (P(s).preXmitPoint) {
    push(s, { s: 'emit', trig: mkTrig('preXmit', { seat: p.seat }) }, { s: 'point', kind: 'preXmit', actor: p.seat }, { s: 'xmit', stage: 1 });
    return;
  }
  s.decision = { k: 'transmit', seat: p.seat };
}

export function execMove(s: FState): void {
  const x = s.xmit;
  if (!x) return;
  const params = P(s);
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
}

export function execArrive(s: FState, step: Extract<Step, { s: 'arrive' }>, ev: FEvent[]): void {
  const x = s.xmit;
  if (!x) return;
  x.candidate = step.seat;
  ev.push({ t: 'arrive', seat: step.seat });
  if (step.seat === x.sender) {
    // 繞回傳出者（或專遞退回）：傳出者必須收下。輕快先開 back 窗口（A3），經典直接進入接收
    if (P(s).arrivalWindow === 'candidate') push(s, { s: 'back', stage: 0, xmitId: x.id });
    else push(s, { s: 'receive', seat: step.seat, forced: true });
    return;
  }
  const arrived = { s: 'emit', trig: mkTrig('arrived', { seat: step.seat, sender: x.sender, origin: x.origin, card: x.faceUp ? x.card : null }) } as const;
  if (P(s).arrivalWindow === 'all') push(s, arrived, { s: 'point', kind: 'arrive', actor: step.seat }, { s: 'decide', seat: step.seat });
  else push(s, arrived, { s: 'decide', seat: step.seat });
}

/** 輕快的 back 窗口：傳出者被迫收下之前，所有存活玩家可以回應；若情報被換單重新傳遞，就不再強制收下 */
export function execBack(s: FState, step: Extract<Step, { s: 'back' }>): void {
  const x = s.xmit;
  if (!x) return;
  if (step.stage === 0) {
    push(s, { s: 'back', stage: 1, xmitId: x.id });
    push(s, { s: 'point', kind: 'back', actor: x.sender });
    emit(s, mkTrig('backToSender', { seat: x.sender, sender: x.sender, origin: x.origin }));
    return;
  }
  // 被換單重新傳遞（Xmit.id 改變）：restartXmit 已經作廢舊步驟並重新開始，不再強制收下
  if (x.id !== step.xmitId) return;
  x.candidate = x.sender;
  push(s, { s: 'receive', seat: x.sender, forced: true });
}

/**
 * 候選者（或已宣告收下的人）在回應期間離場（出局、輸掉遊戲，A5）：視為非自願拒收，依傳遞方式續傳；
 * 離場的是傳出者（繞回或退回時）就沒有人能收下，情報進棄牌堆
 */
function dropGone(s: FState, seat: SeatId): void {
  const x = s.xmit!;
  x.declared = null;
  if (seat === x.sender) {
    toDiscard(s, x.card);
    s.xmit = null;
    return;
  }
  doReject(s, seat, false);
}

const gone = (s: FState, seat: SeatId) => !s.players[seat]!.alive;

export function execDecide(s: FState, step: Extract<Step, { s: 'decide' }>): void {
  const x = s.xmit;
  if (!x || x.candidate !== step.seat || x.declared) return;
  if (gone(s, step.seat)) return dropGone(s, step.seat);
  const canReject = !x.must.includes(step.seat) && !x.forcedBy.some((f) => f.seat === step.seat);
  s.decision = { k: 'receive', seat: step.seat, canReject, seq: step.seq ?? ++s.trigSeq };
}

export function execReceive(s: FState, step: Extract<Step, { s: 'receive' }>, ev: FEvent[]): void {
  const x = s.xmit;
  if (!x) return;
  if (gone(s, step.seat)) return dropGone(s, step.seat);
  x.declared = { seat: step.seat, forced: step.forced };
  ev.push({ t: 'declare', seat: step.seat, forced: step.forced });
  push(s, { s: 'point', kind: 'recv', actor: step.seat }, { s: 'commit', stage: 0 });
}

/** 收下成立：情報面朝上進入情報區，接著判定勝負（R-XMIT-05、R-WIN-01）並觸發收下類技能 */
function commitReceive(s: FState, seat: SeatId, ev: FEvent[]): void {
  const x = s.xmit!;
  const cls = cardDef(x.card).intel.classes;
  s.players[seat]!.area.push({
    card: x.card,
    mode: x.mode,
    origin: x.origin,
    sender: x.sender,
    via: 'xmit',
    cause: { kind: 'intel', seat: x.origin, id: null },
    turn: s.turn,
  });
  if (cls.includes('forgery')) s.players[seat]!.gainedThisTurn.push(x.card);
  delete s.known[x.card];
  s.xmit = null;
  ev.push({ t: 'received', seat, card: x.card, origin: x.origin, sender: x.sender, mode: x.mode });
  // 攔截（divert）後收下：觸發帶 interceptedBy（c04.k3）
  const extra = x.diverted !== null ? { interceptedBy: x.diverted } : undefined;
  const received: Step = {
    s: 'emit',
    trig: mkTrig('received', { seat, card: x.card, cards: [x.card], sender: x.sender, origin: x.origin, by: x.origin, via: 'xmit', cls, extra }),
  };
  const gained: Step = { s: 'emit', trig: mkTrig('gained', { seat, by: x.origin, card: x.card, cards: [x.card], via: 'xmit', cls, extra }) };
  const check: Step = { s: 'check', by: x.origin, cause: { kind: 'intel', seat: x.origin, id: null } };
  // 收下當情報的牌效果（布告）：判定之後
  const intel = intelEffectStep(seat, x.card);
  const after = intel ? [intel] : [];
  if (triggersBeforeCheck(s, seat)) push(s, received, gained, check, ...after);
  else push(s, check, ...after, received, gained);
}

export function doReject(s: FState, seat: SeatId, voluntary: boolean): void {
  const x = s.xmit!;
  const p = s.players[seat]!;
  if (voluntary) p.rejectsThisTurn++;
  if (x.mode === 'courier') x.returned = true;
  push(s, { s: 'move' });
}

export function execCommit(s: FState, step: Extract<Step, { s: 'commit' }>, ev: FEvent[]): void {
  const x = s.xmit;
  if (!x) return;
  if (!x.declared) {
    // 被「退件」取消：視為拒收（D-RULE-08：不算自願拒收）；重新傳遞後 candidate 為 null，由 restartXmit 的 move 接手
    if (x.candidate !== null) doReject(s, x.candidate, false);
    return;
  }
  // 宣告收下的人在接收回應點或取代收下的觸發中離場：不能收下（A5）
  if (gone(s, x.declared.seat)) return dropGone(s, x.declared.seat);
  if (step.stage === 0) {
    // 收下即將成立：情報在此刻翻開（R-XMIT-05），可被取代（receiving）；取代後的最終收下者以 declared 為準
    x.faceUp = true;
    delete s.known[x.card];
    push(s, { s: 'commit', stage: 1 });
    emit(s, mkTrig('receiving', { seat: x.declared.seat, card: x.card, cards: [x.card], sender: x.sender, origin: x.origin, via: 'xmit', cls: cardDef(x.card).intel.classes }));
    return;
  }
  commitReceive(s, x.declared.seat, ev);
}

/** 輕快：候選者在接收決策中使用牌或技能（抵達時機）；用完回到同一個決策 */
export function handleReceiveAct(s: FState, seat: SeatId, cmd: Extract<FCmd, { t: 'play' | 'skill' }>, ev: FEvent[]): void {
  const d = s.decision;
  const seq = d?.k === 'receive' ? d.seq : null;
  s.decision = null;
  // 回到同一個抵達時間點的接收決策（K5：同一時間點不可重複）
  const decide: Step = seq !== null ? { s: 'decide', seat, seq } : { s: 'decide', seat };
  const card: Step = { s: 'point', kind: 'card', actor: seat };
  startAct(s, seat, cmd, false, seq, { stacked: [card, decide], direct: [decide] }, ev);
}

