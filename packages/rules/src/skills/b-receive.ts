import { cardDef } from '@fogport/content';
import type { SeatId } from '@platform/game-sdk';
import { moveFromArea } from '../prim/area';
import { lookTop, putBottom, putTop } from '../prim/deck';
import { discardCards } from '../prim/hand';
import { bondSetup, viewIdentity } from '../prim/identity';
import { isForgeryCard, placeIntel } from '../prim/place';
import { differentColor, traits } from '../prim/traits';
import type { FxCtx, SkillImpl, SkillImplMap } from '../registry';
import type { CauseRef, FEvent, FState, TrigCtx } from '../types';
import { drawCards, isEncrypted, moveCard, rng, union } from '../util';

// 批次 B：收下／獲得的觸發、直接收下與放偽報、仇敵與雇主、取代收下。
// 可選觸發一律由核心開詢問窗口（offer）；這裡只提供條件（when／args／valid）與結算。
// 直接收下（placeIntel 的 via:'direct'）會繞過接收回應窗口；經典的放置（via:'place'）只觸發獲得類。

const causeOf = (ctx: FxCtx): CauseRef => ({ kind: 'skill', seat: ctx.act.by, id: ctx.act.skill });

/** 這張牌是不是真情報（青或琥，含雙色） */
const isTrueCard = (token: string): boolean => cardDef(token).intel.classes.some((c) => c === 'tide' || c === 'amber');

/** 把手牌放回牌庫頂（cards[0] 在最上面）。與 prim/deck 的 putTop 不同：來源是手牌，不是檢視區 */
function returnHandToTop(s: FState, seat: SeatId, cards: string[], ev: FEvent[]): void {
  const p = s.players[seat]!;
  const ok = [...new Set(cards)].filter((c) => p.hand.includes(c));
  if (!ok.length) return;
  for (const c of ok) {
    p.hand.splice(p.hand.indexOf(c), 1);
  }
  for (let i = ok.length - 1; i >= 0; i--) s.deck.push(ok[i]!);
  ev.push({ t: 'deck-put', seat, top: ok.length, bottom: 0, cards: [...ok] });
}

/** 從 target 的手牌隨機抽一張給 seat；只有雙方知道是哪張 */
function stealRandomCard(s: FState, seat: SeatId, target: SeatId, ev: FEvent[]): boolean {
  const hand = s.players[target]!.hand;
  if (!hand.length) return false;
  const c = rng(s).pick(hand);
  moveCard(s, target, seat, c, [seat, target]);
  ev.push({ t: 'take', seat, from: target, card: c });
  return true;
}

/** 讓 seat 知道 target 的整副手牌（檢視）：寫入 known 並送出私下可見的 look 事件 */
function viewHand(s: FState, seat: SeatId, target: SeatId, ev: FEvent[]): void {
  const hand = [...s.players[target]!.hand];
  if (!hand.length) return;
  for (const c of hand) s.known[c] = union(s.known[c] ?? [], [seat]);
  ev.push({ t: 'look', seat, zone: 'hand', owner: target, cards: hand });
}

/** 蓋起人物（c05.k2、c07.k2 的「蓋起自己」） */
function coverSelf(ctx: FxCtx): void {
  const p = ctx.s.players[ctx.act.by]!;
  if (!p.faceUp) return;
  p.faceUp = false;
  ctx.ev.push({ t: 'flip', seat: ctx.act.by, faceUp: false, character: p.character });
}

/** 存活玩家的座位（可排除自己） */
function aliveTargets(s: FState, excludeSelf: boolean, seat: SeatId): SeatId[] {
  return s.players.filter((p) => p.alive && (!excludeSelf || p.seat !== seat)).map((p) => p.seat);
}

/** 收下事件的收下者（觸發技能的觸發對象） */
const receiverOf = (t: TrigCtx | null): SeatId | null => t?.seat ?? null;

/** c05.b1（輕快，隱）：自己收下情報時，蓋起，從棄牌堆選一張不同顏色的暗傳直接收下 */
interface DiscardPickData {
  ids: string[];
}

const pickDiscardAsIntelImpl: SkillImpl = {
  effect: 'pickDiscardAsIntel',
  todo: false,
  meta: { tags: ['draw', 'info'] },
  args(v, _seat, at) {
    if (at.at !== 'offer') return [];
    const got = at.trig.card;
    if (!got) return [];
    return v.discard.some((c) => differentColor(c, got)) ? [{}] : [];
  },
  valid(s, _act, trig) {
    return !!trig?.card && s.discard.some((c) => differentColor(c, trig.card!));
  },
  resolve(ctx) {
    const t = ctx.trig;
    if (!t?.card) return ctx.fizzle('cond');
    const options = [...new Set(ctx.s.discard.filter((c) => differentColor(c, t.card!)))];
    if (!options.length) return ctx.fizzle('cond');
    if (ctx.phase === 0) {
      ctx.ask(
        ctx.act.by,
        { q: 'cards', zone: 'discard', owner: null, options, pickMin: 1, pickMax: 1, done: false, label: 'pickDiscardAsIntel' },
        1,
        { ids: options } satisfies DiscardPickData,
      );
      return;
    }
    const data = ctx.data as unknown as DiscardPickData | null;
    const card = String(ctx.answer?.[0] ?? '');
    if (!data?.ids.includes(card)) return ctx.fizzle('ref-gone');
    placeIntel(
      ctx.s,
      ctx.act.by,
      [{ card, from: 'discard' }],
      { by: ctx.act.by, via: 'direct', mode: 'sealed', cause: causeOf(ctx) },
      ctx.ev,
    );
  },
};

