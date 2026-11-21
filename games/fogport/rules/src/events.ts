import { SKILLS, cardDef, type RulesetKey, type SkillDef, type TriggerId as ContentTrigger } from '@fogport/content';
import type { SeatId } from '@platform/game-sdk';
import { cardImpl, skillImpl } from './impls';
import type { SkillImpl } from './registry';
import { skillAvailable, skillsOf, skillState } from './skillstate';
import type { FState, Step, TrigCtx, TrigId, ViewLike } from './types';
import { push, seatsFrom } from './util';
import { maskTrig, viewFor } from './view';

// 事件匯流排（ENGINE_DESIGN §1）：
// 核心在固定的觸發點呼叫 emit；註冊表找出訂閱者，依「回合玩家的下一位起、回合玩家最後」排序後推進流程堆疊。
// 可選觸發一律走詢問窗口（offer），窗口座位只依公開資訊決定，蓋著的人物不會因為被詢問而洩漏。

/** 內容層 TriggerId → 引擎事件（轉接層，內容層不依賴 rules） */
export const TRIGGER_MAP: Record<ContentTrigger, TrigId> = {
  gameStart: 'gameStart',
  turnStart: 'turnStart',
  drawStep: 'drawPhase',
  turnEnd: 'turnEnd',
  cardPlayed: 'cardUsed',
  cardTargeted: 'targeted',
  cardVoided: 'cardVoided',
  xmitDeclared: 'transmitted',
  intelAccepted: 'received',
  intelGained: 'gained',
  forgeryGained: 'gained',
  intelBurned: 'burned',
  discarded: 'discarded',
  handEmpty: 'handEmpty',
  eliminationPending: 'beforeElim',
  eliminated: 'eliminated',
  probeEffect: 'probeAction',
  victoryDeclared: 'winClaim',
};

/** 以回合為單位判斷的事件：主體條件看 `turn`，不看 `actor` */
const TURN_BOUND: ReadonlySet<TrigId> = new Set(['gameStart', 'turnStart', 'drawPhase', 'afterDraw', 'turnEnd', 'preXmit']);

/** 出局類事件：出局者本人（已死）的技能也要生效 */
const ELIM_TIME: ReadonlySet<TrigId> = new Set(['beforeElim', 'elimPreReveal', 'eliminated']);

export function mkTrig(id: TrigId, p: Partial<Omit<TrigCtx, 'id' | 'seq'>> = {}): TrigCtx {
  return {
    id,
    seq: 0,
    seat: p.seat ?? null,
    by: p.by ?? null,
    card: p.card ?? null,
    cards: p.cards ?? [],
    sender: p.sender ?? null,
    origin: p.origin ?? null,
    via: p.via ?? null,
    item: p.item ?? null,
    action: p.action ?? null,
    cls: p.cls ?? [],
    extra: p.extra ?? {},
    ...(p.knownBy && p.knownBy.length ? { knownBy: [...p.knownBy] } : {}),
  };
}

/**
 * 牌被收下當情報時的效果（CardImpl.onReceivedAsIntel，布告）：收下成立後推入的 fx 步驟；牌沒有這個效果就回傳 null。
 * act.ref 是那張牌（牌留在情報區，act.card 為 null）
 */
export function intelEffectStep(seat: SeatId, token: string): Step | null {
  const effect = cardDef(token).action;
  const impl = cardImpl(effect);
  if (impl.todo || !impl.onReceivedAsIntel) return null;
  return {
    s: 'fx',
    impl: `intel:${effect}`,
    act: { by: seat, src: 'card', effect, card: null, as: null, from: null, skill: null, targets: [], ref: token, cards: [], data: {} },
    phase: 0,
    data: null,
    answer: null,
    itemId: null,
    trig: null,
  };
}

/** 技能訂閱哪些引擎事件：實作可用 on 覆寫內容層的對應 */
export function subscriptions(def: SkillDef, impl: SkillImpl | undefined): TrigId[] {
  if (impl?.on) return impl.on;
  return [...new Set(def.triggers.map((t) => TRIGGER_MAP[t]))];
}

