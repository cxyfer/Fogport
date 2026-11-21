import type { SeatId } from '@platform/game-sdk';
import { EXTRA_MISSION_EXCLUDE } from '../missions';
import { burnFromArea } from '../prim/burn';
import { drawExtraMission, revealIdentity, swapIdentityOnElim } from '../prim/identity';
import { hasTurnFlag, setTurnFlag } from '../prim/phase';
import { forgeryOptions, isForgeryCard, placeForgeries, placeIntel } from '../prim/place';
import { markRescued } from '../prim/rescue';
import { isGender } from '../prim/modifiers';
import type { FxCtx, SkillImpl, SkillImplMap } from '../registry';
import { skillsOf } from '../skillstate';
import type { Act, CauseRef, FState, Json } from '../types';
import { aliveSeats, counts, drawCards, handCountOf, moveCard } from '../util';

// 批次 D：出局與勝負：出局觸發、救援、抗出局、換身分、性別、宣告勝利掛鉤、輸掉遊戲。
// 核心已實作出局管線與輸贏管線；這裡只訂閱事件、使用原語，不重寫管線。

/** 技能造成的一次效果：親手與出局原因的來源 */
const skillCause = (act: Act): CauseRef => ({ kind: 'skill', seat: act.by, id: act.skill });

const dataOf = <T extends Record<string, Json>>(data: Json): Partial<T> => (data && typeof data === 'object' && !Array.isArray(data) ? (data as T) : {});

/** c11.k2（經典 ○）：另一人出局時，抽 4 張並選 1 張手牌給任一人。 */
const drawFourGiveOneImpl: SkillImpl = {
  effect: 'drawFourGiveOne',
  todo: false,
  meta: { tags: ['draw', 'help'] },
  args: () => [{}],
  resolve(ctx) {
    const { s, ev, act } = ctx;
    if (ctx.phase === 0) {
      drawCards(s, act.by, 4, ev);
      const hand = s.players[act.by]!.hand;
      if (!hand.length) return;
      ctx.ask(act.by, { q: 'cards', zone: 'hand', owner: act.by, options: [...hand], pickMin: 1, pickMax: 1, done: false, label: 'giveCard' }, 1);
    } else if (ctx.phase === 1) {
      const card = String(ctx.answer![0]);
      const alive = aliveSeats(s);
      ctx.ask(act.by, { q: 'seats', options: alive, pickMin: 1, pickMax: 1, label: 'giveTo' }, 2, card);
    } else {
      const to = Number(ctx.answer![0]);
      const card = String(ctx.data);
      if (to === act.by || !s.players[act.by]!.hand.includes(card)) return;
      moveCard(s, act.by, to, card, [act.by, to]);
      ev.push({ t: 'give', from: act.by, to, card });
    }
  },
};

/** c07.b2（輕快固定）：你出局時，可選 1 張手牌當情報指定一人直接收下 */
const dyingHandIntelImpl: SkillImpl = {
  effect: 'dyingHandIntel',
  todo: false,
  meta: { tags: ['help'] },
  args: () => [{}],
  when: (v, seat) => handCountOf(v, seat) > 0,
  valid: (s, act) => s.players[act.by]!.hand.length > 0,
  resolve(ctx) {
    const { s, ev, act } = ctx;
    if (ctx.phase === 0) {
      const hand = s.players[act.by]!.hand;
      if (!hand.length) return ctx.fizzle('cond');
      ctx.ask(act.by, { q: 'cards', zone: 'hand', owner: act.by, options: [...hand], pickMin: 1, pickMax: 1, done: false, label: 'dyingCard' }, 1);
    } else if (ctx.phase === 1) {
      const card = String(ctx.answer![0]);
      if (!s.players[act.by]!.hand.includes(card)) return ctx.fizzle('ref-gone');
      ctx.ask(act.by, { q: 'seats', options: aliveSeats(s), pickMin: 1, pickMax: 1, label: 'dyingTo' }, 2, card);
    } else {
      const to = Number(ctx.answer![0]);
      const card = String(ctx.data);
      placeIntel(s, to, [{ card, from: 'hand', owner: act.by }], { by: act.by, via: 'direct', cause: skillCause(act) }, ev);
    }
  },
};

/** c21.b2（輕快固定）：開局抽一張人物牌當額外任務（排除名單由 missions 帶入，適用所有身分） */
const secretMissionImpl: SkillImpl = {
  effect: 'secretMission',
  todo: false,
  meta: { tags: ['info'] },
  resolve(ctx) {
    drawExtraMission(ctx.s, ctx.act.by, EXTRA_MISSION_EXCLUDE);
  },
};