/** c06.b2（輕快，顯）：自己回合外他人收下真情報時，翻開，把手牌一張偽報指定一人直接收下 */
const forgeryOnRealAcceptImpl: SkillImpl = {
  effect: 'forgeryOnRealAccept',
  todo: false,
  meta: { tags: ['harm'], targetsHarm: true },
  args(v, seat) {
    return (v.players[seat]?.hand ?? []).some((c) => isForgeryCard(c)) && v.players.some((p) => p.alive) ? [{}] : [];
  },
  valid(s, act, trig) {
    return !!trig && trig.seat !== null && s.players[trig.seat]!.alive && hasForgery(s, act.by);
  },
  resolve(ctx) {
    const t = ctx.trig;
    if (!t) return ctx.fizzle('cond');
    const seat = ctx.act.by;
    if (ctx.phase === 0) {
      const options = ctx.s.players[seat]!.hand.filter((c) => isForgeryCard(c));
      if (!options.length) return ctx.fizzle('cond');
      ctx.ask(
        seat,
        { q: 'cards', zone: 'hand', owner: seat, options, pickMin: 1, pickMax: 1, done: false, label: 'forgeryOnRealAccept' },
        1,
      );
      return;
    }
    if (ctx.phase === 1) {
      const card = String(ctx.answer?.[0] ?? '');
      if (!ctx.s.players[seat]!.hand.includes(card) || !isForgeryCard(card)) return ctx.fizzle('ref-gone');
      const targets = aliveTargets(ctx.s, false, seat);
      ctx.ask(seat, { q: 'seats', options: targets, pickMin: 1, pickMax: 1, label: 'forgeryOnRealAcceptTarget' }, 2, card);
      return;
    }
    const card = String(ctx.data ?? '');
    const to = Number(ctx.answer?.[0]);
    if (!ctx.s.players[to]?.alive || !ctx.s.players[seat]!.hand.includes(card)) return ctx.fizzle('ref-gone');
    placeIntel(
      ctx.s,
      to,
      [{ card, from: 'hand', owner: seat }],
      { by: seat, via: 'direct', cause: causeOf(ctx) },
      ctx.ev,
    );
  },
};

/** 手牌中有沒有偽報 */
const hasForgery = (s: FState, seat: SeatId): boolean => s.players[seat]!.hand.some((c) => isForgeryCard(c));

/**
 * c10.b2（輕快，固定）：他人回合有人收下偽報時，改由你收下，然後抽 2 張。
 * 收下成立前的 receiving 事件才看得到牌（翻開後），也確保同一次收下只會被取代一次：
 * 第一次取代後 declared.seat 已不是事件上的收下者，其他人的 valid 會失敗。
 */
const takeForgeryInsteadImpl: SkillImpl = {
  effect: 'takeForgeryInstead',
  todo: false,
  on: ['receiving'],
  optional: true,
  meta: { tags: ['defense'] },
  // 預設每回合一次：事件掛鉤不經核心的主動技次數檢查，這裡自己擋
  when: (v, seat) => (v.players[seat]!.turnUses['c10.b2'] ?? 0) < 1,
  args: (v, seat, at) =>
    at.at === 'offer' && at.trig.id === 'receiving' && !!v.xmit?.declared && v.xmit.declared.seat !== seat ? [{}] : [],
  valid(s, act, trig) {
    const x = s.xmit;
    return !!trig && !!x?.declared && x.declared.seat === trig.seat && trig.seat !== act.by && isForgeryCard(x.card);
  },
  resolve(ctx) {
    const x = ctx.s.xmit;
    if (!x?.declared) return ctx.fizzle('cond');
    // 改由自己收下：commit 的最終收下者以 declared 為準
    x.declared = { seat: ctx.act.by, forced: true };
    drawCards(ctx.s, ctx.act.by, 2, ctx.ev);
  },
};

/** c12.b1（輕快，隱）：自己收下真情報時，蓋起，檢視牌庫頂 5 張：2 張放底，其餘任意順序放回頂 */
type ReorderData = {
  cards: string[];
  bottom: string[];
  order: string[];
};

