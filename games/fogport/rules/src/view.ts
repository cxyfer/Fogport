import { characterDef, skillsOf } from '@fogport/content';
import type { HiddenFact, SeatId, Viewer } from '@platform/game-sdk';
import { redactQuestion } from './choice';
import type { Act, DView, FEvent, FState, FView, Json, PState, PView, StackItem, Step, TrigCtx, ViewLike, XView } from './types';
import { union } from './util';

// view／redact／hiddenFacts：公開與私有資訊的單一出口（ENGINE_DESIGN §2.9、RULES §10）。
// 凡是 state 的新欄位，先在這裡決定可見性，再讓 legal／sampleWorld 使用。

function viewerSeat(v: Viewer): SeatId | null {
  return v.kind === 'seat' ? v.seat : null;
}

/** 這位 viewer 是否看得到全部資訊：全知、賽後，或規則組允許時的出局者（P-SEC-03） */
export function seesAll(s: FState, viewer: Viewer): boolean {
  if (viewer.kind === 'omniscient' || s.end) return true;
  const seat = viewerSeat(viewer);
  return seat !== null && s.options.revealToEliminated && !s.players[seat]!.alive;
}

/** 遮蔽脈絡：seat＝viewer；full＝全知（不遮蔽）；s 供「蓋著人物的事件掛鉤」判斷 */
export interface MaskCtx {
  s: FState;
  seat: SeatId | null;
  full: boolean;
}

/** 面朝下使用的牌（knownBy 有值）：不在 knownBy 的 viewer 看不到 card／effect */
function seesAct(act: Act, seat: SeatId | null): boolean {
  const k = (act as Partial<StackItem>).knownBy;
  return !k || act.card === null || (seat !== null && k.includes(seat));
}

/**
 * 一次使用（Act／StackItem）的遮蔽：面朝下使用的牌只遮實體 token `card`，功能種類 `effect` 是公開的
 * （§11.3：其他人要能用品種相符的牌回應）；蓋著人物的事件掛鉤則連 `effect` 一起遮（會洩漏人物）。
 */
/** 這張牌現在是否公開（棄牌堆或任何人的情報區）：ref 只有公開時才給別人看 */
function isPublicToken(s: FState, t: string): boolean {
  if (s.discard.includes(t)) return true;
  return s.players.some((p) => p.area.some((e) => e.card === t));
}

function maskAct<T extends Act>(act: T, m: MaskCtx): T {
  if (m.full) return act;
  let out = act;
  if (!seesAct(act, m.seat)) out = { ...out, card: null };
  // ref 可能指向手牌（例如先選情報、結算前被移入手牌）：只有目前公開的牌才給其他人看
  if (out.ref !== null && out.by !== m.seat && !isPublicToken(m.s, out.ref)) out = { ...out, ref: null };
  if (out.src === 'skill' && out.by !== m.seat) {
    // 技能的代價牌都來自手牌（私人）：他人的流程步驟不帶這些欄位
    out = { ...out, cards: [] };
    if (out.skill !== null && !m.s.players[out.by]!.charPublic) out = { ...out, skill: null, effect: '' };
  }
  return out;
}

/**
 * 流程步驟的遮蔽唯一入口（§2.9 紅線 4）：view 的 flow 與 decision.then（choose／setup 的接續）都經過它，
 * offer 的 trig 交給 maskTrig；新增帶隱藏資訊的步驟時，只要 view 前呼叫這兩個就不會漏。
 * - fx：面朝下使用的牌遮蔽 card（effect 公開）；他人蓋著人物的技能遮蔽 act.skill、impl 與 effect
 * - trigRun：他人的觸發若屬於蓋著的人物，不帶 skill（B1）；指令（含支付的手牌）只給 owner
 * - emit／offer：trig 交給 maskTrig（B4 的殘留）
 * data／answer 可能含不公開的牌，只在 own（viewer 自己的 choose 接續）時保留（B10）。
 * 全知者不遮蔽。sampleWorld 直接沿用遮蔽後的步驟，所以再遮蔽一次結果不變（冪等）。
 */