/** c01.k3（經典 ○）：你出局時，可把手中最多 2 張牌當情報放到一人面前 */
const legacyIntelImpl: SkillImpl = {
  effect: 'legacyIntel',
  todo: false,
  meta: { tags: ['help'] },
  args: () => [{}],
  when: (v, seat) => handCountOf(v, seat) > 0,
  valid: (s, act) => s.players[act.by]!.hand.length > 0,
  resolve(ctx) {
    const { s, ev, act } = ctx;
    if (ctx.phase === 0) {
      const hand = s.players[act.by]!.hand;
      if (!hand.length) return ctx.fizzle('cond');
      ctx.ask(act.by, { q: 'cards', zone: 'hand', owner: act.by, options: [...hand], pickMin: 1, pickMax: 2, done: false, label: 'legacyCards' }, 1);
    } else if (ctx.phase === 1) {
      const cards = (ctx.answer ?? []).map(String);
      if (!cards.length || cards.some((c) => !s.players[act.by]!.hand.includes(c))) return ctx.fizzle('ref-gone');
      ctx.ask(act.by, { q: 'seats', options: aliveSeats(s), pickMin: 1, pickMax: 1, label: 'legacyTo' }, 2, { cards });
    } else {
      const to = Number(ctx.answer![0]);
      const { cards = [] } = dataOf<{ cards: string[] }>(ctx.data);
      placeIntel(s, to, cards.map((card) => ({ card, from: 'hand', owner: act.by })), { by: act.by, via: 'place', cause: skillCause(act) }, ev);
    }
  },
};

/** c06.k2（經典 ○）：另一人出局時，可在一人面前放最多 2 張偽報（同時放置） */
const plantForgeriesOnOutImpl: SkillImpl = {
  effect: 'plantForgeriesOnOut',
  todo: false,
  meta: { tags: ['harm'], targetsHarm: true },
  args: () => [{}],
  valid: (s, act) => forgeryOptions(s, 'hand', act.by).length > 0,
  resolve(ctx) {
    const { s, ev, act } = ctx;
    if (ctx.phase === 0) {
      const options = forgeryOptions(s, 'hand', act.by);
      if (!options.length) return ctx.fizzle('cond');
      ctx.ask(act.by, { q: 'cards', zone: 'hand', owner: act.by, options, pickMin: 1, pickMax: 2, done: false, label: 'outForgeryCards' }, 1);
    } else if (ctx.phase === 1) {
      const cards = (ctx.answer ?? []).map(String).filter((c) => s.players[act.by]!.hand.includes(c) && isForgeryCard(c));
      if (!cards.length) return ctx.fizzle('ref-gone');
      ctx.ask(act.by, { q: 'seats', options: aliveSeats(s), pickMin: 1, pickMax: 1, label: 'outForgeryTo' }, 2, { cards });
    } else {
      const to = Number(ctx.answer![0]);
      const { cards = [] } = dataOf<{ cards: string[] }>(ctx.data);
      if (!placeForgeries(s, to, cards, 'hand', act.by, { by: act.by, via: 'place', cause: skillCause(act) }, ev)) ctx.fizzle('ref-gone');
    }
  },
};

/** 可以使用額外檢視的 c10.k3（限定技，未用過且狀態符合） */
function deepLookDef(s: FState, seat: SeatId) {
  const p = s.players[seat]!;
  const ref = skillsOf(s, seat).find((r) => r.def.effect === 'deepLook');
  if (!ref || p.gameUses.includes(ref.def.id)) return null;
  if (ref.def.requires === 'open' ? !p.faceUp : p.faceUp) return null;
  return ref.def;
}

/** c10.k2 的目標：其他存活、手牌不為空的玩家 */
const gambitTargets = (s: FState, me: SeatId) => aliveSeats(s).filter((x) => x !== me && s.players[x]!.hand.length > 0);

function askGambitTarget(ctx: FxCtx): void {
  const options = gambitTargets(ctx.s, ctx.act.by);
  if (!options.length) return ctx.fizzle('cond');
  ctx.ask(ctx.act.by, { q: 'seats', options, pickMin: 1, pickMax: 1, label: 'lastGambitTarget' }, 3);
}

/**
 * c10.k2（經典 ○）：你出局時，可檢視另一人手牌，把其中 1 張當情報放到任一人面前。
 * 另外掛上 c10.k3（限定）：發動時先多檢視任一人手牌一輪（0/0 的選牌問題只展示選項給檢視者）。
 */
