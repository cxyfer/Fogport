import { characterDef, missionOf, type MissionSpec } from '@fogport/content';
import type { Outcome, SeatId } from '@platform/game-sdk';
import { ask } from './choice';
import { mkTrig, orderSeats } from './events';
import { MISSION_IMPLS, missionClaimReason, ownMission } from './missions';
import { coWinCandidates, elimSuppressed, hideIdentityOnElim, winBeforeElim } from './mods';
import { loseGame } from './prim/lose';
import { markRescued, wasRescued } from './prim/rescue';
import type { CauseRef, Claim, EndState, FEvent, FState, PState, Step } from './types';
import { aliveSeats, counts, P, push } from './util';

// 勝負與出局：出局管線（救援 → 抗出局 → 換身分 → 出局紀錄 → 出局觸發 → 清理）與輸贏管線
// （收集宣告 → 任務掛鉤 → 游離者優先 → 共同獲勝者 → 結束）。ENGINE_DESIGN §2.8、§6.4。

export function buildOutcome(s: FState, winners: SeatId[], reason: EndState['reason']): Outcome {
  const stats: Outcome['stats'] = {};
  for (const p of s.players) {
    const k = counts(p.area);
    stats[p.seat] = {
      faction: p.identity.faction,
      character: p.character ?? '',
      eliminated: p.out === 'eliminated' || p.out === 'knocked-out' ? 1 : 0,
      intel: k.total,
      forgery: k.forgery,
    };
  }
  return {
    seats: s.players.map((p) => ({
      seat: p.seat,
      // 輸掉遊戲（lost）的人一律判輸，即使隊伍贏了
      result: reason === 'cap' ? 'draw' : winners.includes(p.seat) && p.out !== 'lost' ? 'win' : 'loss',
      team: p.identity.faction === 'drifter' ? `drifter:${p.seat}` : p.identity.faction,
    })),
    stats,
    summaryKey: `fogport.end.${reason}`,
  };
}

export function endGame(s: FState, winners: SeatId[], reason: EndState['reason'], ev: FEvent[]): void {
  const sorted = [...new Set(winners)].sort((a, b) => a - b);
  s.end = { outcome: buildOutcome(s, sorted, reason), reason, winners: sorted };
  s.decision = null;
  s.flow = [];
  ev.push({ t: 'end', reason, winners: sorted });
}

function revealPlayer(p: PState): void {
  p.idRevealed = true;
  if (p.character) {
    p.faceUp = true;
    p.charPublic = true;
  }
}

/** 經典：無牌可傳被淘汰。不算出局，不觸發出局技能，也不影響同陣營的勝負（R-ELIM-03） */
export function knockOut(s: FState, seat: SeatId, ev: FEvent[]): void {
  const p = s.players[seat]!;
  p.alive = false;
  p.out = 'knocked-out';
  revealPlayer(p);
  ev.push({ t: 'knocked-out', seat, identity: { ...p.identity }, character: p.character });
}

// ─── 宣告收集 ───

/**
 * stage 0：收集基本宣告。組織（每位集滿 3 張的存活成員各一筆，全隊同勝）、游離者任務、輕快的真情報、額外任務。
 * 同隊多人同時達成時每人各宣告一次（A11：任務掛鉤需要知道所有宣告者，例如性別條件）
 */
export function collectClaims(s: FState): Claim[] {
  const params = P(s);
  const claims: Claim[] = [];
  for (const f of ['tide', 'amber'] as const) {
    const members = s.players.filter((p) => p.identity.faction === f);
    // R-WIN-02：全隊獲勝，已出局的成員也算
    for (const m of members.filter((p) => p.alive && counts(p.area)[f] >= 3))
      claims.push({ seat: m.seat, reason: 'faction', team: members.map((p) => p.seat), coWin: false, voidedBy: null });
  }
  for (const p of s.players) {
    const reason = missionClaimReason(s, p.seat);
    if (reason) claims.push({ seat: p.seat, reason, team: [p.seat], coWin: false, voidedBy: null });
    else if (params.drifterTrueWin !== null && p.alive && p.identity.faction === 'drifter' && counts(p.area).trueCards >= params.drifterTrueWin)
      claims.push({ seat: p.seat, reason: 'intel6', team: [p.seat], coWin: false, voidedBy: null });
  }
  return claims;
}

