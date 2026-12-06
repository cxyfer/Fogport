import { cardDef } from '@fogport/content';
import type { SeatId } from '@platform/game-sdk';
import { forceEliminate } from '../check';
import { burnFromArea } from '../prim/burn';
import { discardCards, showCards } from '../prim/hand';
import { placeIntel } from '../prim/place';
import { setTurnFlag, skipDrawPhase } from '../prim/phase';
import type { ArgSet, SkillImpl, SkillImplMap } from '../registry';
import type { FEvent, FState } from '../types';
import { drawCards, handCountOf, moveCard, rng, seatsFrom } from '../util';

// 批次 A：回合階段鉤子、抽牌修飾、回合結束強制效果、牌庫底、手牌交換。
// 可選觸發一律由核心開詢問窗口（offer）；when／relation 只吃公開資訊（手牌內容放在 args／resolve）。
// 這裡的技能只依賴核心提供的 TriggerId、ModHooks 與原語。

const classesOf = (token: string): string[] => cardDef(token).intel.classes;
const isRealCard = (token: string): boolean => {
  const cls = classesOf(token);
  return cls.includes('tide') || cls.includes('amber');
};
const isForgeryCard = (token: string): boolean => classesOf(token).includes('forgery');
/** 加密標記（輕快）：不能被焚毀、不能被拿走 */
const isEncryptedCard = (token: string): boolean => cardDef(token).intel.markers.includes('encrypted');

/** 從 target 的手牌隨機抽 n 張給 seat（雙方知道抽到哪幾張）；回傳實際抽到的牌 */
function stealRandom(s: FState, seat: SeatId, target: SeatId, n: number, ev: FEvent[]): string[] {
  const got: string[] = [];
  for (let i = 0; i < n; i++) {
    const hand = s.players[target]!.hand;
    if (!hand.length) break;
    const c = rng(s).pick(hand);
    moveCard(s, target, seat, c, [seat, target]);
    ev.push({ t: 'take', seat, from: target, card: c });
    got.push(c);
  }
  return got;
}

/** 手牌交給另一人（雙方知道是哪張） */
function giveHandCard(s: FState, from: SeatId, to: SeatId, card: string, ev: FEvent[]): void {
  moveCard(s, from, to, card, [from, to]);
  ev.push({ t: 'take', seat: to, from, card });
}

/** 把手牌放回牌庫頂（cards[0] 在最上面）；來源是手牌，不是 prim/deck 的檢視區 */
function returnHandToTop(s: FState, seat: SeatId, cards: string[], ev: FEvent[]): void {
  const p = s.players[seat]!;
  const ok = [...new Set(cards)].filter((c) => p.hand.includes(c));
  if (!ok.length) return;
  for (const c of ok) p.hand.splice(p.hand.indexOf(c), 1);
  for (let i = ok.length - 1; i >= 0; i--) s.deck.push(ok[i]!);
  // 牌進牌庫後只有放回的人知道是哪幾張（deck-put 的 redact 會遮蔽）
  ev.push({ t: 'deck-put', seat, top: ok.length, bottom: 0, cards: [...ok] });
}

// ─── c02.b1 出牌前抽手牌再奉還 ───

interface RaidData {
  srcs: SeatId[];
  i: number;
}