const reorderDeckTopImpl: SkillImpl = {
  effect: 'reorderDeckTop',
  todo: false,
  meta: { tags: ['info', 'draw'] },
  args: (v) => (v.deckCount + v.discard.length > 0 ? [{}] : []),
  resolve(ctx) {
    const seat = ctx.act.by;
    const data = ctx.data as unknown as ReorderData | null;
    if (ctx.phase === 0) {
      const cards = lookTop(ctx.s, seat, 5, ctx.ev);
      if (!cards.length) return ctx.fizzle('cond');
      const n = Math.min(2, cards.length);
      ctx.ask(
        seat,
        { q: 'cards', zone: 'look', owner: seat, options: [...cards], pickMin: n, pickMax: n, done: false, label: 'reorderDeckBottom' },
        1,
        { cards, bottom: [], order: [] } satisfies ReorderData,
      );
      return;
    }
    if (!data) return ctx.fizzle('cond');
    if (ctx.phase === 1) {
      const bottom = (ctx.answer ?? []).map(String).filter((c) => data.cards.includes(c));
      if (bottom.length !== Math.min(2, data.cards.length)) return ctx.fizzle('cond');
      putBottom(ctx.s, seat, bottom, ctx.ev);
      const rest = data.cards.filter((c) => !bottom.includes(c));
      const next: ReorderData = { cards: data.cards, bottom, order: [] };
      if (rest.length <= 1) {
        if (rest.length) putTop(ctx.s, seat, rest, ctx.ev);
        return;
      }
      ctx.ask(
        seat,
        { q: 'cards', zone: 'look', owner: seat, options: rest, pickMin: 1, pickMax: 1, done: false, label: 'reorderDeckTop' },
        2,
        next,
      );
      return;
    }
    // phase ≥ 2：依序選出最上面的牌
    const order = [...data.order];
    const card = String(ctx.answer?.[0] ?? '');
    const rest = data.cards.filter((c) => !data.bottom.includes(c) && !order.includes(c));
    if (!rest.includes(card)) return ctx.fizzle('ref-gone');
    order.push(card);
    const left = rest.filter((c) => c !== card);
    if (left.length === 1) {
      order.push(left[0]!);
      putTop(ctx.s, seat, order, ctx.ev);
      return;
    }
    if (!left.length) {
      putTop(ctx.s, seat, order, ctx.ev);
      return;
    }
    ctx.ask(
      seat,
      { q: 'cards', zone: 'look', owner: seat, options: left, pickMin: 1, pickMax: 1, done: false, label: 'reorderDeckTop' },
      ctx.phase + 1,
      { ...data, order } satisfies ReorderData,
    );
  },
};

/** c12.b2（輕快，顯）：他人收下真情報時，翻開，從棄牌堆選一張偽報指定對方直接收下 */
const plantDiscardForgeryImpl: SkillImpl = {
  effect: 'plantDiscardForgery',
  todo: false,
  meta: { tags: ['harm'], targetsHarm: true },
  args: (v) => (v.discard.some((c) => isForgeryCard(c)) ? [{}] : []),
  valid(s, _act, trig) {
    return !!trig && trig.seat !== null && s.players[trig.seat]!.alive && s.discard.some((c) => isForgeryCard(c));
  },
  resolve(ctx) {
    const to = receiverOf(ctx.trig);
    if (to === null) return ctx.fizzle('cond');
    const options = [...new Set(ctx.s.discard.filter((c) => isForgeryCard(c)))];
    if (!options.length) return ctx.fizzle('cond');
    if (ctx.phase === 0) {
      ctx.ask(
        ctx.act.by,
        { q: 'cards', zone: 'discard', owner: null, options, pickMin: 1, pickMax: 1, done: false, label: 'plantDiscardForgery' },
        1,
        { to },
      );
      return;
    }
    const data = ctx.data as unknown as { to: SeatId } | null;
    const dest = data?.to ?? to;
    const card = String(ctx.answer?.[0] ?? '');
    if (!options.includes(card) || !ctx.s.players[dest]?.alive) return ctx.fizzle('ref-gone');
    placeIntel(ctx.s, dest, [{ card, from: 'discard' }], { by: ctx.act.by, via: 'direct', cause: causeOf(ctx) }, ctx.ev);
  },
};

/** c14.b1（輕快，固定）：開局指定一名仇敵；對方每收下一張偽報，你抽 2 張 */
const rivalForgeryDrawImpl: SkillImpl = {
  effect: 'rivalForgeryDraw',
  todo: false,
  meta: { tags: ['draw'] },
  args: () => [{}],
  when: (v, seat, t) => (t.id === 'gameStart' ? !v.players[seat]!.bond : v.players[seat]!.bond?.seat === t.seat),
  valid(s, act, trig) {
    if (!trig) return false;
    if (trig.id === 'gameStart') return s.players[act.by]!.bond === null;
    return s.players[act.by]!.bond?.seat === trig.seat && trig.cls.includes('forgery');
  },
  resolve(ctx) {
    const t = ctx.trig;
    if (!t) return ctx.fizzle('cond');
    if (t.id === 'gameStart') {
      if (ctx.phase === 0) {
        const options = aliveTargets(ctx.s, true, ctx.act.by);
        if (!options.length) return ctx.fizzle('cond');
        ctx.ask(ctx.act.by, { q: 'seats', options, pickMin: 1, pickMax: 1, label: 'rivalForgeryDraw' }, 1);
        return;
      }
      const to = Number(ctx.answer?.[0]);
      if (!bondSetup(ctx.s, ctx.act.by, 'nemesis', to, ctx.ev)) return ctx.fizzle('cond');
      return;
    }
    drawCards(ctx.s, ctx.act.by, 2, ctx.ev);
  },
};