function execWinPipe(s: FState, step: Extract<Step, { s: 'win-pipe' }>, ev: FEvent[]): void {
  let claims = step.claims;
  if (step.stage <= 2) {
    // stage 2：任務掛鉤（依座位順序）：steal 否決宣告、onClaim 加入共同獲勝
    for (const seat of orderSeats(s)) {
      const spec = ownMission(s, seat);
      if (!spec || !s.players[seat]!.alive) continue;
      const h = MISSION_IMPLS[spec.type];
      if (!h.todo && h.hook) claims = h.hook(s, seat, spec, claims);
    }
    // stage 3：優先順序（R-WIN-06、D-RULE-16、§6.4）：有游離者（依宣告者身分）的宣告時，非游離者的宣告全部失效
    // （組織、額外任務都算；A4）；共同獲勝附在被觸發的宣告上，不使別人失效，也不會被否決
    const drifter = (seat: SeatId) => s.players[seat]!.identity.faction === 'drifter';
    const solo = claims.filter((c) => c.voidedBy === null && !c.coWin && drifter(c.seat));
    if (solo.length) claims = claims.map((c) => (c.voidedBy === null && !c.coWin && !drifter(c.seat) ? { ...c, voidedBy: solo[0]!.seat } : c));
    for (const c of claims) {
      ev.push({ t: 'win-claim', seat: c.seat, reason: c.reason, voidedBy: c.voidedBy });
      if (c.voidedBy !== null) s.claims.push({ seat: c.seat, reason: c.reason, voidedBy: c.voidedBy });
    }
  }
  const valid = claims.filter((c) => c.voidedBy === null);
  const winners = new Set<SeatId>(valid.flatMap((c) => c.team));
  // stage 4：共同獲勝者（c16.k3）：每位有候選者的存活勝利者必須選一位
  const owners = [...winners].filter((w) => s.players[w]!.alive && coWinCandidates(s, w, [...winners]).length > 0).sort((a, b) => a - b);
  if (step.picks.length < owners.length) {
    const owner = owners[step.picks.length]!;
    const options = coWinCandidates(s, owner, [...winners]);
    // 沒有候選者（理論上不會發生）就跳過這一位，避免開出沒有合法答案的題卡死
    if (!ask(s, owner, { q: 'seats', options, pickMin: 1, pickMax: 1, label: 'coWinner' }, { s: 'win-pipe', stage: 4, claims, picks: step.picks }))
      push(s, { s: 'win-pipe', stage: 4, claims, picks: [...step.picks, owner] });
    return;
  }
  for (const p of step.picks) winners.add(p);
  // stage 5：排除輸掉遊戲的座位 → 結束
  const alive = [...winners].filter((w) => s.players[w]!.out !== 'lost');
  // 結束原因：游離者（個人任務、真情報、額外任務）> 組織 > 最後存活者
  const has = (r: Claim['reason']) => valid.some((c) => c.reason === r);
  const reason: EndState['reason'] = has('drifter') || has('intel6') || has('extra') ? 'drifter' : has('faction') ? 'faction' : has('last') ? 'last' : 'drifter';
  endGame(s, alive, reason, ev);
}

// ─── 判定 ───

function doomedNow(s: FState): SeatId[] {
  return s.players.filter((p) => p.alive && counts(p.area).forgery >= 3 && !elimSuppressed(s, p.seat)).map((p) => p.seat);
}

/**
 * R-WIN-01：情報區有變化時立刻判定勝負與出局。
 * 輕快勝利優先（R-WIN-04）；經典先判出局。獲勝宣告進入輸贏管線；偽報達 3 張進入出局管線。
 */
export interface CheckOpts {
  /** 只判定勝利宣告（手牌變動後在安全邊界安排的判定，A3） */
  claimsOnly?: boolean;
  /** 強制出局的座位（c09.b2「否則出局」）：不看偽報張數，by 一律為 null */
  force?: SeatId[];
}