const lastGambitImpl: SkillImpl = {
  effect: 'lastGambit',
  todo: false,
  meta: { tags: ['info', 'harm'], targetsHarm: true },
  args: () => [{}],
  resolve(ctx) {
    const { s, ev, act } = ctx;
    const me = act.by;
    if (ctx.phase === 0) {
      const def = deepLookDef(s, me);
      const options = aliveSeats(s).filter((x) => x !== me);
      if (!def || !options.length) return askGambitTarget(ctx);
      ctx.ask(me, { q: 'seats', options, pickMin: 1, pickMax: 1, label: 'deepLookTarget' }, 1);
      return;
    }
    if (ctx.phase === 1) {
      const target = Number(ctx.answer![0]);
      const hand = s.players[target]?.hand ?? [];
      ctx.ask(me, { q: 'cards', zone: 'hand', owner: target, options: [...hand], pickMin: 0, pickMax: 0, done: false, label: 'deepLookHand' }, 2, { look: target });
      return;
    }
    if (ctx.phase === 2) {
      const def = deepLookDef(s, me);
      if (def) s.players[me]!.gameUses.push(def.id);
      return askGambitTarget(ctx);
    }
    if (ctx.phase === 3) {
      const target = Number(ctx.answer![0]);
      const hand = s.players[target]?.alive ? s.players[target]!.hand : [];
      if (!hand.length) return ctx.fizzle('cond');
      ctx.ask(me, { q: 'cards', zone: 'hand', owner: target, options: [...hand], pickMin: 1, pickMax: 1, done: false, label: 'lastGambitCard' }, 4, { target });
      return;
    }
    if (ctx.phase === 4) {
      const { target = -1 } = dataOf<{ target: number }>(ctx.data);
      const card = String(ctx.answer![0]);
      if (!s.players[target]?.hand.includes(card)) return ctx.fizzle('ref-gone');
      ctx.ask(me, { q: 'seats', options: aliveSeats(s), pickMin: 1, pickMax: 1, label: 'lastGambitTo' }, 5, { target, card });
      return;
    }
    const { target = -1, card = '' } = dataOf<{ target: number; card: string }>(ctx.data);
    const to = Number(ctx.answer![0]);
    placeIntel(s, to, [{ card, from: 'hand', owner: target }], { by: me, via: 'place', cause: skillCause(act) }, ev);
  },
};

/**
 * c10.k3（經典 ◎，常駐）：發動後著時，先多檢視一名玩家的手牌。
 * 由 lastGambit 在結算時呼叫，這裡不自行訂閱事件（on: [] 讓它單獨存在時不生效）。
 */
const deepLookImpl: SkillImpl = {
  effect: 'deepLook',
  todo: false,
  meta: { tags: ['info'] },
  on: [],
};

/** c14.k2（經典 ○）：一名女性即將出局時，可翻開身分並焚毀她面前所有偽報救她（不能救自己） */
const rescueFemaleImpl: SkillImpl = {
  effect: 'rescueFemale',
  todo: false,
  meta: { tags: ['help'] },
  args: () => [{}],
  when: (v, seat, t) => t.seat !== null && t.seat !== seat && isGender(v, t.seat, 'female'),
  valid(s, act, trig) {
    const victim = trig?.seat;
    if (victim === null || victim === undefined || victim === act.by) return false;
    const p = s.players[victim]!;
    return p.alive && counts(p.area).forgery >= 3 && isGender(s, victim, 'female');
  },
  resolve(ctx) {
    const victim = ctx.trig?.seat;
    if (victim === null || victim === undefined) return ctx.fizzle('cond');
    const { s, ev, act } = ctx;
    if (!s.players[act.by]!.idRevealed) revealIdentity(s, act.by, ev);
    for (const e of [...s.players[victim]!.area]) if (isForgeryCard(e.card)) burnFromArea(s, victim, e.card, act.by, ev, true);
    // 偽報少於 3 張＝撤銷出局；由技能記下救援者（管線不再重複記 by＝null）
    if (counts(s.players[victim]!.area).forgery < 3) markRescued(s, victim, act.by, ev);
  },
};

/** c14.k3（經典 ◎）：一名男性出局時，取得他所有手牌 */
const inheritMaleHandImpl: SkillImpl = {
  effect: 'inheritMaleHand',
  todo: false,
  meta: { tags: ['draw'] },
  args: () => [{}],
  when: (v, seat, t) => t.seat !== null && t.seat !== seat && isGender(v, t.seat, 'male') && handCountOf(v, t.seat) > 0,
  resolve(ctx) {
    const victim = ctx.trig?.seat;
    if (victim === null || victim === undefined) return ctx.fizzle('cond');
    const { s, ev, act } = ctx;
    const hand = [...s.players[victim]!.hand];
    if (!hand.length) return ctx.fizzle('cond');
    for (const card of hand) {
      moveCard(s, victim, act.by, card, [act.by, victim]);
      ev.push({ t: 'give', from: victim, to: act.by, card });
    }
  },
};