/** c16.b2（輕快，固定）：他人收下你傳出的情報時，你抽 2 張並選 1 張手牌給對方 */
const drawGiveOnAcceptedImpl: SkillImpl = {
  effect: 'drawGiveOnAccepted',
  todo: false,
  meta: { tags: ['draw', 'help'] },
  args: () => [{}],
  valid: (_s, _act, trig) => !!trig && trig.seat !== null,
  resolve(ctx) {
    const to = receiverOf(ctx.trig);
    if (to === null) return ctx.fizzle('cond');
    const seat = ctx.act.by;
    if (ctx.phase === 0) {
      drawCards(ctx.s, seat, 2, ctx.ev);
      const hand = ctx.s.players[seat]!.hand;
      if (!hand.length) return;
      ctx.ask(
        seat,
        { q: 'cards', zone: 'hand', owner: seat, options: [...hand], pickMin: 1, pickMax: 1, done: false, label: 'drawGiveOnAccepted' },
        1,
        { to },
      );
      return;
    }
    const data = ctx.data as unknown as { to: SeatId } | null;
    const dest = data?.to ?? to;
    const card = String(ctx.answer?.[0] ?? '');
    if (!ctx.s.players[seat]!.hand.includes(card) || !ctx.s.players[dest]?.alive) return ctx.fizzle('ref-gone');
    moveCard(ctx.s, seat, dest, card, [seat, dest]);
    ctx.ev.push({ t: 'give', from: seat, to: dest, card });
  },
};

/**
 * c20.b1（輕快，固定）：開局指定一名雇主並檢視其身分；對方每收下偽報你棄 1 張手牌，
 * 每收下真情報你可抽 2 張。
 */
const employerBondImpl: SkillImpl = {
  effect: 'employerBond',
  todo: false,
  meta: { tags: ['draw', 'info'] },
  args: () => [{}],
  when: (v, seat, t) => (t.id === 'gameStart' ? !v.players[seat]!.bond : v.players[seat]!.bond?.seat === t.seat),
  valid(s, act, trig) {
    if (!trig) return false;
    if (trig.id === 'gameStart') return s.players[act.by]!.bond === null;
    return s.players[act.by]!.bond?.seat === trig.seat;
  },
  resolve(ctx) {
    const t = ctx.trig;
    if (!t) return ctx.fizzle('cond');
    const seat = ctx.act.by;
    if (t.id === 'gameStart') {
      if (ctx.phase === 0) {
        const options = aliveTargets(ctx.s, true, seat);
        if (!options.length) return ctx.fizzle('cond');
        ctx.ask(seat, { q: 'seats', options, pickMin: 1, pickMax: 1, label: 'employerBond' }, 1);
        return;
      }
      const to = Number(ctx.answer?.[0]);
      if (!bondSetup(ctx.s, seat, 'employer', to, ctx.ev)) return ctx.fizzle('cond');
      viewIdentity(ctx.s, seat, to, ctx.ev);
      return;
    }
    if (t.cls.includes('forgery')) {
      // 對方收下偽報：你棄 1 張手牌（強制；沒有手牌就什麼都不做）
      if (ctx.phase === 0) {
        const hand = ctx.s.players[seat]!.hand;
        if (!hand.length) return;
        ctx.ask(
          seat,
          { q: 'cards', zone: 'hand', owner: seat, options: [...hand], pickMin: 1, pickMax: 1, done: false, label: 'employerBondDiscard' },
          1,
        );
        return;
      }
      const card = String(ctx.answer?.[0] ?? '');
      if (!ctx.s.players[seat]!.hand.includes(card)) return ctx.fizzle('ref-gone');
      discardCards(ctx.s, seat, [card], 'effect', ctx.ev);
      return;
    }
    // 對方收下真情報：可抽 2 張
    if (ctx.phase === 0) {
      ctx.ask(seat, { q: 'option', options: ['draw', 'skip'], label: 'employerBondDraw' }, 1);
      return;
    }
    if (String(ctx.answer?.[0] ?? '') !== 'draw') return;
    drawCards(ctx.s, seat, 2, ctx.ev);
  },
};

/** c05.k2（經典 ○）：獲得偽報時，可在自己面前放 1 張偽報，再在任意數量的玩家面前各放 1 張情報，並蓋起自己 */
type ScatterData = {
  used: SeatId[];
};