export function runCheck(s: FState, by: SeatId | null, cause: CauseRef | null, ev: FEvent[], opts: CheckOpts = {}): void {
  const params = P(s);
  const forced = (opts.force ?? []).filter((x) => s.players[x]!.alive);
  // 出局管線進行中（救援焚毀、抗出局等推入的判定）：延後到管線結束，不重入管線（A1）
  const pipe = pendingElimPipe(s);
  if (pipe) {
    pipe.deferred = [...(pipe.deferred ?? []), { by, cause, ...(forced.length ? { force: forced } : {}) }];
    return;
  }
  const claims = collectClaims(s);
  const winPipe: Step = { s: 'win-pipe', stage: 2, claims, picks: [] };
  if (opts.claimsOnly) {
    if (claims.length) push(s, winPipe);
    return;
  }
  if (params.winFirst && claims.length) {
    push(s, winPipe);
    return;
  }
  // 同一批出局：合併去重後依座位順序（§2.8）
  const doomed = [...new Set([...forced, ...doomedNow(s)])].sort((a, b) => a - b);
  if (doomed.length) {
    const elim: Step = { s: 'elim-pipe', seats: doomed, by, cause: cause ?? { kind: 'intel', seat: by, id: null }, stage: 1, ...(forced.length ? { force: forced } : {}) };
    // c15.k2：出局者要求先判勝利、最後才判出局（B12）
    if (!params.winFirst && claims.length && doomed.some((x) => winBeforeElim(s, x))) push(s, winPipe, elim);
    else push(s, elim);
    return;
  }
  if (claims.length) {
    push(s, winPipe);
    return;
  }
  // 敗露（c19 的固定規則）：情報區達張數就輸掉遊戲；與勝利同時成立時先判勝利（上面已處理）
  if (s.ruleset === 'classic') {
    const lost = s.players.filter((p) => {
      const n = p.character ? characterDef(p.character).loseAtIntel : undefined;
      return p.alive && n !== undefined && p.area.length >= n;
    });
    if (lost.length) {
      // A9：清理 → 判定 → 行動者輸掉時中止本回合
      for (const p of lost) loseGame(s, p.seat, ev, false);
      push(s, ...lostFollowUp(s, lost.map((p) => p.seat)));
      return;
    }
  }
  const alive = aliveSeats(s);
  // 最後存活者也走輸贏管線（A11）：任務掛鉤與共同獲勝照常
  if (params.lastSurvivorWins && alive.length === 1)
    push(s, { s: 'win-pipe', stage: 2, claims: [{ seat: alive[0]!, reason: 'last', team: [alive[0]!], coWin: false, voidedBy: null }], picks: [] });
  else if (alive.length === 0) endGame(s, [], 'cap', ev);
}

/**
 * 強制出局（c09.b2「否則出局」之類的技能效果）：不看偽報張數，by 一律為 null（不是親手）。
 * 出局管線進行中時排進它的延後判定，結束後才處理
 */
export function forceEliminate(s: FState, seats: SeatId[]): void {
  const live = seats.filter((x) => s.players[x]!.alive);
  if (!live.length) return;
  push(s, { s: 'check', by: null, cause: { kind: 'rule', seat: null, id: null }, force: live });
}

/** 輸掉遊戲之後的流程：清理 → 判定 → 行動者在其中就中止本回合（A9） */
function lostFollowUp(s: FState, seats: SeatId[]): Step[] {
  return [...seats.map((seat): Step => ({ s: 'cleanup', seat })), { s: 'check', by: null, cause: null }, ...(seats.includes(s.active) ? [{ s: 'abort-turn' } as Step] : [])];
}

// ─── 手牌變動後的勝利判定（A3） ───

/** 任務是否牽涉手牌（handCount、handSet，含 all／any 的子任務） */
function handSpec(spec: MissionSpec): boolean {
  if (spec.type === 'handCount' || spec.type === 'handSet') return true;
  if (spec.type === 'all' || spec.type === 'any') return spec.of.some(handSpec);
  return false;
}

/** 這局有沒有人的任務（自己的或額外任務）牽涉手牌 */
function handSensitive(s: FState): boolean {
  return s.players.some((p) => {
    const own = ownMission(s, p.seat);
    const extra = p.extraMission ? missionOf(characterDef(p.extraMission), 'brisk')?.spec : undefined;
    return (!!own && handSpec(own)) || (!!extra && handSpec(extra));
  });
}

/**
 * 手牌變動（抽牌、給牌、交換）不會自己推入判定。在安全邊界（下一個需要玩家決策的步驟之前）檢查：
 * 有牽涉手牌的任務、流程中沒有尚未執行的判定與管線、且已有成立的宣告時，先判勝利，
 * 避免尚未判勝就能打牌破壞條件。只有手牌任務才需要（情報區的變化都會推入判定）
 */
export function handClaimDue(s: FState): boolean {
  if (s.turn === 0 || s.end) return false;
  if (s.flow.some((st) => st.s === 'check' || st.s === 'elim-pipe' || st.s === 'win-pipe')) return false;
  if (!handSensitive(s)) return false;
  return collectClaims(s).length > 0;
}

/** 流程中尚未結束的出局管線（管線推入的子步驟都在它上面執行） */
function pendingElimPipe(s: FState): Extract<Step, { s: 'elim-pipe' }> | null {
  for (let i = s.flow.length - 1; i >= 0; i--) {
    const st = s.flow[i]!;
    if (st.s === 'elim-pipe') return st;
  }
  return null;
}

/** 管線結束後的判定：被延後的判定依序執行（保留 by/cause）；沒有就判定一次 */
function afterPipe(step: Extract<Step, { s: 'elim-pipe' }>): Step[] {
  const d = step.deferred ?? [];
  return d.length
    ? d.map((x): Step => ({ s: 'check', by: x.by, cause: x.cause, ...(x.force?.length ? { force: x.force } : {}) }))
    : [{ s: 'check', by: null, cause: null }];
}