export function sanitizeStep(step: Step, m: MaskCtx, own = false): Step {
  if (step.s === 'fx') {
    const act = maskAct(step.act, m);
    const hiddenSkill = !m.full && step.act.src === 'skill' && step.act.skill !== null && step.act.by !== m.seat && !m.s.players[step.act.by]!.charPublic;
    return { ...step, act, impl: hiddenSkill ? 'skill:' : step.impl, trig: step.trig ? maskTrig(step.trig, m) : null, data: own ? step.data : null, answer: own ? step.answer : null };
  }
  if (step.s === 'trigRun') {
    const hidden = !m.full && step.seat !== m.seat && !m.s.players[step.seat]!.charPublic;
    // 排隊中的指令含尚未宣告的支付手牌：只有 owner（與全知）看得到
    const cmd = m.full || step.seat === m.seat ? step.cmd : null;
    return { ...step, ...(hidden ? { skill: '' } : {}), cmd, trig: maskTrig(step.trig, m) };
  }
  if (step.s === 'emit' || step.s === 'offer') return { ...step, trig: maskTrig(step.trig, m) };
  return step;
}

/**
 * 事件脈絡的遮蔽（B4 的殘留）：面朝下使用的牌，card、cards、extra 裡等於該牌的 token 與 item
 * 只給 knownBy 中的人。item 是公開的堆疊編號，但隱藏使用時一併清掉，避免與 card 對照回推。
 */
export function maskTrig(t: TrigCtx, m: { seat: SeatId | null; full?: boolean; s?: FState }): TrigCtx {
  if (m.full) return t;
  const knows = (c: string): boolean => {
    // 面朝下使用（knownBy 有值）：只有 knownBy 中的人知道，當事人也不例外
    if (t.knownBy?.length) return m.seat !== null && t.knownBy.includes(m.seat);
    // 一般事件：有 state 時以「現在是否公開」判斷（先前公開、後來被移入手牌的牌也要遮）
    if (!m.s) return true;
    return (m.seat !== null && t.seat === m.seat) || isPublicToken(m.s, c);
  };
  const secret = new Set<string>();
  for (const c of [...(t.card ? [t.card] : []), ...t.cards]) if (!knows(c)) secret.add(c);
  if (!t.knownBy?.length && !m.s) return t;
  if (!secret.size) return t;
  const scrub = (v: Json): Json =>
    typeof v === 'string' ? (secret.has(v) ? null : v) : Array.isArray(v) ? v.map(scrub) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrub(x)])) : v;
  const extra: TrigCtx['extra'] = {};
  for (const [k, v] of Object.entries(t.extra)) extra[k] = scrub(v);
  return {
    ...t,
    card: t.card !== null && secret.has(t.card) ? null : t.card,
    cards: t.cards.filter((c) => !secret.has(c)),
    item: null,
    extra,
  };
}

/**
 * viewer 看得到的流程：他人的 trigRun 如果屬於 viewer 看不到的人物（蓋著且未公開），整步不列出——
 * 否則「這個座位在詢問窗口選了發動」會在它宣告前失效時洩漏（B1／B2 的殘留）。sampleWorld 因此少了這些步驟（近似）。
 */
function flowFor(s: FState, seat: SeatId | null): Step[] {
  const m: MaskCtx = { s, seat, full: false };
  return s.flow
    .filter((st) => !(st.s === 'trigRun' && st.seat !== seat && !s.players[st.seat]!.charPublic))
    .map((st) => sanitizeStep(structuredClone(st), m));
}

/**
 * 給 SkillImpl.when／relation 與 ModHooks 的公開 ViewLike：character 只在公開（charPublic）時有值，
 * 手牌內容一律不給（自己的也是空陣列），只有手牌張數（handCount）公開。
 * when／relation 看的是「所有玩家都看得到」的資訊，手牌條件要放在 args／resolve。
 * 引擎端一律傳 viewFor(s, null)，legal 端把 FView 轉成同樣的公開視角，兩邊結果一致（B 組交叉檢查）。
 */