/** 事件主體：content 的 actor（self／other）以它為準 */
function subjectOf(t: TrigCtx): SeatId | null {
  switch (t.id) {
    case 'probeAction':
      return t.by;
    default:
      return t.seat;
  }
}

/** 內容層 forgeryGained 只在獲得偽報時成立 */
const forgeryOnly = (def: SkillDef): boolean => def.triggers.includes('forgeryGained') && !def.triggers.includes('intelGained');

/**
 * 座位關係與事件篩選：只用公開資訊（回合玩家、事件主體、牌與情報類別）。
 * 蓋著的人物也用這個函式（對規則組內所有可能的技能取聯集），所以結果不依賴該座位實際的人物。
 */
export function relationHolds(s: ViewLike, owner: SeatId, def: SkillDef, t: TrigCtx): boolean {
  const own = owner === s.active;
  if (def.turn === 'own' && !own) return false;
  if (def.turn === 'other' && own) return false;
  // 回合階段事件（含 gameStart）只看回合條件：同一個技能可能同時訂閱回合階段與收下情報，後者的篩選不能套到前者
  if (TURN_BOUND.has(t.id)) return true;
  const subject = subjectOf(t);
  if (def.actor === 'self' && subject !== owner) return false;
  if (def.actor === 'other' && (subject === null || subject === owner)) return false;
  if (def.cards && (t.action === null || !(def.cards as string[]).includes(t.action))) return false;
  if (def.intel === 'real' && !(t.cls.includes('tide') || t.cls.includes('amber'))) return false;
  if (def.intel === 'forgery' && !t.cls.includes('forgery')) return false;
  if (forgeryOnly(def) && !t.cls.includes('forgery')) return false;
  if (def.sentBySelf && t.sender !== owner) return false;
  return true;
}

/**
 * 技能對事件 t 的座位關係：實作提供 relation 時以它為準（同一技能的不同事件可用不同主體關係，B6），
 * 否則用內容層欄位（relationHolds）。只吃公開資訊
 */
export function relationOk(v: ViewLike, owner: SeatId, def: SkillDef, t: TrigCtx): boolean {
  const impl = skillImpl(def.effect);
  return impl?.relation ? impl.relation(v, owner, def, t) : relationHolds(v, owner, def, t);
}

/**
 * 非觸發技（修飾、主動）掛上的事件（B6）：修飾技用內容層的 triggers（或 impl.on），
 * 主動技只能用 impl.on（timing 不是事件）
 */
export function hookOf(def: SkillDef, impl: SkillImpl | undefined, t: TrigCtx): boolean {
  if (def.kind === 'trigger') return false;
  if (impl?.on) return impl.on.includes(t.id);
  return def.kind === 'modifier' && def.triggers.length > 0 && subscriptions(def, impl).includes(t.id);
}

/** 事件掛鉤能不能生效：存活（出局類事件的本人也算）且技能狀態符合；次數與限定技不擋（由實作的 when 判斷） */
function hookAvailable(s: ViewLike, seat: SeatId, def: SkillDef, t: TrigCtx): boolean {
  const p = s.players[seat]!;
  if (!p.character) return false;
  if (!p.alive && !(ELIM_TIME.has(t.id) && t.seat === seat)) return false;
  return skillState(p, def) === 'usable';
}

/** 觸發技看 triggerAvailable，事件掛鉤看 hookAvailable */
export function availableFor(s: ViewLike, seat: SeatId, def: SkillDef, impl: SkillImpl | undefined, t: TrigCtx): boolean {
  return hookOf(def, impl, t) ? hookAvailable(s, seat, def, t) : triggerAvailable(s, seat, def, t);
}

export interface Hit {
  seat: SeatId;
  def: SkillDef;
  impl: SkillImpl;
  /** 可選觸發（要走詢問窗口） */
  optional: boolean;
}

/** emit 當下的座位順序：回合玩家的下一位起依座位號遞增，回合玩家最後（A4） */
export const orderSeats = (s: { active: SeatId; n: number }): SeatId[] => seatsFrom(s.active, 'cw', s.n);