const raidHandsReturnImpl: SkillImpl = {
  effect: 'raidHandsReturn',
  todo: false,
  meta: { tags: ['info'] },
  args(v, seat, at) {
    if (at.at !== 'main') return [];
    const others = v.players.filter((p) => p.alive && p.seat !== seat && (p.handCount ?? p.hand.length) > 0);
    const out: ArgSet[] = [];
    if (others.length > 1) out.push({ opt: 'all' });
    for (const p of others) out.push({ opt: 'one', targets: [p.seat] });
    return out;
  },
  valid(s, act) {
    const opt = String(act.data.opt ?? '');
    if (opt === 'one') {
      const t = act.targets[0];
      return t !== undefined && s.players[t]!.alive;
    }
    return opt === 'all';
  },
  resolve(ctx) {
    const { s, ev } = ctx;
    const seat = ctx.act.by;
    const askReturn = (srcs: SeatId[], i: number): void => {
      if (i >= srcs.length) return;
      const hand = s.players[seat]!.hand;
      if (!hand.length) return;
      ctx.ask(
        seat,
        { q: 'cards', zone: 'hand', owner: seat, options: [...hand], pickMin: 1, pickMax: 1, done: false, label: 'raidReturn' },
        1,
        { srcs, i } satisfies RaidData,
      );
    };
    if (ctx.phase === 0) {
      if (String(ctx.act.data.opt ?? '') === 'one') {
        const t = ctx.act.targets[0];
        if (t === undefined) return ctx.fizzle('cond');
        const got = stealRandom(s, seat, t, 2, ev);
        if (!got.length) return ctx.fizzle('ref-gone');
        askReturn(got.map(() => t), 0);
        return;
      }
      const srcs = s.players.filter((p) => p.alive && p.seat !== seat && p.hand.length > 0).map((p) => p.seat);
      if (!srcs.length) return ctx.fizzle('cond');
      for (const t of srcs) stealRandom(s, seat, t, 1, ev);
      askReturn(srcs, 0);
      return;
    }
    const data = ctx.data as unknown as RaidData | null;
    if (!data) return;
    const t = data.srcs[data.i];
    const card = String(ctx.answer?.[0] ?? '');
    if (t === undefined) return;
    if (card && s.players[seat]!.hand.includes(card)) giveHandCard(s, seat, t, card, ev);
    askReturn(data.srcs, data.i + 1);
  },
};

// ─── c05.b2 回合結束棄 2 張，牌庫底直接收下 ───

const sacrificeBottomIntelImpl: SkillImpl = {
  effect: 'sacrificeBottomIntel',
  todo: false,
  meta: { tags: ['harm'], targetsHarm: true },
  when: (v, seat) => handCountOf(v, seat) >= 2 && v.players.some((p) => p.alive && p.seat !== seat),
  args(v, seat) {
    if (handCountOf(v, seat) < 2) return [];
    return v.players.filter((p) => p.alive && p.seat !== seat).map((p) => ({ targets: [p.seat] }));
  },
  valid: (s, act) => act.targets[0] !== undefined && s.players[act.by]!.hand.length >= 2,
  resolve(ctx) {
    const seat = ctx.act.by;
    const t = ctx.act.targets[0];
    if (t === undefined) return ctx.fizzle('cond');
    if (ctx.phase === 0) {
      const hand = ctx.s.players[seat]!.hand;
      ctx.ask(
        seat,
        { q: 'cards', zone: 'hand', owner: seat, options: [...hand], pickMin: Math.min(2, hand.length), pickMax: 2, done: false, label: 'sacrificeBottomIntel' },
        1,
      );
      return;
    }
    const picked = (ctx.answer ?? []).map(String).filter((c) => ctx.s.players[seat]!.hand.includes(c));
    if (picked.length < 2) return ctx.fizzle('ref-gone');
    discardCards(ctx.s, seat, picked, 'cost', ctx.ev);
    placeIntel(
      ctx.s,
      t,
      [{ from: 'deckBottom' }],
      { by: seat, via: 'direct', cause: { kind: 'skill', seat, id: ctx.act.skill } },
      ctx.ev,
    );
  },
};

// ─── c06.b1 回合結束抽手牌多的人 ───

const ambushHandStealImpl: SkillImpl = {
  effect: 'ambushHandSteal',
  todo: false,
  meta: { tags: ['info'] },
  when: (v, seat) => v.players.some((p) => p.alive && p.seat !== seat && handCountOf(v, p.seat) > 3),
  args(v, seat) {
    return v.players
      .filter((p) => p.alive && p.seat !== seat && handCountOf(v, p.seat) > 3)
      .map((p) => ({ targets: [p.seat] }));
  },
  valid: (s, act) => {
    const t = act.targets[0];
    return t !== undefined && s.players[t]!.alive && s.players[t]!.hand.length > 3;
  },
  resolve(ctx) {
    const t = ctx.act.targets[0];
    if (t === undefined) return ctx.fizzle('cond');
    // 超過 4 張抽 2 張，否則抽 1 張
    const n = ctx.s.players[t]!.hand.length > 4 ? 2 : 1;
    if (!stealRandom(ctx.s, ctx.act.by, t, n, ctx.ev).length) ctx.fizzle('ref-gone');
  },
};