export function viewFor(s: FState, seat: SeatId | null): ViewLike {
  return {
    ruleset: s.ruleset,
    n: s.n,
    active: s.active,
    turn: s.turn,
    xmitNth: s.xmitNth,
    players: s.players.map((p) => ({
      seat: p.seat,
      alive: p.alive,
      out: p.out,
      faceUp: p.faceUp,
      charPublic: p.charPublic,
      character: seat === p.seat || p.charPublic ? p.character : null,
      // 手牌張數公開；內容一律不給（when／relation 只看得到公開資訊）
      handCount: p.hand.length,
      hand: [],
      gender: p.gender,
      area: p.area,
      bond: p.bond,
      turnUses: p.turnUses,
      gameUses: p.gameUses,
      pointUses: p.pointUses,
      borrowed: p.borrowed,
      lent: p.lent,
      turnFlags: p.turnFlags,
    })),
  };
}

/** viewer 看得到某座位的身分（出局紀錄的 faction 也依此遮蔽，B8） */
function idVisibleTo(p: PState, seat: SeatId | null, full: boolean): boolean {
  return full || p.idRevealed || (seat !== null && (seat === p.seat || p.idKnownBy.includes(seat)));
}

export function view(s: FState, viewer: Viewer): FView {
  const seat = viewerSeat(viewer);
  const full = seesAll(s, viewer);
  const m: MaskCtx = { s, seat, full };
  const knows = (token: string) => full || (seat !== null && (s.known[token] ?? []).includes(seat));

  const players: PView[] = s.players.map((p) => {
    const self = seat === p.seat;
    return {
      seat: p.seat,
      alive: p.alive,
      out: p.out,
      handCount: p.hand.length,
      hand: self || full ? [...p.hand] : p.hand.filter(knows),
      identity: idVisibleTo(p, seat, full) ? { ...p.identity } : null,
      idKnownBy: [...p.idKnownBy],
      idRevealed: p.idRevealed,
      idRevealUsed: p.idRevealUsed,
      idTakenBy: p.idTakenBy,
      options: self || full ? [...p.options] : null,
      character: self || full || p.charPublic ? p.character : null,
      picked: p.character !== null,
      pickFaceUp: self || full ? p.pickFaceUp : null,
      faceUp: p.faceUp,
      charPublic: p.charPublic,
      gender: p.gender,
      area: p.area.map((e) => ({ ...e, cause: e.cause ? { ...e.cause } : null })),
      turnUses: { ...p.turnUses },
      gameUses: [...p.gameUses],
      pointUses: p.pointUses.map((u) => ({ ...u })),
      rejectsThisTurn: p.rejectsThisTurn,
      bond: p.bond ? { ...p.bond } : null,
      borrowed: p.borrowed ? { ...p.borrowed } : null,
      lent: p.lent,
      extraMission: self || full ? p.extraMission : null,
      turnFlags: [...p.turnFlags],
      gainedThisTurn: [...p.gainedThisTurn],
    };
  });

  let decision: DView | null = null;
  const d = s.decision;
  if (d) {
    switch (d.k) {
      case 'window':
        decision = {
          k: 'window',
          id: d.id,
          point: d.point,
          actor: d.actor,
          seq: d.seq,
          seats: [...d.seats],
          mine: seat !== null && d.subs[seat] ? structuredClone(d.subs[seat]!) : null,
        };
        break;
      case 'offer':
        decision = {
          k: 'offer',
          id: d.id,
          trig: maskTrig(structuredClone(d.trig), m),
          seats: [...d.seats],
          mine: seat !== null && d.subs[seat] ? structuredClone(d.subs[seat]!) : null,
        };
        break;
      case 'choose':
      case 'setup':
        // 只有選擇者（與全知）看得到選項；其他人只看到種類與張數
        decision = {
          k: d.k,
          seat: d.seat,
          q: full || seat === d.seat ? structuredClone(d.q) : redactQuestion(d.q),
          // 選擇者本人保留接續的 data（B10）；ask 的 data 因此不可放選擇者看不到的資訊
          then: full ? structuredClone(d.then) : sanitizeStep(structuredClone(d.then), m, seat === d.seat),
        };
        break;
      case 'pick':
        decision = { k: 'pick', waiting: [...d.waiting] };
        break;
      default:
        decision = structuredClone(d);
    }
  }

  const x = s.xmit;
  const xv: XView | null = x ? { ...structuredClone(x), card: x.faceUp || knows(x.card) ? x.card : null } : null;

  return {
    ruleset: s.ruleset,
    rulesetId: s.rulesetId,
    options: { ...s.options },
    n: s.n,
    viewer,
    seat,
    turn: s.turn,
    active: s.active,
    first: s.first,
    deckCount: s.deck.length,
    discard: [...s.discard],
    players,
    idDiscardCount: s.idDiscard.length,
    idDiscard: full ? s.idDiscard.map((i) => ({ ...i })) : null,
    xmit: xv,
    stack: s.stack.map((it) => (full ? structuredClone(it) : maskAct(structuredClone(it), m))),
    point: s.point ? { ...s.point } : null,
    decision,
    flow: full ? structuredClone(s.flow) : flowFor(s, seat),
    seq: s.seq,
    plays: s.plays,
    end: s.end ? structuredClone(s.end) : null,
    full,
    deck: full ? [...s.deck] : null,
    exile: s.exile.map((e) => (full || (seat !== null && e.knownBy.includes(seat)) ? e.card : null)),
    // 自己的進行中檢視（seat -1＝公開展示）；全知看全部
    looks: s.looks.filter((l) => full || l.seat === -1 || l.seat === seat).map((l) => ({ ...l, cards: [...l.cards] })),
    elims: s.elims.map((e) => ({ ...structuredClone(e), faction: idVisibleTo(s.players[e.seat]!, seat, full) ? e.faction : null })),
    rescues: s.rescues.map((r) => ({ ...r })),
    claims: structuredClone(s.claims),
    trigSeq: s.trigSeq,
    xmitLeft: s.xmitLeft,
    // 強制傳出的牌是傳出者手上的牌，只有回合玩家（與全知）知道
    xmitConstraint: s.xmitConstraint ? { ...s.xmitConstraint, forced: full || seat === s.active || seat === s.xmitConstraint.by ? s.xmitConstraint.forced : null } : null,
    turnLocks: [...s.turnLocks],
    xmitSeq: s.xmitSeq,
    xmitNth: s.xmitNth,
  };
}