function ownerEligible(s: ViewLike, seat: SeatId, t: TrigCtx): boolean {
  const p = s.players[seat]!;
  if (!p.character) return false;
  return p.alive || (ELIM_TIME.has(t.id) && t.seat === seat);
}

/**
 * 技能在事件 t 當下能不能用：存活者看一般的可用條件；出局類事件中剛出局的本人（已死）只檢查人物狀態與限定技。
 * collectTriggers、offerSeats、execTrigRun 共用，確保三處判斷一致。
 */
export function triggerAvailable(s: ViewLike, seat: SeatId, def: SkillDef, t: TrigCtx): boolean {
  const p = s.players[seat]!;
  if (p.alive) return skillAvailable(s, seat, def, t.seq);
  if (!p.character || !ELIM_TIME.has(t.id) || t.seat !== seat) return false;
  if (def.requires === 'open' ? !p.faceUp : p.faceUp) return false;
  return !(def.ruleset === 'classic' && def.limited && p.gameUses.includes(def.id));
}

/**
 * 找出所有會觸發的技能（依 A4 排序；同一座位依技能在人物上的順序）。強制與可選都在內，todo 存根不會出現。
 * 觸發技依內容層的 triggers（或 impl.on）；其他 kind 只有 impl.on 掛上的事件（預設強制，impl.optional 時可選）
 */
export function collectTriggers(s: FState, t: TrigCtx): Hit[] {
  const hits: Hit[] = [];
  for (const seat of orderSeats(s)) {
    if (!ownerEligible(s, seat, t)) continue;
    // when／relation 只給公開資訊：沒有手牌內容，character 只在 charPublic 時有值（N2-c、第五輪 1）。
    // trig 也依座位遮蔽（B4）：面朝下使用的牌不能從 when／relation 的參數反推
    const pub = viewFor(s, null);
    const tPub = maskTrig(t, { seat, s });
    for (const { def } of skillsOf(s, seat)) {
      const impl = skillImpl(def.effect);
      if (!impl || impl.todo) continue;
      const hook = hookOf(def, impl, t);
      if (def.kind !== 'trigger' && !hook) continue;
      if (!subscriptions(def, impl).includes(t.id)) continue;
      if (!relationOk(pub, seat, def, tPub)) continue;
      if (!availableFor(s, seat, def, impl, t)) continue;
      if (impl.when && !impl.when(pub, seat, tPub)) continue;
      hits.push({ seat, def, impl, optional: hook ? !!impl.optional : !def.forced });
    }
  }
  return hits;
}

// ─── 詢問窗口的座位（只依公開資訊） ───

/** 回合開始時才有的主動技能窗口（timing 含 turnStart）對應的引擎事件 */
const ACTIVE_SLOT_TRIG: Record<string, TrigId> = { turnStart: 'turnStart' };

/** 某個技能能不能在事件 t 的詢問窗口發動：可選觸發，或對應時點的主動技能 */
function offerable(def: SkillDef, impl: SkillImpl | undefined, t: TrigCtx): boolean {
  if (def.kind === 'trigger') return !def.forced && subscriptions(def, impl).includes(t.id);
  if (hookOf(def, impl, t)) return !!impl!.optional;
  if (def.kind === 'active') return def.timing.some((slot) => ACTIVE_SLOT_TRIG[slot] === t.id);
  return false;
}

const hiddenCache = new Map<string, SkillDef[]>();

/** 測試用：替換技能實作之後清掉蓋著人物的快取 */
export const clearHiddenCache = (): void => hiddenCache.clear();

/** 蓋著時可用、而且在這個事件可能被詢問的所有技能（規則組內，與實際人物無關） */
function hiddenCapable(ruleset: RulesetKey, id: TrigId): SkillDef[] {
  const key = `${ruleset}:${id}`;
  let r = hiddenCache.get(key);
  if (!r) {
    r = SKILLS.filter((d) => {
      if (d.ruleset !== ruleset || d.requires !== 'covered') return false;
      const impl = skillImpl(d.effect);
      return !!impl && !impl.todo && offerable(d, impl, { id } as TrigCtx);
    });
    hiddenCache.set(key, r);
  }
  return r;
}