// ─── c09.b2 回合結束不付代價就出局（強制） ───

const witherEachTurnImpl: SkillImpl = {
  effect: 'witherEachTurn',
  todo: false,
  meta: { tags: ['harm'], targetsHarm: true },
  resolve(ctx) {
    const { s, ev } = ctx;
    const seat = ctx.act.by;
    const p = s.players[seat]!;
    if (!p.alive) return;
    // 燒毀自己 1 張真情報（加密的不能燒）或棄 2 張手牌，否則出局（自己造成：by＝null）
    const real = p.area.filter((e) => isRealCard(e.card) && !isEncryptedCard(e.card)).map((e) => e.card);
    const canBurn = real.length > 0;
    const canDiscard = p.hand.length >= 2;
    const askBurn = (): void => {
      ctx.ask(seat, { q: 'cards', zone: 'area', owner: seat, options: real, pickMin: 1, pickMax: 1, done: false, label: 'witherBurn' }, 2);
    };
    const askDiscard = (): void => {
      ctx.ask(
        seat,
        { q: 'cards', zone: 'hand', owner: seat, options: [...p.hand], pickMin: 2, pickMax: 2, done: false, label: 'witherDiscard' },
        3,
      );
    };
    if (ctx.phase === 0) {
      if (!canBurn && !canDiscard) {
        forceEliminate(s, [seat]);
        return;
      }
      if (canBurn && canDiscard) {
        ctx.ask(seat, { q: 'option', options: ['burn', 'discard2'], label: 'witherChoice' }, 1);
        return;
      }
      if (canBurn) askBurn();
      else askDiscard();
      return;
    }
    if (ctx.phase === 1) {
      const choice = String(ctx.answer?.[0] ?? '');
      if (choice === 'burn' && canBurn) return askBurn();
      if (choice === 'discard2' && canDiscard) return askDiscard();
      return ctx.fizzle('cond');
    }
    if (ctx.phase === 2) {
      const card = String(ctx.answer?.[0] ?? '');
      if (!real.includes(card) || !burnFromArea(s, seat, card, seat, ev)) ctx.fizzle('ref-gone');
      return;
    }
    const picked = (ctx.answer ?? []).map(String).filter((c) => p.hand.includes(c));
    if (picked.length < 2) return ctx.fizzle('ref-gone');
    discardCards(s, seat, picked, 'cost', ev);
  },
};

// ─── c10.b1 抽 4 或回合結束抽 1（抽牌修飾＋回合結束掛鉤） ───

const DRAW4 = 'draw4';
const draw4Flag = (flags: string[]): boolean => flags.includes(`drawAlt:${DRAW4}`);

const drawFourOrEndDrawImpl: SkillImpl = {
  effect: 'drawFourOrEndDraw',
  todo: false,
  meta: { tags: ['draw'] },
  // 修飾技的事件掛鉤：回合結束時強制執行（不算使用次數、不翻面）
  on: ['turnEnd'],
  mods: {
    drawPhase: (m, drawer) => (drawer === m.owner && m.s.active === m.owner ? [{ id: DRAW4, skill: m.skill.id }] : []),
    drawCount: (m, drawer, base) => {
      if (drawer !== m.owner || m.s.active !== m.owner) return base;
      return draw4Flag(m.s.players[drawer]!.turnFlags) ? 4 : base;
    },
  },
  resolve(ctx) {
    const seat = ctx.act.by;
    const p = ctx.s.players[seat]!;
    if (!p.alive) return;
    if (draw4Flag(p.turnFlags)) {
      // 抽 4 的代價：回合結束棄光手牌
      discardCards(ctx.s, seat, [...p.hand], 'effect', ctx.ev);
      return;
    }
    drawCards(ctx.s, seat, 1, ctx.ev);
  },
};