/** 依 viewer 過濾事件中的隱藏內容（ENGINE_DESIGN §2.7 的 redact 規則） */
export function redact(e: FEvent, viewer: Viewer): FEvent | null {
  if (viewer.kind === 'omniscient') return e;
  const seat = viewerSeat(viewer);
  const is = (...xs: SeatId[]) => seat !== null && xs.includes(seat);
  switch (e.t) {
    case 'picked':
      return is(e.seat) ? e : { ...e, character: null };
    case 'play':
      return !e.knownBy || is(...e.knownBy) ? e : { ...e, card: null };
    case 'draw':
      return is(e.seat) ? e : { ...e, cards: [] };
    case 'transmit':
      return e.mode === 'open' || is(e.seat) ? e : { ...e, card: null };
    case 'peek':
      return is(e.seat) ? e : { ...e, card: null };
    case 'id-seen':
      return is(e.seat) ? e : { ...e, identity: null };
    case 'hand-seen':
      return is(e.seat) ? e : { ...e, cards: [] };
    case 'look':
      return is(e.seat) ? e : { ...e, cards: [] };
    case 'deck-put':
      return is(e.seat) ? e : { ...e, cards: [] };
    case 'exile':
      return is(...e.knownBy) ? e : { ...e, card: null };
    case 'give':
      return is(e.from, e.to) ? e : { ...e, card: null };
    case 'take':
      return is(e.seat, e.from) ? e : { ...e, card: null };
    case 'replace':
      // 換上的牌：換上後是明的才公開，否則只有替換者；換下的牌：公開過的才公開，否則只有 outTo（原本知道的人）
      return { ...e, in: e.faceUp || is(e.seat) ? e.in : null, out: e.outPublic || is(...e.outTo) ? e.out : null };
    case 'skill':
      // 技能的參照牌與代價牌都來自手牌（私人），只給本人與全知
      return is(e.seat) ? e : { ...e, ref: null, paid: [] };
    default:
      return e;
  }
}