/** 這個事件有哪些觸發點可能對蓋著的人物開窗（由內容資料靜態算出） */
export function isHiddenCapable(ruleset: RulesetKey, id: TrigId): boolean {
  return hiddenCapable(ruleset, id).length > 0;
}

/**
 * 詢問窗口的座位：只依公開資訊。
 * 1. 翻開的人物：擁有可選、可用、when() 成立的觸發技能（或對應時點的主動技能）的座位
 * 2. 蓋著且存活的座位：事件屬於 hiddenCapable 且座位關係成立，就一律加入，不管他實際上是哪個人物
 */
export function offerSeats(s: FState, t: TrigCtx): SeatId[] {
  const seats: SeatId[] = [];
  for (const seat of orderSeats(s)) {
    if (!ownerEligible(s, seat, t)) continue;
    const p = s.players[seat]!;
    const pub = viewFor(s, null);
    const tPub = maskTrig(t, { seat, s });
    if (p.faceUp) {
      const ok = skillsOf(s, seat).some(({ def }) => {
        const impl = skillImpl(def.effect);
        if (!impl || impl.todo || !offerable(def, impl, t) || !relationOk(pub, seat, def, tPub)) return false;
        if (!availableFor(s, seat, def, impl, t)) return false;
        return !impl.when || impl.when(pub, seat, tPub);
      });
      if (ok) seats.push(seat);
    } else if (p.alive) {
      // 蓋著的座位：規則組內所有可能的技能都只拿到公開 view（自己的 character 也是 null，N2-c）
      const hiddenPub = viewFor(s, null);
      if (hiddenCapable(s.ruleset, t.id).some((def) => relationOk(hiddenPub, seat, def, tPub))) seats.push(seat);
    }
  }
  return seats;
}

/** 公開視角：手牌內容全部清空、character 只在 charPublic 時有值（與引擎端的 viewFor(s, null) 一致） */
function publicOnly(v: ViewLike): ViewLike {
  return {
    ...v,
    players: v.players.map((q) => ({ ...q, character: q.charPublic ? q.character : null, hand: [], handCount: q.handCount ?? q.hand?.length ?? 0 })),
  };
}

/**
 * 某個座位在這個事件的詢問窗口中可以發動的技能（legal 用；只吃 view）。
 * 也檢查 when：蓋著的座位一律被詢問，但只列出結算時不會注定失效的技能（B9）。
 * relation／when 給的 view 與引擎端相同（沒有手牌內容、character 依 charPublic），兩邊結果一致。
 */
export function offerableSkills(v: ViewLike, seat: SeatId, t: TrigCtx): SkillDef[] {
  const pub = publicOnly(v);
  return skillsOf(v, seat)
    .map((r) => r.def)
    .filter((def) => {
      const impl = skillImpl(def.effect);
      if (!impl || impl.todo || !offerable(def, impl, t)) return false;
      if (!relationOk(pub, seat, def, t) || !availableFor(v, seat, def, impl, t)) return false;
      return !impl.when || impl.when(pub, seat, t);
    });
}

/**
 * 發出事件：找出訂閱者並排入流程（不直接執行）。
 * 有人需要被詢問就開 offer（關閉時強制與已選的可選觸發一起依座位排序結算）；否則強制觸發直接依序排入。
 */
export function emit(s: FState, t: TrigCtx): void {
  t.seq = ++s.trigSeq;
  if (t.id === 'turnEnd') s.turnEndStarted = true;
  if (offerSeats(s, t).length) {
    push(s, { s: 'offer', trig: t });
    return;
  }
  const forced = collectTriggers(s, t).filter((h) => !h.optional);
  push(s, ...forced.map((h): Parameters<typeof push>[1] => ({ s: 'trigRun', seat: h.seat, skill: h.def.id, trig: t, cmd: null })));
}