// ─── c15.b1 手牌少於 3 張時額外抽偽報數（可選） ───

const EXTRA_DRAW = 'extraDraw:';
const extraDrawFlag = (flags: string[]): number => {
  const f = flags.find((x) => x.startsWith(EXTRA_DRAW));
  return f ? Number(f.slice(EXTRA_DRAW.length)) : 0;
};

const drawBonusWhenLowImpl: SkillImpl = {
  effect: 'drawBonusWhenLow',
  todo: false,
  meta: { tags: ['draw'] },
  optional: true,
  when: (v, seat) => handCountOf(v, seat) < 3,
  args(v, seat) {
    if (handCountOf(v, seat) >= 3) return [];
    const hand = v.players[seat]!.hand ?? [];
    return hand.filter(isForgeryCard).length > 0 ? [{}] : [];
  },
  resolve(ctx) {
    const seat = ctx.act.by;
    const p = ctx.s.players[seat]!;
    if (p.hand.length >= 3) return ctx.fizzle('cond');
    const n = p.hand.filter(isForgeryCard).length;
    if (!n) return ctx.fizzle('cond');
    // 寫進本回合旗標，由 drawCount 在下一步的抽牌加上去
    setTurnFlag(ctx.s, seat, `${EXTRA_DRAW}${n}`);
  },
  mods: {
    drawCount: (m, drawer, base) => {
      if (drawer !== m.owner || m.s.active !== m.owner) return base;
      return base + extraDrawFlag(m.s.players[drawer]!.turnFlags);
    },
  },
};

// ─── c19.b2 給 4 張手牌換對方 1 張情報 ───

const bribeForIntelImpl: SkillImpl = {
  effect: 'bribeForIntel',
  todo: false,
  meta: { tags: ['help', 'info'] },
  when(v, seat) {
    const t = v.active;
    if (t === seat || handCountOf(v, seat) < 4) return false;
    const target = v.players[t];
    return !!target && target.alive && target.area.some((e) => !isEncryptedCard(e.card));
  },
  args: () => [{}],
  valid(s, act) {
    const t = s.active;
    return t !== act.by && s.players[t]!.alive && s.players[t]!.area.some((e) => !isEncryptedCard(e.card));
  },
  resolve(ctx) {
    const { s, ev } = ctx;
    const seat = ctx.act.by;
    const t = s.active;
    interface BribeData {
      picked: string[];
    }
    const askNext = (picked: string[]): boolean => {
      const hand = s.players[seat]!.hand.filter((c) => !picked.includes(c));
      if (!hand.length) {
        ctx.fizzle('ref-gone');
        return false;
      }
      // 一次選一張，避免 4 張的組合數讓合法指令爆量
      ctx.ask(
        seat,
        { q: 'cards', zone: 'hand', owner: seat, options: hand, pickMin: 1, pickMax: 1, done: false, label: 'bribeHands' },
        1,
        { picked } satisfies BribeData,
      );
      return true;
    };
    if (ctx.phase === 0) {
      askNext([]);
      return;
    }
    if (ctx.phase === 2) {
      const card = String(ctx.answer?.[0] ?? '');
      if (!card) return ctx.fizzle('ref-gone');
      placeIntel(
        s,
        seat,
        [{ card, from: 'area', owner: t }],
        { by: seat, via: 'direct', cause: { kind: 'skill', seat, id: ctx.act.skill } },
        ev,
      );
      return;
    }
    const data = ctx.data as unknown as BribeData | null;
    if (!data) return ctx.fizzle('cond');
    const card = String(ctx.answer?.[0] ?? '');
    if (!s.players[seat]!.hand.includes(card) || data.picked.includes(card)) return ctx.fizzle('ref-gone');
    const picked = [...data.picked, card];
    if (picked.length < 4) {
      askNext(picked);
      return;
    }
    // 先給 4 張手牌，再選對方 1 張情報直接收下
    for (const c of picked) giveHandCard(s, seat, t, c, ev);
    const options = s.players[t]!.area.filter((e) => !isEncryptedCard(e.card)).map((e) => e.card);
    if (!options.length) return ctx.fizzle('ref-gone');
    ctx.ask(seat, { q: 'cards', zone: 'area', owner: t, options, pickMin: 1, pickMax: 1, done: false, label: 'bribeIntel' }, 2);
  },
};

