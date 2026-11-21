import type { SeatId } from '@platform/game-sdk';
import { discardCards } from '../prim/hand';
import { isForgeryCard, placeForgeries } from '../prim/place';
import type { SkillImpl, SkillImplMap } from '../registry';
import type { FEvent, FState } from '../types';
import { allSeats, drawCards, handCountOf, moveCard, removeFromHand, rng } from '../util';

// 批次 F：對牌的使用、被指定、焚毀、棄牌、手牌為空的反應（觸發）。
// 可選觸發一律由核心開詢問窗口（offer）；這裡只提供條件（when／relation／valid）與結算。

/** 把手牌放回牌庫頂（cards[0] 在最上面）。與 prim/deck 的 putTop 不同：來源是手牌，不是檢視區 */
function returnHandToTop(s: FState, seat: SeatId, cards: string[], ev: FEvent[]): void {
  const p = s.players[seat]!;
  const ok = [...new Set(cards)].filter((c) => p.hand.includes(c));
  if (!ok.length) return;
  for (const c of ok) removeFromHand(p, c);
  for (let i = ok.length - 1; i >= 0; i--) s.deck.push(ok[i]!);
  // 牌進牌庫後只有放回的人知道是哪幾張（deck-put 的 redact 會遮蔽）
  ev.push({ t: 'deck-put', seat, top: ok.length, bottom: 0, cards: [...ok] });
}