/** SDK-INV-06 用：列出每項隱藏資訊與可以看到它的座位（D-SDK-01） */
export function hiddenFacts(s: FState): HiddenFact[] {
  if (s.end) return [];
  const dead = s.options.revealToEliminated ? s.players.filter((p) => !p.alive).map((p) => p.seat) : [];
  const vis = (xs: SeatId[]) => union(xs, dead);
  const facts: HiddenFact[] = [];
  for (const p of s.players) {
    // 換身分（c21.k2）的出局者與取得者共用同一張身分牌：由取得者的 id:<seat> 代表，不重複登記
    if (!p.idRevealed && p.idTakenBy === null) facts.push({ id: `id:${p.seat}`, token: p.identity.token, visibleTo: vis([p.seat, ...p.idKnownBy]) });
    for (const c of p.hand) facts.push({ id: `hand:${p.seat}:${c}`, token: c, visibleTo: vis(s.known[c] ?? [p.seat]) });
    for (const o of p.options) {
      if (o === p.character && p.charPublic) continue;
      facts.push({ id: `option:${p.seat}:${o}`, token: o, visibleTo: vis([p.seat]) });
      // 蓋著且未公開的人物：它的技能 id 也是隱藏資訊（B3）。技能 id 與人物 id 在 JSON 字串層級不同，要分開登記
      for (const d of skillsOf(characterDef(o), s.ruleset)) facts.push({ id: `skill:${p.seat}:${d.id}`, token: d.id, visibleTo: vis([p.seat]) });
    }
    if (p.extraMission) facts.push({ id: `extra-mission:${p.seat}`, token: p.extraMission, visibleTo: vis([p.seat]) });
  }
  const x = s.xmit;
  if (x && !x.faceUp) facts.push({ id: 'xmit', token: x.card, visibleTo: vis(s.known[x.card] ?? []) });
  // 牌庫內容：知道的人只有 known 列出的座位（通常沒有人）
  for (const c of s.deck) facts.push({ id: `deck:${c}`, token: c, visibleTo: vis(s.known[c] ?? []) });
  // 面朝下使用、還在結算堆疊上的牌
  for (const it of s.stack) if (it.knownBy && it.card) facts.push({ id: `stack:${it.id}`, token: it.card, visibleTo: vis(it.knownBy) });
  s.exile.forEach((e, i) => facts.push({ id: `exile:${i}`, token: e.card, visibleTo: vis(e.knownBy) }));
  // 進行中的檢視：只有檢視者看得到；seat -1＝公開展示，所有人的 view 都有它，不算隱藏事實
  for (const l of s.looks)
    if (l.seat !== -1)
      for (const c of l.cards) facts.push({ id: `look:${l.seat}:${c}`, token: c, visibleTo: vis([l.seat]) });
  s.idDiscard.forEach((i, k) => facts.push({ id: `id-discard:${k}`, token: i.token, visibleTo: vis([]) }));
  // 換身分後被移出的身分牌：沒有人看得到（仍被其他人持有的 token 已在 id:<seat> 列出，不重複）
  const held = new Set(s.players.map((p) => p.identity.token));
  for (const p of s.players)
    if (p.origIdentity && !held.has(p.origIdentity.token)) facts.push({ id: `id-removed:${p.seat}`, token: p.origIdentity.token, visibleTo: vis([]) });
  return facts;
}