// ─── c21.b1 他人回合結束棄 1 張，棄牌堆的抄檢直接給對方 ───

const deadlyRummageImpl: SkillImpl = {
  effect: 'deadlyRummage',
  todo: false,
  meta: { tags: ['harm'], targetsHarm: true },
  // 宣告時棄 1 張手牌當代價（核心送出 discarded）
  pays: 'discard',
  when: (v, seat) => handCountOf(v, seat) >= 1,
  args(v, seat) {
    // 棄牌堆是公開資訊：沒有抄檢可用時不列出（when 只吃 ViewLike，看不到棄牌堆）
    if (!v.discard.some((c) => cardDef(c).action === 'rummage')) return [];
    return [...new Set(v.players[seat]!.hand ?? [])].map((c) => ({ cards: [c] }));
  },
  valid(s, act) {
    return s.players[s.active]!.alive && s.discard.some((c) => cardDef(c).action === 'rummage');
  },
  resolve(ctx) {
    const { s, ev } = ctx;
    const seat = ctx.act.by;
    const t = s.active;
    const options = s.discard.filter((c) => cardDef(c).action === 'rummage');
    if (!options.length) return ctx.fizzle('ref-gone');
    if (ctx.phase === 0) {
      ctx.ask(seat, { q: 'cards', zone: 'discard', owner: null, options, pickMin: 1, pickMax: 1, done: false, label: 'deadlyRummage' }, 1);
      return;
    }
    const card = String(ctx.answer?.[0] ?? '');
    if (!options.includes(card)) return ctx.fizzle('ref-gone');
    placeIntel(
      s,
      t,
      [{ card, from: 'discard' }],
      { by: seat, via: 'direct', cause: { kind: 'skill', seat, id: ctx.act.skill } },
      ev,
    );
  },
};

// ─── c24.b2 抽牌階段改抽他人手牌（可選，蓋著可用） ───

const tacticalDrawImpl: SkillImpl = {
  effect: 'tacticalDraw',
  todo: false,
  meta: { tags: ['draw', 'info'] },
  // 主動技（timing turnStart）：回合開始的詢問窗口發動，取代本回合的抽牌階段
  // 沒有人有手牌時沒有合法目標：用公開條件縮小蓋著座位的詢問窗口（不依人物，無洩漏）
  relation(v, owner, _def, t) {
    if (t.id !== 'turnStart') return true;
    return v.active === owner && v.players.some((p) => p.alive && p.seat !== owner && handCountOf(v, p.seat) > 0);
  },
  when(v, seat) {
    return v.active === seat && v.players.some((p) => p.alive && p.seat !== seat && handCountOf(v, p.seat) > 0);
  },
  args(v, seat) {
    const targets = v.players.filter((p) => p.alive && p.seat !== seat && handCountOf(v, p.seat) > 0).map((p) => p.seat);
    const out: ArgSet[] = targets.map((t) => ({ opt: 'one', targets: [t] }));
    if (targets.length > 1) out.push({ opt: 'two' });
    return out;
  },
  valid(s, act) {
    const opt = String(act.data.opt ?? '');
    if (opt === 'two') return s.players.filter((p) => p.alive && p.seat !== act.by && p.hand.length > 0).length > 1;
    const t = act.targets[0];
    return opt === 'one' && t !== undefined && s.players[t]!.alive && s.players[t]!.hand.length > 0;
  },
  resolve(ctx) {
    const { s, ev } = ctx;
    const seat = ctx.act.by;
    const opt = String(ctx.act.data.opt ?? '');
    if (ctx.phase === 0) {
      if (opt === 'two') {
        const options = s.players.filter((p) => p.alive && p.seat !== seat && p.hand.length > 0).map((p) => p.seat);
        if (options.length < 2) return ctx.fizzle('cond');
        skipDrawPhase(s, seat);
        ctx.ask(seat, { q: 'seats', options, pickMin: 2, pickMax: 2, label: 'tacticalDraw' }, 1);
        return;
      }
      const t = ctx.act.targets[0];
      if (opt !== 'one' || t === undefined || !s.players[t]!.alive || !s.players[t]!.hand.length) return ctx.fizzle('cond');
      skipDrawPhase(s, seat);
      stealRandom(s, seat, t, 2, ev);
      return;
    }
    const picks = [...new Set((ctx.answer ?? []).map(Number))]
      .filter((t) => s.players[t]?.alive && t !== seat && s.players[t]!.hand.length > 0)
      .slice(0, 2);
    if (picks.length < 2) return ctx.fizzle('ref-gone');
    for (const t of picks) stealRandom(s, seat, t, 1, ev);
  },
};