/**
 * 救援紀錄：技能若自己呼叫 markRescued（帶救援者），這裡不重複；否則以 by＝null 記下
 * （焚毀偽報等讓座位脫離出局條件的情形）
 */
function rescueProbe(s: FState, still: (seats: SeatId[]) => SeatId[], ev: FEvent[]) {
  return (seat: SeatId) => {
    if (!still([seat]).length && s.rescues.every((r) => r.seat !== seat || r.turn !== s.turn)) markRescued(s, seat, null, ev);
  };
}

/** 出局管線（§2.8）。stage 1：救援／抗出局的詢問 → 2：換身分 → 3：套用出局、紀錄、觸發、清理 */
export function execElimPipe(s: FState, step: Extract<Step, { s: 'elim-pipe' }>, ev: FEvent[]): void {
  // 強制出局的座位不看偽報張數；其餘照偽報數。已出局者一律不算
  const forced = new Set(step.force ?? []);
  const still = (seats: SeatId[]) => seats.filter((x) => s.players[x]!.alive && (forced.has(x) || doomedNow(s).includes(x)));
  const rescues = rescueProbe(s, still, ev);
  if (step.stage === 1 || step.stage === 2) {
    // stage 1 beforeElim：依座位順序逐一詢問救援（c14.k2）與 c15.k2；stage 2 elimPreReveal（換身分 c21.k2）。
    // 一次處理一位，輪到時已不再 doomed（被救、抗出局）的就略過；管線中推入的判定延後到管線結束（A1）。
    // 這一步不開一般回應窗口，所以「第 3 張偽報出局的瞬間不能焚毀」自然成立
    const i = step.i ?? 0;
    if (i >= step.seats.length) {
      // 這一批中已經不成立的人：撤銷出局（救援），留下紀錄（B12）
      for (const x of step.seats) if (s.players[x]!.alive && !still([x]).length) rescues(x);
      const seats = still(step.seats);
      if (!seats.length) push(s, ...afterPipe(step));
      else push(s, { ...step, seats, stage: step.stage + 1, i: 0 });
      return;
    }
    const seat = step.seats[i]!;
    const next: Step = { ...step, i: i + 1 };
    // 輪到時已經不成立（前一位的觸發救了他）：略過詢問，紀錄在階段結尾補上
    if (!still([seat]).length) push(s, next);
    else push(s, { s: 'emit', trig: mkTrig(step.stage === 1 ? 'beforeElim' : 'elimPreReveal', { seat, by: step.by }) }, next);
    return;
  }
  const seats = still(step.seats);
  if (!seats.length) {
    push(s, ...afterPipe(step));
    return;
  }
  // 套用出局：同一次判定同時出局的人共用同一個 order
  const order = s.elims.reduce((m, e) => Math.max(m, e.order), 0) + 1;
  const steps: Step[] = [];
  for (const seat of seats) {
    const p = s.players[seat]!;
    const attributed = step.by !== null && step.by !== seat ? step.by : null;
    const k = counts(p.area);
    const handK = counts(p.hand.map((c) => ({ card: c })));
    s.elims.push({
      seat,
      order,
      by: attributed,
      cause: step.cause,
      turn: s.turn,
      hadTrue: k.trueCards,
      faction: p.identity.faction,
      hand: p.hand.length,
      handColors: { tide: handK.tide, amber: handK.amber, forgery: handK.forgery },
      rescued: wasRescued(s, seat),
    });
    // 身分牌被換走（c21.k2）或修飾器不公開（c01.b2）：出局時不翻開身分；faction 仍記下，view 依可見性遮蔽
    const hide = hideIdentityOnElim(s, seat) || p.idTakenBy !== null;
    p.alive = false;
    p.out = 'eliminated';
    if (p.character) {
      p.faceUp = true;
      p.charPublic = true;
    }
    if (!hide) p.idRevealed = true;
    ev.push({ t: 'eliminated', seat, identity: hide ? null : { ...p.identity }, character: p.character, by: attributed, order });
    steps.push({ s: 'emit', trig: mkTrig('eliminated', { seat, by: attributed, extra: { order } }) });
  }
  for (const seat of seats) steps.push({ s: 'cleanup', seat });
  steps.push(...afterPipe(step));
  // D-RULE-14：行動者在自己回合出局，等出局觸發全部結算完之後才中止本回合
  if (seats.includes(s.active)) steps.push({ s: 'abort-turn' });
  push(s, ...steps);
}

export { execWinPipe };