const forgeryScatterImpl: SkillImpl = {
  effect: 'forgeryScatter',
  todo: false,
  meta: { tags: ['harm'], targetsHarm: true },
  args: () => [{}],
  resolve(ctx) {
    const seat = ctx.act.by;
    if (ctx.phase === 0) {
      const options = ctx.s.players[seat]!.hand.filter((c) => isForgeryCard(c));
      ctx.ask(
        seat,
        { q: 'cards', zone: 'hand', owner: seat, options, pickMin: 0, pickMax: 1, done: false, label: 'forgeryScatterSelf' },
        1,
      );
      return;
    }
    if (ctx.phase === 1) {
      const card = String(ctx.answer?.[0] ?? '');
      if (card && ctx.s.players[seat]!.hand.includes(card) && isForgeryCard(card)) {
        placeIntel(ctx.s, seat, [{ card, from: 'hand', owner: seat }], { by: seat, via: 'place', cause: causeOf(ctx) }, ctx.ev);
      }
      askScatterCard(ctx, seat, { used: [] }, 2);
      return;
    }
    const data = (ctx.data as unknown as ScatterData | null) ?? { used: [] };
    if (ctx.phase === 2) {
      // 選下一張要散出去的手牌；[] 代表完成
      const card = String(ctx.answer?.[0] ?? '');
      if (!card) return coverSelf(ctx);
      if (!ctx.s.players[seat]!.hand.includes(card)) return ctx.fizzle('ref-gone');
      const options = aliveTargets(ctx.s, false, seat).filter((x) => !data.used.includes(x));
      if (!options.length) return coverSelf(ctx);
      ctx.ask(seat, { q: 'seats', options, pickMin: 1, pickMax: 1, label: 'forgeryScatterSeat' }, 3, { used: data.used, card });
      return;
    }
    // phase 3：把剛才選的牌放到選定的玩家面前，然後繼續問下一張
    const d = ctx.data as unknown as (ScatterData & { card?: string }) | null;
    const card = String(d?.card ?? '');
    const to = Number(ctx.answer?.[0]);
    const used = d?.used ?? [];
    if (!card || !ctx.s.players[seat]!.hand.includes(card) || !ctx.s.players[to]?.alive || used.includes(to)) return ctx.fizzle('ref-gone');
    placeIntel(ctx.s, to, [{ card, from: 'hand', owner: seat }], { by: seat, via: 'place', cause: causeOf(ctx) }, ctx.ev);
    askScatterCard(ctx, seat, { used: [...used, to] }, 2);
  },
};

/** c05.k2 的散牌迴圈：一次選一張，[] 完成 */
function askScatterCard(ctx: FxCtx, seat: SeatId, data: ScatterData, nextPhase: number): void {
  const hand = ctx.s.players[seat]!.hand;
  if (!hand.length) return coverSelf(ctx);
  ctx.ask(
    seat,
    { q: 'cards', zone: 'hand', owner: seat, options: [...hand], pickMin: 0, pickMax: 1, done: true, label: 'forgeryScatterCard' },
    nextPhase,
    data,
  );
}

/** c07.k2（經典 ○）：你收下情報時，蓋起人物（強制） */
const coverOnAcceptImpl: SkillImpl = {
  effect: 'coverOnAccept',
  todo: false,
  meta: { tags: ['defense'] },
  args: () => [{}],
  resolve(ctx) {
    if (!ctx.s.players[ctx.act.by]!.faceUp) return ctx.fizzle('cond');
    coverSelf(ctx);
  },
};

/** c12.k1（經典 ○）：他人收下你傳出的真情報時，可從手牌放 1 張偽報到他面前 */
const plantForgeryOnAcceptImpl: SkillImpl = {
  effect: 'plantForgeryOnAccept',
  todo: false,
  meta: { tags: ['harm'], targetsHarm: true },
  args(v, seat) {
    return (v.players[seat]?.hand ?? []).some((c) => isForgeryCard(c)) ? [{}] : [];
  },
  valid(s, act, trig) {
    return !!trig && trig.seat !== null && s.players[trig.seat]!.alive && hasForgery(s, act.by);
  },
  resolve(ctx) {
    const to = receiverOf(ctx.trig);
    if (to === null) return ctx.fizzle('cond');
    const seat = ctx.act.by;
    const options = ctx.s.players[seat]!.hand.filter((c) => isForgeryCard(c));
    if (!options.length) return ctx.fizzle('cond');
    if (ctx.phase === 0) {
      ctx.ask(
        seat,
        { q: 'cards', zone: 'hand', owner: seat, options, pickMin: 1, pickMax: 1, done: false, label: 'plantForgeryOnAccept' },
        1,
        { to },
      );
      return;
    }
    const data = ctx.data as unknown as { to: SeatId } | null;
    const dest = data?.to ?? to;
    const card = String(ctx.answer?.[0] ?? '');
    if (!options.includes(card) || !ctx.s.players[dest]?.alive) return ctx.fizzle('ref-gone');
    placeIntel(ctx.s, dest, [{ card, from: 'hand', owner: seat }], { by: seat, via: 'place', cause: causeOf(ctx) }, ctx.ev);
  },
};