// ─── c25.b1 抽 3 張再放回 1 張（修飾＋抽牌後強制放回） ───

const SELF_DRAW_FLAG = 'drawThreeReturnOne';

const drawThreeReturnOneImpl: SkillImpl = {
  effect: 'drawThreeReturnOne',
  todo: false,
  meta: { tags: ['draw'] },
  // 抽牌階段先記旗標（確保這回合真的抽了），抽牌後強制放回 1 張
  on: ['drawPhase', 'afterDraw'],
  when(v, seat, t) {
    if (t.id === 'drawPhase') return true;
    return v.players[seat]!.turnFlags.includes(SELF_DRAW_FLAG) && handCountOf(v, seat) > 0;
  },
  resolve(ctx) {
    const { s, ev } = ctx;
    const seat = ctx.act.by;
    const p = s.players[seat]!;
    if (ctx.trig?.id === 'drawPhase') {
      setTurnFlag(s, seat, SELF_DRAW_FLAG);
      return;
    }
    if (!p.turnFlags.includes(SELF_DRAW_FLAG) || !p.hand.length) return;
    if (ctx.phase === 0) {
      ctx.ask(
        seat,
        { q: 'cards', zone: 'hand', owner: seat, options: [...p.hand], pickMin: 1, pickMax: 1, done: false, label: 'drawThreeReturnOne' },
        1,
      );
      return;
    }
    const card = String(ctx.answer?.[0] ?? '');
    if (!p.hand.includes(card)) return ctx.fizzle('ref-gone');
    returnHandToTop(s, seat, [card], ev);
  },
  mods: {
    drawCount: (m, drawer, base) => (drawer === m.owner && m.s.active === m.owner ? base + 1 : base),
  },
};

// ─── c25.b2 回合結束指定自己一張情報，其他人展示同色手牌或棄 1 張 ───

interface ColorTaxData {
  order: SeatId[];
  i: number;
  discard: boolean;
}