/**
 * c15.k2（經典 ◎，常駐）：你獲得第 3 張偽報時，先判勝利、最後才判出局。
 * 常駐掛鉤在出局判定前的查詢點生效；限定次數在 beforeElim 的強制鉤子中記下。
 */
const heroicOrderImpl: SkillImpl = {
  effect: 'heroicOrder',
  todo: false,
  meta: { tags: ['defense'] },
  on: ['beforeElim'],
  resolve(ctx) {
    const p = ctx.s.players[ctx.act.by]!;
    // 只有「偽報達 3 張」才是這個技能的條件；強制出局（例如自己造成的出局）不消耗限定次數
    if (!ctx.act.skill || counts(p.area).forgery < 3) return;
    if (!p.gameUses.includes(ctx.act.skill)) p.gameUses.push(ctx.act.skill);
  },
  mods: {
    winBeforeElim: (m, seat) =>
      seat === m.owner && counts(m.s.players[seat]!.area).forgery >= 3 && !m.s.players[seat]!.gameUses.includes(m.skill.id),
    triggersBeforeCheck: (m, seat) =>
      seat === m.owner && counts(m.s.players[seat]!.area).forgery >= 3 && !m.s.players[seat]!.gameUses.includes(m.skill.id),
  },
};

/** c16.k3（經典 ○）：你宣告勝利時，選一位女性一同勝利（只屬於她個人） */
const winWithFemaleImpl: SkillImpl = {
  effect: 'winWithFemale',
  todo: false,
  meta: { tags: ['help'] },
  mods: {
    coWinCandidates: (m, seat, winners) =>
      aliveSeats(m.s).filter((x) => x !== seat && !winners.includes(x) && isGender(m.s, x, 'female')),
  },
};

/** c17.k2（經典 ○）：一人出局時，可檢視其手牌，把其中 1 張加入手牌或當情報 */
const lootEliminatedImpl: SkillImpl = {
  effect: 'lootEliminated',
  todo: false,
  meta: { tags: ['draw', 'info'] },
  args: () => [{}],
  when: (v, _seat, t) => t.seat !== null && handCountOf(v, t.seat) > 0,
  resolve(ctx) {
    const { s, ev, act } = ctx;
    const victim = ctx.trig?.seat;
    if (victim === null || victim === undefined) return ctx.fizzle('cond');
    if (ctx.phase === 0) {
      const hand = s.players[victim]!.hand;
      if (!hand.length) return ctx.fizzle('cond');
      ctx.ask(act.by, { q: 'cards', zone: 'hand', owner: victim, options: [...hand], pickMin: 1, pickMax: 1, done: false, label: 'lootCard' }, 1);
    } else if (ctx.phase === 1) {
      const card = String(ctx.answer![0]);
      if (!s.players[victim]!.hand.includes(card)) return ctx.fizzle('ref-gone');
      ctx.ask(act.by, { q: 'option', options: ['hand', 'intel'], label: 'lootMode' }, 2, { card });
    } else if (ctx.phase === 2) {
      const { card = '' } = dataOf<{ card: string }>(ctx.data);
      const mode = String(ctx.answer![0]);
      if (mode === 'hand') {
        if (!s.players[victim]!.hand.includes(card)) return ctx.fizzle('ref-gone');
        moveCard(s, victim, act.by, card, [act.by, victim]);
        ev.push({ t: 'give', from: victim, to: act.by, card });
        return;
      }
      ctx.ask(act.by, { q: 'seats', options: aliveSeats(s), pickMin: 1, pickMax: 1, label: 'lootTo' }, 3, { card });
    } else {
      const { card = '' } = dataOf<{ card: string }>(ctx.data);
      const to = Number(ctx.answer![0]);
      placeIntel(s, to, [{ card, from: 'hand', owner: victim }], { by: act.by, via: 'place', cause: skillCause(act) }, ev);
    }
  },
};

/** c19.k1（經典 ○）：此人物視為男性，也視為女性 */
const bothGendersImpl: SkillImpl = {
  effect: 'bothGenders',
  todo: false,
  meta: { tags: ['info'] },
  mods: {
    genderOverride: (m, seat) => (seat === m.owner ? ['male', 'female'] : null),
  },
};