/** c12.k2（經典 ○）：獲得情報時，可抽 1 張。可選觸發：事件 gained → 詢問窗口 → 發動後結算 */
const drawOnGainImpl: SkillImpl = {
  effect: 'drawOnGain',
  todo: false,
  meta: { tags: ['draw'] },
  args: () => [{}],
  resolve(ctx) {
    drawCards(ctx.s, ctx.act.by, 1, ctx.ev);
  },
};

/** c13.k2（經典 ○）：有人收下你傳出的偽報時，可把他面前任一張情報收入手牌 */
const lootOnForgeryImpl: SkillImpl = {
  effect: 'lootOnForgery',
  todo: false,
  meta: { tags: ['info', 'draw'] },
  args(v, _seat, at) {
    if (at.at !== 'offer' || at.trig.seat === null) return [];
    return v.players[at.trig.seat]!.area.some((e) => !traits(e.card, v.ruleset).encrypted) ? [{}] : [];
  },
  valid(s, _act, trig) {
    const to = trig?.seat;
    return to !== null && to !== undefined && s.players[to]!.area.some((e) => !isEncrypted(s, e.card));
  },
  resolve(ctx) {
    const to = receiverOf(ctx.trig);
    if (to === null) return ctx.fizzle('cond');
    const options = ctx.s.players[to]!.area.map((e) => e.card).filter((c) => !isEncrypted(ctx.s, c));
    if (!options.length) return ctx.fizzle('cond');
    if (ctx.phase === 0) {
      ctx.ask(
        ctx.act.by,
        { q: 'cards', zone: 'area', owner: to, options, pickMin: 1, pickMax: 1, done: false, label: 'lootOnForgery' },
        1,
        { to, ids: options },
      );
      return;
    }
    const data = ctx.data as unknown as { to: SeatId; ids: string[] } | null;
    const card = String(ctx.answer?.[0] ?? '');
    if (!data?.ids.includes(card)) return ctx.fizzle('ref-gone');
    moveFromArea(ctx.s, data.to, card, 'hand', ctx.ev, { to: ctx.act.by });
  },
};

/** c13.k3（經典 ◎）：有人收下你傳出的情報時，把他面前 1 張真情報放到你面前 */
const reverseRealIntelImpl: SkillImpl = {
  effect: 'reverseRealIntel',
  todo: false,
  meta: { tags: ['harm'], targetsHarm: true },
  args(v, _seat, at) {
    if (at.at !== 'offer' || at.trig.seat === null) return [];
    return v.players[at.trig.seat]!.area.some((e) => isTrueCard(e.card)) ? [{}] : [];
  },
  valid(s, _act, trig) {
    const to = trig?.seat;
    return to !== null && to !== undefined && s.players[to]!.area.some((e) => isTrueCard(e.card) && !isEncrypted(s, e.card));
  },
  resolve(ctx) {
    const to = receiverOf(ctx.trig);
    if (to === null) return ctx.fizzle('cond');
    const options = ctx.s.players[to]!.area.map((e) => e.card).filter((c) => isTrueCard(c) && !isEncrypted(ctx.s, c));
    if (!options.length) return ctx.fizzle('cond');
    if (ctx.phase === 0) {
      ctx.ask(
        ctx.act.by,
        { q: 'cards', zone: 'area', owner: to, options, pickMin: 1, pickMax: 1, done: false, label: 'reverseRealIntel' },
        1,
        { to, ids: options },
      );
      return;
    }
    const data = ctx.data as unknown as { to: SeatId; ids: string[] } | null;
    const card = String(ctx.answer?.[0] ?? '');
    if (!data?.ids.includes(card) || !ctx.s.players[data.to]!.area.some((e) => e.card === card)) return ctx.fizzle('ref-gone');
    placeIntel(
      ctx.s,
      ctx.act.by,
      [{ card, from: 'area', owner: data.to }],
      { by: ctx.act.by, via: 'place', cause: causeOf(ctx) },
      ctx.ev,
    );
  },
};

/** c14.k1（經典 ○）：獲得偽報時，抽 3 張並選 1 張放回牌庫頂 */
const drawThreeReturnOneOnForgeryImpl: SkillImpl = {
  effect: 'drawThreeReturnOneOnForgery',
  todo: false,
  meta: { tags: ['draw'] },
  args: () => [{}],
  resolve(ctx) {
    const seat = ctx.act.by;
    if (ctx.phase === 0) {
      drawCards(ctx.s, seat, 3, ctx.ev);
      const hand = ctx.s.players[seat]!.hand;
      if (!hand.length) return;
      ctx.ask(
        seat,
        { q: 'cards', zone: 'hand', owner: seat, options: [...hand], pickMin: 1, pickMax: 1, done: false, label: 'drawThreeReturnOneOnForgery' },
        1,
      );
      return;
    }
    const card = String(ctx.answer?.[0] ?? '');
    if (!ctx.s.players[seat]!.hand.includes(card)) return ctx.fizzle('ref-gone');
    returnHandToTop(ctx.s, seat, [card], ctx.ev);
  },
};