/** 從棄牌堆取一張到 seat 的手牌（公開的牌，所有人知道它在手上） */
function takeFromDiscard(s: FState, seat: SeatId, card: string, ev: FEvent[], from: SeatId): boolean {
  const i = s.discard.lastIndexOf(card);
  if (i < 0) return false;
  s.discard.splice(i, 1);
  s.players[seat]!.hand.push(card);
  s.known[card] = allSeats(s);
  ev.push({ t: 'take', seat, from, card });
  return true;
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

/** c08.b1（輕快，隱）：他人使用作廢或窺鏡時，蓋起並抽 1 張。蓋起由核心依 requires 處理 */
const drawOnVoidPeekImpl: SkillImpl = {
  effect: 'drawOnVoidPeek',
  todo: false,
  meta: { tags: ['draw'] },
  args: () => [{}],
  resolve(ctx) {
    drawCards(ctx.s, ctx.act.by, 1, ctx.ev);
  },
};

/** c11.b1（輕快，隱）：被他人使用探口風、急件、挑撥、抄檢時，蓋起並抽 1 張 */
const drawWhenTargetedImpl: SkillImpl = {
  effect: 'drawWhenTargeted',
  todo: false,
  meta: { tags: ['draw'] },
  args: () => [{}],
  // 自己指定自己不算「被他人使用」
  when: (_v, seat, t) => t.by !== seat,
  resolve(ctx) {
    drawCards(ctx.s, ctx.act.by, 1, ctx.ev);
  },
};

/** c17.b1（輕快，固定）：自己的情報被焚毀時抽 1 張；他人的情報被焚毀時可收入手牌 */
const salvageBurnedImpl: SkillImpl = {
  effect: 'salvageBurned',
  todo: false,
  meta: { tags: ['draw', 'info'] },
  args: () => [{}],
  valid(s, act, trig) {
    if (!trig) return false;
    if (trig.seat === act.by) return true;
    return !!trig.card && s.discard.includes(trig.card);
  },
  resolve(ctx) {
    const t = ctx.trig;
    if (!t) return ctx.fizzle('cond');
    if (t.seat === ctx.act.by) {
      drawCards(ctx.s, ctx.act.by, 1, ctx.ev);
      return;
    }
    if (!t.card || !takeFromDiscard(ctx.s, ctx.act.by, t.card, ctx.ev, t.seat ?? ctx.act.by)) ctx.fizzle('ref-gone');
  },
};

/** c18.b1（輕快，固定）：自己使用退件、挑撥或換單時，可抽他人 1 張手牌 */
const pilferOnUseImpl: SkillImpl = {
  effect: 'pilferOnUse',
  todo: false,
  meta: { tags: ['draw', 'info'] },
  args(v, seat) {
    return v.players.filter((p) => p.alive && p.seat !== seat && (p.handCount ?? 0) > 0).map((p) => ({ targets: [p.seat] }));
  },
  when: (v, seat) => v.players.some((p) => p.alive && p.seat !== seat && handCountOf(v, p.seat) > 0),
  valid(s, act) {
    const t = act.targets[0];
    return t !== undefined && s.players[t]!.alive && s.players[t]!.hand.length > 0;
  },
  resolve(ctx) {
    const t = ctx.act.targets[0];
    if (t === undefined) return ctx.fizzle('cond');
    if (!stealRandomCard(ctx.s, ctx.act.by, t, ctx.ev)) ctx.fizzle('ref-gone');
  },
};

/** c23.b1（輕快，固定）：他人棄牌時，可從中選 1 張加入手牌 */
interface ScavengeData {
  ids: string[];
}

const scavengeDiscardImpl: SkillImpl = {
  effect: 'scavengeDiscard',
  todo: false,
  meta: { tags: ['info'] },
  args: () => [{}],
  valid(s, _act, trig) {
    return !!trig && trig.cards.some((c) => s.discard.includes(c));
  },
  resolve(ctx) {
    const t = ctx.trig;
    if (!t) return ctx.fizzle('cond');
    const options = t.cards.filter((c) => ctx.s.discard.includes(c));
    if (!options.length) return ctx.fizzle('ref-gone');
    if (ctx.phase === 0) {
      ctx.ask(
        ctx.act.by,
        { q: 'cards', zone: 'discard', owner: null, options, pickMin: 1, pickMax: 1, done: false, label: 'scavengeDiscard' },
        1,
        { ids: options },
      );
      return;
    }
    const data = ctx.data as unknown as ScavengeData | null;
    const card = String(ctx.answer?.[0] ?? '');
    if (!data?.ids.includes(card)) return ctx.fizzle('ref-gone');
    if (!takeFromDiscard(ctx.s, ctx.act.by, card, ctx.ev, t.seat ?? ctx.act.by)) ctx.fizzle('ref-gone');
  },
};

/** c24.b1／c24.k2：沒有手牌時，可翻開（蓋起）並抽 2 張。可選觸發：事件 handEmpty → 詢問窗口 */
const refillWhenEmptyImpl: SkillImpl = {
  effect: 'refillWhenEmpty',
  todo: false,
  meta: { tags: ['draw'] },
  args: () => [{}],
  // 詢問前（公開資訊）與結算時都要沒有手牌；when 讓手牌已補回時不再詢問、legal 也不列出
  when: (v, seat) => handCountOf(v, seat) === 0,
  valid: (s, act) => s.players[act.by]!.hand.length === 0,
  resolve(ctx) {
    drawCards(ctx.s, ctx.act.by, 2, ctx.ev);
  },
};

/** c01.k1、c02.k1（經典 ●）：被探口風或急件鎖定時翻開，抽 2 張。翻面由核心依 requires 處理 */
const flipDrawWhenTargetedImpl: SkillImpl = {
  effect: 'flipDrawWhenTargeted',
  todo: false,
  meta: { tags: ['draw'] },
  args: () => [{}],
  resolve(ctx) {
    drawCards(ctx.s, ctx.act.by, 2, ctx.ev);
  },
};

/** c05.k1（經典 ●）：自己的牌被他人作廢時翻開，抽 6 張並選 2 張任意順序放回牌庫頂 */
interface SixData {
  first: string | null;
}

const drawSixReturnTwoImpl: SkillImpl = {
  effect: 'drawSixReturnTwo',
  todo: false,
  meta: { tags: ['draw'] },
  args: () => [{}],
  resolve(ctx) {
    const seat = ctx.act.by;
    const p = ctx.s.players[seat]!;
    if (ctx.phase === 0) {
      drawCards(ctx.s, seat, 6, ctx.ev);
      if (!p.hand.length) return;
      ctx.ask(
        seat,
        { q: 'cards', zone: 'hand', owner: seat, options: [...p.hand], pickMin: 1, pickMax: 1, done: false, label: 'drawSixReturnTwo' },
        1,
        { first: null } satisfies SixData,
      );
      return;
    }
    const card = String(ctx.answer?.[0] ?? '');
    if (!p.hand.includes(card)) return ctx.fizzle('ref-gone');
    if (ctx.phase === 1) {
      const rest = p.hand.filter((c) => c !== card);
      if (!rest.length) {
        returnHandToTop(ctx.s, seat, [card], ctx.ev);
        return;
      }
      ctx.ask(
        seat,
        { q: 'cards', zone: 'hand', owner: seat, options: rest, pickMin: 1, pickMax: 1, done: false, label: 'drawSixReturnTwo' },
        2,
        { first: card } satisfies SixData,
      );
      return;
    }
    const data = ctx.data as unknown as SixData | null;
    const first = data?.first ?? null;
    const cards = [first, card].filter((c): c is string => !!c && p.hand.includes(c));
    if (!cards.length) return ctx.fizzle('ref-gone');
    // 先選的在最上面，第二張在其下
    returnHandToTop(ctx.s, seat, cards, ctx.ev);
  },
};

/** c08.k2（經典 ○）：有人使用窺鏡或作廢時，可蓋起 */
const coverOnVoidPeekImpl: SkillImpl = {
  effect: 'coverOnVoidPeek',
  todo: false,
  meta: { tags: ['defense'] },
  args: () => [{}],
  resolve(ctx) {
    const p = ctx.s.players[ctx.act.by]!;
    if (!p.faceUp) return ctx.fizzle('cond');
    p.faceUp = false;
    ctx.ev.push({ t: 'flip', seat: ctx.act.by, faceUp: false, character: p.character });
  },
};

/** c12.k3（經典 ◎）：有人因你的探口風抽牌或棄牌時，可從手牌在他面前放最多 2 張偽報 */
interface PunishData {
  to: SeatId;
}

const punishProbeEffectImpl: SkillImpl = {
  effect: 'punishProbeEffect',
  todo: false,
  meta: { tags: ['harm'], targetsHarm: true },
  args(v, seat) {
    return (v.players[seat]?.hand ?? []).some((c) => isForgeryCard(c)) ? [{}] : [];
  },
  valid(s, _act, trig) {
    const to = trig?.seat;
    return to !== null && to !== undefined && s.players[to]!.alive;
  },
  resolve(ctx) {
    const t = ctx.trig;
    if (!t || t.seat === null) return ctx.fizzle('cond');
    const to = t.seat;
    if (ctx.phase === 0) {
      const options = ctx.s.players[ctx.act.by]!.hand.filter((c) => isForgeryCard(c));
      if (!options.length) return;
      ctx.ask(
        ctx.act.by,
        { q: 'cards', zone: 'hand', owner: ctx.act.by, options, pickMin: 0, pickMax: Math.min(2, options.length), done: false, label: 'punishProbeEffect' },
        1,
        { to } satisfies PunishData,
      );
      return;
    }
    const data = ctx.data as unknown as PunishData | null;
    const cards = (ctx.answer ?? []).map(String).filter((c) => isForgeryCard(c));
    if (!cards.length) return;
    placeForgeries(
      ctx.s,
      data?.to ?? to,
      cards,
      'hand',
      ctx.act.by,
      { by: ctx.act.by, via: 'place', cause: { kind: 'skill', seat: ctx.act.by, id: ctx.act.skill } },
      ctx.ev,
    );
  },
};

/** c17.k1（經典 ○）：你探口風時，可抽對方 1 張手牌。探口風須成功使用：改訂閱結算成功後的 targeted */
const probeStealCardImpl: SkillImpl = {
  effect: 'probeStealCard',
  todo: false,
  meta: { tags: ['draw', 'info'] },
  on: ['targeted'],
  // targeted 的 seat 是被指定者、by 是使用者：這裡要「你使用探口風指定他人」
  relation: (_v, owner, _def, t) => t.id === 'targeted' && t.action === 'probe' && t.by === owner && t.seat !== null && t.seat !== owner,
  when: (v, _seat, t) => t.seat !== null && handCountOf(v, t.seat) > 0,
  args: () => [{}],
  valid(s, _act, trig) {
    const to = trig?.seat;
    return to !== null && to !== undefined && s.players[to]!.alive && s.players[to]!.hand.length > 0;
  },
  resolve(ctx) {
    const t = ctx.trig;
    if (!t || t.seat === null) return ctx.fizzle('cond');
    if (!stealRandomCard(ctx.s, ctx.act.by, t.seat, ctx.ev)) ctx.fizzle('ref-gone');
  },
};

/** c17.k3（經典 ◎）：有人因你的探口風抽牌或棄牌時，棄掉他所有手牌 */
const stripHandOnProbeImpl: SkillImpl = {
  effect: 'stripHandOnProbe',
  todo: false,
  meta: { tags: ['harm'], targetsHarm: true },
  args: () => [{}],
  valid(s, _act, trig) {
    const to = trig?.seat;
    return to !== null && to !== undefined && s.players[to]!.alive;
  },
  resolve(ctx) {
    const t = ctx.trig;
    if (!t || t.seat === null) return ctx.fizzle('cond');
    const p = ctx.s.players[t.seat]!;
    if (p.hand.length) discardCards(ctx.s, t.seat, [...p.hand], 'effect', ctx.ev);
  },
};

/** c21.k1、c22.k1（經典 ○）：使用急件／封鎖／探口風時，抽 2 張並選 1 張手牌放回牌庫頂。被作廢則不觸發：訂閱結算成功 */
const drawTwoReturnOneImpl: SkillImpl = {
  effect: 'drawTwoReturnOne',
  todo: false,
  meta: { tags: ['draw'] },
  on: ['cardResolved'],
  args: () => [{}],
  resolve(ctx) {
    const seat = ctx.act.by;
    const p = ctx.s.players[seat]!;
    if (ctx.phase === 0) {
      drawCards(ctx.s, seat, 2, ctx.ev);
      if (!p.hand.length) return;
      ctx.ask(
        seat,
        { q: 'cards', zone: 'hand', owner: seat, options: [...p.hand], pickMin: 1, pickMax: 1, done: false, label: 'drawTwoReturnOne' },
        1,
      );
      return;
    }
    const card = String(ctx.answer?.[0] ?? '');
    if (!p.hand.includes(card)) return ctx.fizzle('ref-gone');
    returnHandToTop(ctx.s, seat, [card], ctx.ev);
  },
};

/** c23.k2（經典 ○）：有人使用探口風時，可先檢視該牌（面朝下使用，加入 knownBy） */
const previewProbeImpl: SkillImpl = {
  effect: 'previewProbe',
  todo: false,
  meta: { tags: ['info'] },
  args: () => [{}],
  valid(s) {
    const top = s.stack[s.stack.length - 1];
    return !!top && top.effect === 'probe' && !!top.knownBy;
  },
  resolve(ctx) {
    const top = ctx.s.stack[ctx.s.stack.length - 1];
    if (!top || top.effect !== 'probe' || !top.knownBy) return ctx.fizzle('cond');
    ctx.addKnower(ctx.act.by, top.id);
  },
};

export const SKILLS_F: SkillImplMap = {
  // c08.b1
  drawOnVoidPeek: drawOnVoidPeekImpl,
  // c11.b1
  drawWhenTargeted: drawWhenTargetedImpl,
  // c17.b1
  salvageBurned: salvageBurnedImpl,
  // c18.b1
  pilferOnUse: pilferOnUseImpl,
  // c23.b1
  scavengeDiscard: scavengeDiscardImpl,
  // c24.b1、c24.k2
  refillWhenEmpty: refillWhenEmptyImpl,
  // c01.k1、c02.k1
  flipDrawWhenTargeted: flipDrawWhenTargetedImpl,
  // c05.k1
  drawSixReturnTwo: drawSixReturnTwoImpl,
  // c08.k2
  coverOnVoidPeek: coverOnVoidPeekImpl,
  // c12.k3
  punishProbeEffect: punishProbeEffectImpl,
  // c17.k1
  probeStealCard: probeStealCardImpl,
  // c17.k3
  stripHandOnProbe: stripHandOnProbeImpl,
  // c21.k1、c22.k1
  drawTwoReturnOne: drawTwoReturnOneImpl,
  // c23.k2
  previewProbe: previewProbeImpl,
};