/** c21.k2（經典 ○）：另一人出局時，在他翻開身分前，移出自己的身分牌並取得他的身分牌 */
const succeedIdentityImpl: SkillImpl = {
  effect: 'succeedIdentity',
  todo: false,
  meta: { tags: ['defense'] },
  // 核心在 elimPreReveal 階段詢問；內容層的 eliminationPending 只在一般情況下轉接，這裡以 on 覆寫
  on: ['elimPreReveal'],
  args: () => [{}],
  when: (_v, seat, t) => t.seat !== null && t.seat !== seat,
  valid(s, act, trig) {
    const dead = trig?.seat;
    if (dead === null || dead === undefined || dead === act.by) return false;
    const a = s.players[act.by]!;
    const d = s.players[dead]!;
    return a.alive && a.origIdentity === null && d.alive && d.idTakenBy === null && !d.idRevealed;
  },
  resolve(ctx) {
    const dead = ctx.trig?.seat;
    if (dead === null || dead === undefined) return ctx.fizzle('cond');
    if (!swapIdentityOnElim(ctx.s, ctx.act.by, dead, ctx.ev)) ctx.fizzle('cond');
  },
};

const FORGERY_IMMUNE_FLAG = 'forgeryImmune';

/**
 * c24.k3（經典 ◎，主動，任何時機）：本回合獲得偽報不會出局；回合結束時焚毀本回合獲得的所有偽報。
 * 出局抑制走 ModHooks.elimSuppressed，回合結束的焚毀用強制事件鉤子。
 */
const forgeryImmunityTurnImpl: SkillImpl = {
  effect: 'forgeryImmunityTurn',
  todo: false,
  meta: { tags: ['defense'] },
  on: ['turnEnd'],
  args: () => [{}],
  when: (v, seat, t) => t.id === 'turnEnd' && hasTurnFlag(v.players[seat]!, FORGERY_IMMUNE_FLAG),
  valid(s, act, trig) {
    const p = s.players[act.by]!;
    // 回合結束的強制鉤子只在旗標存在時成立；主動發動時不能已用過或已有 3 張偽報
    if (trig?.id === 'turnEnd') return hasTurnFlag(p, FORGERY_IMMUNE_FLAG);
    return p.alive && !hasTurnFlag(p, FORGERY_IMMUNE_FLAG) && counts(p.area).forgery < 3;
  },
  resolve(ctx) {
    const { s, ev, act } = ctx;
    const p = s.players[act.by]!;
    if (ctx.trig?.id === 'turnEnd') {
      const gained = [...new Set(p.gainedThisTurn)].filter((c) => p.area.some((e) => e.card === c) && isForgeryCard(c));
      for (const card of gained) burnFromArea(s, act.by, card, act.by, ev, true);
      p.turnFlags = p.turnFlags.filter((f) => f !== FORGERY_IMMUNE_FLAG);
      return;
    }
    setTurnFlag(s, act.by, FORGERY_IMMUNE_FLAG);
  },
  mods: {
    elimSuppressed: (m, seat) => seat === m.owner && hasTurnFlag(m.s.players[seat]!, FORGERY_IMMUNE_FLAG),
  },
};

// 批次 D：15 個技能效果全部實作；c19 的固定規則（情報區達 6 張輸掉遊戲）由核心在經典的判定點處理。
export const SKILLS_D: SkillImplMap = {
  dyingHandIntel: dyingHandIntelImpl, // c07.b2
  secretMission: secretMissionImpl, // c21.b2
  legacyIntel: legacyIntelImpl, // c01.k3
  plantForgeriesOnOut: plantForgeriesOnOutImpl, // c06.k2
  lastGambit: lastGambitImpl, // c10.k2
  deepLook: deepLookImpl, // c10.k3
  drawFourGiveOne: drawFourGiveOneImpl, // c11.k2
  rescueFemale: rescueFemaleImpl, // c14.k2
  inheritMaleHand: inheritMaleHandImpl, // c14.k3
  heroicOrder: heroicOrderImpl, // c15.k2
  // c16.k3：winClaim 事件尚未 emit（ENGINE_DESIGN §11.9），以 coWinCandidates 掛鉤實作
  winWithFemale: winWithFemaleImpl, // c16.k3
  lootEliminated: lootEliminatedImpl, // c17.k2
  bothGenders: bothGendersImpl, // c19.k1
  succeedIdentity: succeedIdentityImpl, // c21.k2
  forgeryImmunityTurn: forgeryImmunityTurnImpl, // c24.k3
};