/** c15.k1（經典 ○）：獲得偽報時，抽 2 張，然後可在一名玩家（可含自己）面前放 1 張偽報 */
const drawTwoPlantOneImpl: SkillImpl = {
  effect: 'drawTwoPlantOne',
  todo: false,
  meta: { tags: ['draw', 'harm'], targetsHarm: true },
  args: () => [{}],
  resolve(ctx) {
    const seat = ctx.act.by;
    if (ctx.phase === 0) {
      drawCards(ctx.s, seat, 2, ctx.ev);
      const options = ctx.s.players[seat]!.hand.filter((c) => isForgeryCard(c));
      ctx.ask(
        seat,
        { q: 'cards', zone: 'hand', owner: seat, options, pickMin: 0, pickMax: 1, done: false, label: 'drawTwoPlantOne' },
        1,
      );
      return;
    }
    if (ctx.phase === 1) {
      const card = String(ctx.answer?.[0] ?? '');
      if (!card) return;
      if (!ctx.s.players[seat]!.hand.includes(card) || !isForgeryCard(card)) return ctx.fizzle('ref-gone');
      ctx.ask(seat, { q: 'seats', options: aliveTargets(ctx.s, false, seat), pickMin: 1, pickMax: 1, label: 'drawTwoPlantOneTarget' }, 2, card);
      return;
    }
    const card = String(ctx.data ?? '');
    const to = Number(ctx.answer?.[0]);
    if (!ctx.s.players[to]?.alive || !ctx.s.players[seat]!.hand.includes(card)) return ctx.fizzle('ref-gone');
    placeIntel(ctx.s, to, [{ card, from: 'hand', owner: seat }], { by: seat, via: 'place', cause: causeOf(ctx) }, ctx.ev);
  },
};

/** c18.k1（經典 ○）：有人收下你傳出的偽報時，可抽任一人（可含自己）1 張手牌 */
const snatchOnForgeryImpl: SkillImpl = {
  effect: 'snatchOnForgery',
  todo: false,
  meta: { tags: ['draw', 'info'] },
  args(v) {
    return v.players.some((p) => p.alive && p.handCount > 0) ? [{}] : [];
  },
  valid(s) {
    return s.players.some((p) => p.alive && p.hand.length > 0);
  },
  resolve(ctx) {
    const seat = ctx.act.by;
    if (ctx.phase === 0) {
      const options = aliveTargets(ctx.s, false, seat).filter((x) => ctx.s.players[x]!.hand.length > 0);
      if (!options.length) return ctx.fizzle('cond');
      ctx.ask(seat, { q: 'seats', options, pickMin: 1, pickMax: 1, label: 'snatchOnForgery' }, 1);
      return;
    }
    const target = Number(ctx.answer?.[0]);
    if (!ctx.s.players[target]?.alive || !ctx.s.players[target]!.hand.length) return ctx.fizzle('ref-gone');
    stealRandomCard(ctx.s, seat, target, ctx.ev);
  },
};

/** c18.k2（經典 ○）：你獲得他人傳出的偽報時，可檢視任一人手牌並隨機抽其 1 張 */
const peekAndTakeOnForgeryImpl: SkillImpl = {
  effect: 'peekAndTakeOnForgery',
  todo: false,
  meta: { tags: ['info', 'draw'] },
  on: ['gained'],
  // 只有「他人傳出」的偽報：不含技能直接放到面前的牌（gained 的 by＝origin）
  when: (_v, seat, t) => t.via === 'xmit' && t.by !== null && t.by !== seat,
  args(v) {
    return v.players.some((p) => p.alive && p.handCount > 0) ? [{}] : [];
  },
  valid(s, _act, trig) {
    return trig?.via === 'xmit' && trig.by !== null && trig.by !== trig.seat && s.players.some((p) => p.alive && p.hand.length > 0);
  },
  resolve(ctx) {
    const seat = ctx.act.by;
    if (ctx.phase === 0) {
      const options = aliveTargets(ctx.s, false, seat).filter((x) => ctx.s.players[x]!.hand.length > 0);
      if (!options.length) return ctx.fizzle('cond');
      ctx.ask(seat, { q: 'seats', options, pickMin: 1, pickMax: 1, label: 'peekAndTakeOnForgery' }, 1);
      return;
    }
    const target = Number(ctx.answer?.[0]);
    if (!ctx.s.players[target]?.alive || !ctx.s.players[target]!.hand.length) return ctx.fizzle('ref-gone');
    viewHand(ctx.s, seat, target, ctx.ev);
    stealRandomCard(ctx.s, seat, target, ctx.ev);
  },
};