const colorTaxImpl: SkillImpl = {
  effect: 'colorTax',
  todo: false,
  meta: { tags: ['info', 'harm'], targetsHarm: true },
  when: (v, seat) => v.players[seat]!.area.length > 0,
  args(v, seat) {
    return v.players[seat]!.area.map((e) => ({ ref: e.card }));
  },
  valid: (s, act) => !!act.ref && s.players[act.by]!.area.some((e) => e.card === act.ref),
  resolve(ctx) {
    const { s, ev } = ctx;
    const seat = ctx.act.by;
    const ref = ctx.act.ref;
    if (!ref) return ctx.fizzle('cond');
    const color = classesOf(ref);
    const process = (data: ColorTaxData): void => {
      let i = data.i;
      while (i < data.order.length) {
        const x = data.order[i]!;
        const p = s.players[x]!;
        if (!p.alive) {
          i++;
          continue;
        }
        const matching = p.hand.filter((c) => classesOf(c).some((cls) => color.includes(cls)));
        if (matching.length) {
          ctx.ask(x, { q: 'cards', zone: 'hand', owner: x, options: matching, pickMin: 1, pickMax: 1, done: false, label: 'colorTaxShow' }, 1, {
            order: data.order,
            i,
            discard: false,
          });
          return;
        }
        if (p.hand.length) {
          ctx.ask(x, { q: 'cards', zone: 'hand', owner: x, options: [...p.hand], pickMin: 1, pickMax: 1, done: false, label: 'colorTaxDiscard' }, 1, {
            order: data.order,
            i,
            discard: true,
          });
          return;
        }
        i++;
      }
    };
    if (ctx.phase === 0) {
      // 回合玩家的下一位起依序處理其他存活玩家（A4）
      process({ order: seatsFrom(seat, 'cw', s.n).filter((x) => x !== seat), i: 0, discard: false });
      return;
    }
    const data = ctx.data as unknown as ColorTaxData | null;
    if (!data) return;
    const who = data.order[data.i];
    const card = String(ctx.answer?.[0] ?? '');
    if (who !== undefined && card) {
      if (data.discard) discardCards(s, who, [card], 'effect', ev);
      else showCards(s, who, [card], ev);
    }
    process({ ...data, i: data.i + 1 });
  },
};

// ─── c11.k1 回合開始鎖定任意位玩家（抽牌前） ───

const lockAnyoneAtStartImpl: SkillImpl = {
  effect: 'lockAnyoneAtStart',
  todo: false,
  meta: { tags: ['xmit', 'harm'] },
  when: (v) => v.players.some((p) => p.alive),
  args: () => [{}],
  resolve(ctx) {
    const seat = ctx.act.by;
    // 一次選一位，避免「任意位」的組合數讓合法指令爆量；空回答＝完成
    const rest = (): SeatId[] => ctx.s.players.filter((p) => p.alive && !ctx.s.turnLocks.includes(p.seat)).map((p) => p.seat);
    if (ctx.phase === 0) {
      const options = rest();
      if (!options.length) return;
      ctx.ask(seat, { q: 'seats', options, pickMin: 1, pickMax: 1, label: 'lockAnyoneAtStart' }, 1);
      return;
    }
    const picks = (ctx.answer ?? []).map(Number);
    if (!picks.length) return;
    const t = picks[0]!;
    if (ctx.s.players[t]?.alive && !ctx.s.turnLocks.includes(t)) ctx.s.turnLocks.push(t);
    const options = rest();
    if (!options.length) return;
    ctx.ask(seat, { q: 'seats', options, pickMin: 0, pickMax: 1, label: 'lockAnyoneAtStartMore' }, 1);
  },
};

// ─── c25.k1 抽牌階段抽 3 張（經典） ───

/** c25.k1（經典 ○）：抽牌階段改為抽 3 張。修飾器：核心在抽牌階段查詢 drawCount，只在自己的抽牌階段生效 */
const drawThreeImpl: SkillImpl = {
  effect: 'drawThree',
  todo: false,
  meta: { tags: ['draw'] },
  mods: {
    drawCount: (m, drawer, base) => (drawer === m.owner && m.s.active === m.owner ? 3 : base),
  },
};

export const SKILLS_A: SkillImplMap = {
  raidHandsReturn: raidHandsReturnImpl,
  sacrificeBottomIntel: sacrificeBottomIntelImpl,
  ambushHandSteal: ambushHandStealImpl,
  witherEachTurn: witherEachTurnImpl,
  drawFourOrEndDraw: drawFourOrEndDrawImpl,
  drawBonusWhenLow: drawBonusWhenLowImpl,
  bribeForIntel: bribeForIntelImpl,
  deadlyRummage: deadlyRummageImpl,
  tacticalDraw: tacticalDrawImpl,
  drawThreeReturnOne: drawThreeReturnOneImpl,
  colorTax: colorTaxImpl,
  lockAnyoneAtStart: lockAnyoneAtStartImpl,
  drawThree: drawThreeImpl,
};