/** c20.k1（經典 ○）：有人收下你傳出的偽報時，你抽 2 張，並可在他面前放 1 張偽報 */
const comboOnForgeryImpl: SkillImpl = {
  effect: 'comboOnForgery',
  todo: false,
  meta: { tags: ['draw', 'harm'], targetsHarm: true },
  args: () => [{}],
  valid(s, _act, trig) {
    return !!trig && trig.seat !== null && s.players[trig.seat]!.alive;
  },
  resolve(ctx) {
    const to = receiverOf(ctx.trig);
    if (to === null) return ctx.fizzle('cond');
    const seat = ctx.act.by;
    if (ctx.phase === 0) {
      drawCards(ctx.s, seat, 2, ctx.ev);
      const options = ctx.s.players[seat]!.hand.filter((c) => isForgeryCard(c));
      ctx.ask(
        seat,
        { q: 'cards', zone: 'hand', owner: seat, options, pickMin: 0, pickMax: 1, done: false, label: 'comboOnForgery' },
        1,
        { to },
      );
      return;
    }
    const data = ctx.data as unknown as { to: SeatId } | null;
    const dest = data?.to ?? to;
    const card = String(ctx.answer?.[0] ?? '');
    if (!card) return;
    if (!ctx.s.players[seat]!.hand.includes(card) || !isForgeryCard(card) || !ctx.s.players[dest]?.alive) return ctx.fizzle('ref-gone');
    placeIntel(ctx.s, dest, [{ card, from: 'hand', owner: seat }], { by: seat, via: 'place', cause: causeOf(ctx) }, ctx.ev);
  },
};

/** c23.k3（經典 ◎）：你獲得偽報時，可從手牌放任意張情報在自己面前 */
const plantIntelOnForgeryImpl: SkillImpl = {
  effect: 'plantIntelOnForgery',
  todo: false,
  meta: { tags: ['info'] },
  args: () => [{}],
  resolve(ctx) {
    const seat = ctx.act.by;
    if (ctx.phase === 0) {
      const hand = ctx.s.players[seat]!.hand;
      if (!hand.length) return;
      ctx.ask(
        seat,
        { q: 'cards', zone: 'hand', owner: seat, options: [...hand], pickMin: 0, pickMax: 1, done: true, label: 'plantIntelOnForgery' },
        1,
      );
      return;
    }
    const card = String(ctx.answer?.[0] ?? '');
    if (!card) return; // []＝完成
    if (!ctx.s.players[seat]!.hand.includes(card)) return ctx.fizzle('ref-gone');
    placeIntel(ctx.s, seat, [{ card, from: 'hand', owner: seat }], { by: seat, via: 'place', cause: causeOf(ctx) }, ctx.ev);
    const rest = ctx.s.players[seat]!.hand;
    if (!rest.length) return;
    ctx.ask(
      seat,
      { q: 'cards', zone: 'hand', owner: seat, options: [...rest], pickMin: 0, pickMax: 1, done: true, label: 'plantIntelOnForgery' },
      ctx.phase + 1,
    );
  },
};

export const SKILLS_B: SkillImplMap = {
  // c05.b1
  pickDiscardAsIntel: pickDiscardAsIntelImpl,
  // c06.b2
  forgeryOnRealAccept: forgeryOnRealAcceptImpl,
  // c10.b2
  takeForgeryInstead: takeForgeryInsteadImpl,
  // c12.b1
  reorderDeckTop: reorderDeckTopImpl,
  // c12.b2
  plantDiscardForgery: plantDiscardForgeryImpl,
  // c14.b1
  rivalForgeryDraw: rivalForgeryDrawImpl,
  // c16.b2
  drawGiveOnAccepted: drawGiveOnAcceptedImpl,
  // c20.b1
  employerBond: employerBondImpl,
  // c05.k2
  forgeryScatter: forgeryScatterImpl,
  // c07.k2
  coverOnAccept: coverOnAcceptImpl,
  // c12.k1
  plantForgeryOnAccept: plantForgeryOnAcceptImpl,
  // c12.k2
  drawOnGain: drawOnGainImpl,
  // c13.k2
  lootOnForgery: lootOnForgeryImpl,
  // c13.k3
  reverseRealIntel: reverseRealIntelImpl,
  // c14.k1
  drawThreeReturnOneOnForgery: drawThreeReturnOneOnForgeryImpl,
  // c15.k1
  drawTwoPlantOne: drawTwoPlantOneImpl,
  // c18.k1
  snatchOnForgery: snatchOnForgeryImpl,
  // c18.k2
  peekAndTakeOnForgery: peekAndTakeOnForgeryImpl,
  // c20.k1
  comboOnForgery: comboOnForgeryImpl,
  // c23.k3
  plantIntelOnForgery: plantIntelOnForgeryImpl,
};
