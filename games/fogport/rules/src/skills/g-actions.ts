import { cardDef, characterDef } from '@fogport/content';
import type { SeatId } from '@platform/game-sdk';
import { moveFromArea } from '../prim/area';
import { burnFromArea } from '../prim/burn';
import { putTop, revealTop, takeFromLook } from '../prim/deck';
import { discardCards } from '../prim/hand';
import { guessIdentity, revealIdentity, viewIdentity } from '../prim/identity';
import { canTarget, isGender } from '../prim/modifiers';
import { isForgeryCard, placeForgeries, placeIntel } from '../prim/place';
import type { ArgSet, FxCtx, SkillImpl, SkillImplMap } from '../registry';
import type { Act, CauseRef, FState, Json } from '../types';
import { allSeats, drawCards, isEncrypted, moveCard, rng } from '../util';

// 批次 G：主動技能：焚毀、放偽報、身分操作（翻開／檢視／宣告）、情報區與手牌互換、牌庫頂展示。
// 所有選擇都在結算時才問（D-RULE-11）：args 只列舉宣告時就能決定的參數，其餘用 ask 拆成多個 phase。
// 需要一次選 3 張以上的代價／目標一律「一次選一張」迴圈（choice.ts：pickMax ≤ 2）。

/** 技能造成的一次效果：親手與出局原因的來源 */
const skillCause = (act: Act): CauseRef => ({ kind: 'skill', seat: act.by, id: act.skill });

/** fx 的 data 可能在模擬世界或舊重播中是 null：一律當成空物件 */
const dataOf = <T extends Record<string, Json>>(data: Json): Partial<T> => (data && typeof data === 'object' && !Array.isArray(data) ? (data as T) : {});

/** 真情報：青報或琥報（含複合） */
const isRealIntel = (token: string): boolean => {
  const cls = cardDef(token).intel.classes;
  return cls.includes('tide') || cls.includes('amber');
};

const otherAlive = (v: { players: ReadonlyArray<{ seat: SeatId; alive: boolean }> }, seat: SeatId): SeatId[] =>
  v.players.filter((p) => p.alive && p.seat !== seat).map((p) => p.seat);

const forgeriesOf = (cards: ReadonlyArray<string>): string[] => cards.filter(isForgeryCard);
const trueIntelsOf = (cards: ReadonlyArray<string>): string[] => cards.filter(isRealIntel);

/** 把選好的牌放回公開展示區（revealTop 的檢視區）；不在檢視區的牌會被忽略 */
function returnRevealed(ctx: FxCtx, cards: string[]): void {
  if (cards.length) putTop(ctx.s, -1, cards, ctx.ev);
}

/** 取得自己情報區中的某張牌；不在就回傳 undefined */
const areaCard = (s: FState, seat: SeatId, token: string) => s.players[seat]!.area.find((e) => e.card === token);

// ───────────── 輕快 ─────────────

/** c03.b1（輕快，隱）：自己回合中，棄 1 張作廢或委託，然後蓋起人物 */
const reloadByDiscardImpl: SkillImpl = {
  effect: 'reloadByDiscard',
  todo: false,
  meta: { tags: ['defense'] },
  // 代價由核心在宣告時棄掉（送出 discarded 事件）；效果只有「蓋起」，由 faceAfterUse 處理
  pays: 'discard',
  args(v, seat) {
    return v.players[seat]!.hand
      .filter((c) => {
        const action = cardDef(c).action;
        return action === 'void' || action === 'commission';
      })
      .map((c): ArgSet => ({ cards: [c] }));
  },
};

/** c03.b2（輕快，顯）：自己回合外，翻開人物並焚毀他人 1 張情報（加密的除外） */
const snipeBriskImpl: SkillImpl = {
  effect: 'snipeOneIntel',
  todo: false,
  meta: { tags: ['harm'], targetsHarm: true },
  args(v, seat) {
    const out: ArgSet[] = [];
    for (const t of otherAlive(v, seat)) {
      if (!canTarget(v, 'snipeOneIntel', seat, t)) continue;
      for (const e of v.players[t]!.area) if (!isEncrypted(v, e.card)) out.push({ targets: [t], ref: e.card });
    }
    return out;
  },
  valid(s, act) {
    const t = act.targets[0];
    return t !== undefined && !!act.ref && !isEncrypted(s, act.ref) && !!areaCard(s, t, act.ref) && s.players[t]!.alive;
  },
  resolve(ctx) {
    burnFromArea(ctx.s, ctx.act.targets[0]!, ctx.act.ref!, ctx.act.by, ctx.ev);
  },
};

type BloodBurstData = { revealed: string[]; forgeries: string[]; i: number; counts: Record<string, number> };

/** 這次分配還能收下偽報的座位（每人每次最多 2 張） */
const bloodBurstSeats = (s: FState, counts: Record<string, number>): SeatId[] =>
  s.players.filter((p) => p.alive && (counts[String(p.seat)] ?? 0) < 2).map((p) => p.seat);

/** c09.b1（輕快，顯）：展示牌庫頂 5 張；偽報分給玩家直接收下，5 張全真或全偽則全部加入手牌 */
const bloodBurstImpl: SkillImpl = {
  effect: 'bloodBurst',
  todo: false,
  meta: { tags: ['harm', 'draw'], targetsHarm: true },
  args: () => [{}],
  resolve(ctx) {
    const { s, act, ev } = ctx;
    if (ctx.phase === 0) {
      const revealed = revealTop(s, 5, ev);
      if (!revealed.length) return ctx.fizzle('cond');
      const forgeries = forgeriesOf(revealed);
      // 全真或全偽：整批加入手牌（牌已在公開展示區，所有人都知道）
      if (!forgeries.length || forgeries.length === revealed.length) {
        for (const c of revealed) {
          if (!takeFromLook(s, -1, c)) continue;
          s.players[act.by]!.hand.push(c);
          s.known[c] = allSeats(s);
        }
        return;
      }
      const seats = bloodBurstSeats(s, {});
      if (!seats.length) return returnRevealed(ctx, revealed);
      ctx.ask(act.by, { q: 'seats', options: seats, pickMin: 1, pickMax: 1, label: 'bloodBurstTo' }, 1, { revealed, forgeries, i: 0, counts: {} });
      return;
    }
    const data = dataOf<BloodBurstData>(ctx.data);
    const revealed = data.revealed ?? [];
    const forgeries = data.forgeries ?? [];
    const counts = { ...(data.counts ?? {}) };
    const i = data.i ?? 0;
    const card = forgeries[i];
    const to = Number(ctx.answer?.[0] ?? -1);
    if (card && s.players[to]?.alive) {
      const placed = placeIntel(s, to, [{ card, from: 'look', owner: -1 }], { by: act.by, via: 'direct', cause: skillCause(act) }, ev);
      if (placed) counts[String(to)] = (counts[String(to)] ?? 0) + 1;
    }
    const next = i + 1;
    const seats = bloodBurstSeats(s, counts);
    if (next < forgeries.length && seats.length) {
      ctx.ask(act.by, { q: 'seats', options: seats, pickMin: 1, pickMax: 1, label: 'bloodBurstTo' }, 1, { revealed, forgeries, i: next, counts });
      return;
    }
    // 剩下的真情報與沒分完的偽報放回牌庫頂（已放進情報區的不在檢視區，會被忽略）
    returnRevealed(ctx, revealed);
  },
};

/** c13.b1（輕快，隱）：蓋起並翻開身分，焚毀自己 1 張偽報；可同時焚毀他人 1 張情報（身分只能翻開一次） */
const revealBurnForgeryImpl: SkillImpl = {
  effect: 'revealBurnForgery',
  todo: false,
  meta: { tags: ['harm'], targetsHarm: true },
  args(v, seat) {
    const p = v.players[seat]!;
    if (p.idRevealed || p.idRevealUsed) return [];
    return p.area.filter((e) => isForgeryCard(e.card)).map((e): ArgSet => ({ ref: e.card }));
  },
  valid(s, act) {
    const p = s.players[act.by]!;
    return !!act.ref && !!areaCard(s, act.by, act.ref) && isForgeryCard(act.ref);
  },
  resolve(ctx) {
    const { s, act, ev } = ctx;
    const me = act.by;
    const own = act.ref!;
    // 全部選擇先問完，最後才翻開身分並焚毀（這樣 valid 在每個 phase 都還看得到自己的偽報）
    const finish = (otherOwner?: SeatId, otherCard?: string) => {
      revealIdentity(s, me, ev, true);
      burnFromArea(s, me, own, me, ev, true);
      if (otherOwner !== undefined && otherCard !== undefined) burnFromArea(s, otherOwner, otherCard, me, ev);
    };
    const candidates = () =>
      otherAlive(s, me).filter((t) => s.players[t]!.area.some((e) => !isEncrypted(s, e.card)) && canTarget(s, 'revealBurnForgery', me, t));
    if (ctx.phase === 0) {
      if (!candidates().length) return finish();
      ctx.ask(me, { q: 'option', options: ['skip', 'burn'], label: 'revealBurnOther' }, 1);
      return;
    }
    if (ctx.phase === 1) {
      if (String(ctx.answer?.[0] ?? 'skip') !== 'burn') return finish();
      const options = candidates();
      if (!options.length) return finish();
      ctx.ask(me, { q: 'seats', options, pickMin: 1, pickMax: 1, label: 'revealBurnTarget' }, 2);
      return;
    }
    if (ctx.phase === 2) {
      const t = Number(ctx.answer?.[0] ?? -1);
      const options = s.players[t]?.area.filter((e) => !isEncrypted(s, e.card)).map((e) => e.card) ?? [];
      if (!options.length) return finish();
      ctx.ask(me, { q: 'cards', zone: 'area', owner: t, options, pickMin: 1, pickMax: 1, done: false, label: 'revealBurnCard' }, 3, { other: t });
      return;
    }
    const { other = -1 } = dataOf<{ other: number }>(ctx.data);
    const card = String(ctx.answer?.[0] ?? '');
    if (!areaCard(s, other, card)) return finish();
    return finish(other, card);
  },
};

/** c15.b2（輕快，固定）：自己回合中翻開身分，棄 3 張偽報手牌，從棄牌堆選 1 張當情報指定一人直接收下 */
const forfeitForgeriesForIntelImpl: SkillImpl = {
  effect: 'forfeitForgeriesForIntel',
  todo: false,
  meta: { tags: ['harm', 'info'], targetsHarm: true },
  args(v, seat) {
    const me = v.players[seat]!;
    return forgeriesOf(me.hand).length >= 3 && v.discard.length ? [{}] : [];
  },
  resolve(ctx) {
    const { s, act, ev } = ctx;
    const me = act.by;
    if (ctx.phase === 0) {
      revealIdentity(s, me, ev);
      const options = forgeriesOf(s.players[me]!.hand);
      if (options.length < 3 || !s.discard.length) return ctx.fizzle('cond');
      ctx.ask(me, { q: 'cards', zone: 'hand', owner: me, options, pickMin: 1, pickMax: 1, done: false, label: 'forfeitForgery' }, 1, { picked: [] });
      return;
    }
    if (ctx.phase === 1) {
      const data = dataOf<{ picked: string[] }>(ctx.data);
      const picked = [...(data.picked ?? [])];
      const card = String(ctx.answer?.[0] ?? '');
      if (card && s.players[me]!.hand.includes(card) && isForgeryCard(card) && !picked.includes(card)) picked.push(card);
      if (picked.length < 3) {
        const options = forgeriesOf(s.players[me]!.hand).filter((c) => !picked.includes(c));
        if (!options.length) return ctx.fizzle('cond');
        ctx.ask(me, { q: 'cards', zone: 'hand', owner: me, options, pickMin: 1, pickMax: 1, done: false, label: 'forfeitForgery' }, 1, { picked });
        return;
      }
      ctx.ask(me, { q: 'cards', zone: 'discard', owner: null, options: [...new Set(s.discard)], pickMin: 1, pickMax: 1, done: false, label: 'forfeitSource' }, 2, { picked });
      return;
    }
    if (ctx.phase === 2) {
      const data = dataOf<{ picked: string[] }>(ctx.data);
      const source = String(ctx.answer?.[0] ?? '');
      if (!s.discard.includes(source)) return ctx.fizzle('ref-gone');
      ctx.ask(me, { q: 'seats', options: s.players.filter((p) => p.alive).map((p) => p.seat), pickMin: 1, pickMax: 1, label: 'forfeitTo' }, 3, { picked: data.picked ?? [], source });
      return;
    }
    const data = dataOf<{ picked: string[]; source: string }>(ctx.data);
    const to = Number(ctx.answer?.[0] ?? -1);
    if (!s.players[to]?.alive) return ctx.fizzle('target-out');
    const picked = (data.picked ?? []).filter((c) => s.players[me]!.hand.includes(c));
    if (picked.length) discardCards(s, me, picked, 'cost', ev);
    placeIntel(s, to, [{ card: data.source, from: 'discard' }], { by: me, via: 'direct', cause: skillCause(act) }, ev);
  },
};

type AssassinMode = 'burn' | 'discard';
type AssassinData = { mode?: AssassinMode; payload?: string; cards?: string[] };

/** 可用的代價：焚毀自己 1 張真情報，或棄 3 張手牌（要把要送出的偽報留在手上；加密的真情報不能焚毀） */
function assassinModes(s: { rulesetId: string; players: ReadonlyArray<{ hand: string[]; area: Array<{ card: string }> }> }, seat: SeatId): AssassinMode[] {
  const p = s.players[seat]!;
  const out: AssassinMode[] = [];
  if (p.area.some((e) => isRealIntel(e.card) && !isEncrypted(s, e.card))) out.push('burn');
  if (p.hand.length >= 4) out.push('discard');
  return out;
}

/** c20.b2（輕快，固定）：他人回合中，焚毀自己 1 張真情報或棄 3 張手牌，把手牌一張偽報指定當回合玩家直接收下 */
const assassinForgeryImpl: SkillImpl = {
  effect: 'assassinForgery',
  todo: false,
  meta: { tags: ['harm'], targetsHarm: true },
  args(v, seat) {
    const me = v.players[seat]!;
    const active = v.active;
    if (active === seat || !v.players[active]!.alive) return [];
    if (!forgeriesOf(me.hand).length) return [];
    if (!assassinModes(v, seat).length) return [];
    return canTarget(v, 'assassinForgery', seat, active) ? [{ targets: [active] }] : [];
  },
  valid(s, act) {
    const t = act.targets[0];
    return t !== undefined && t === s.active && t !== act.by && s.players[t]!.alive;
  },
  resolve(ctx) {
    const { s, act, ev } = ctx;
    const me = act.by;
    const to = act.targets[0];
    if (to === undefined || to !== s.active || !s.players[to]?.alive) return ctx.fizzle('cond');
    const data = dataOf<AssassinData>(ctx.data);
    const placePayload = (payload: string) => {
      if (!s.players[me]!.hand.includes(payload) || !isForgeryCard(payload)) return ctx.fizzle('ref-gone');
      placeIntel(s, to, [{ card: payload, from: 'hand', owner: me }], { by: me, via: 'direct', cause: skillCause(act) }, ev);
    };
    if (ctx.phase === 0) {
      const modes = assassinModes(s, me);
      if (!modes.length) return ctx.fizzle('cond');
      if (modes.length === 1) {
        const mode = modes[0]!;
        const options = forgeriesOf(s.players[me]!.hand);
        ctx.ask(me, { q: 'cards', zone: 'hand', owner: me, options, pickMin: 1, pickMax: 1, done: false, label: 'assassinPayload' }, 2, { mode });
        return;
      }
      ctx.ask(me, { q: 'option', options: modes, label: 'assassinMode' }, 1);
      return;
    }
    if (ctx.phase === 1) {
      const mode = String(ctx.answer?.[0] ?? '') as AssassinMode;
      if (mode !== 'burn' && mode !== 'discard') return ctx.fizzle('cond');
      const options = forgeriesOf(s.players[me]!.hand);
      if (!options.length) return ctx.fizzle('cond');
      ctx.ask(me, { q: 'cards', zone: 'hand', owner: me, options, pickMin: 1, pickMax: 1, done: false, label: 'assassinPayload' }, 2, { mode });
      return;
    }
    if (ctx.phase === 2) {
      const mode = data.mode ?? 'burn';
      const payload = String(ctx.answer?.[0] ?? '');
      if (!s.players[me]!.hand.includes(payload) || !isForgeryCard(payload)) return ctx.fizzle('ref-gone');
      if (mode === 'burn') {
        const options = trueIntelsOf(s.players[me]!.area.map((e) => e.card)).filter((c) => !isEncrypted(s, c));
        if (!options.length) return ctx.fizzle('cond');
        ctx.ask(me, { q: 'cards', zone: 'area', owner: me, options, pickMin: 1, pickMax: 1, done: false, label: 'assassinBurn' }, 3, { mode, payload });
        return;
      }
      const options = s.players[me]!.hand.filter((c) => c !== payload);
      if (options.length < 3) return ctx.fizzle('cond');
      ctx.ask(me, { q: 'cards', zone: 'hand', owner: me, options, pickMin: 1, pickMax: 1, done: false, label: 'assassinDiscard' }, 4, { mode, payload, cards: [] });
      return;
    }
    if (ctx.phase === 3) {
      const burn = String(ctx.answer?.[0] ?? '');
      if (!areaCard(s, me, burn) || !isRealIntel(burn)) return ctx.fizzle('ref-gone');
      burnFromArea(s, me, burn, me, ev);
      return placePayload(data.payload ?? '');
    }
    // phase 4：一次棄一張，湊滿 3 張才送出偽報
    const payload = data.payload ?? '';
    const picked = [...(data.cards ?? [])];
    const card = String(ctx.answer?.[0] ?? '');
    if (card && s.players[me]!.hand.includes(card) && card !== payload && !picked.includes(card)) picked.push(card);
    if (picked.length < 3) {
      const options = s.players[me]!.hand.filter((c) => c !== payload && !picked.includes(c));
      if (options.length < 3 - picked.length) return ctx.fizzle('cond');
      ctx.ask(me, { q: 'cards', zone: 'hand', owner: me, options, pickMin: 1, pickMax: 1, done: false, label: 'assassinDiscard' }, 4, { mode: 'discard', payload, cards: picked });
      return;
    }
    discardCards(s, me, picked, 'cost', ev);
    return placePayload(payload);
  },
};

/** c23.b2（輕快，固定）：自己回合中棄光手牌（至少 4 張），宣言一人的身分並檢視；猜對翻開對方並收下一張情報，猜錯翻開自己 */
const declareIdentityGuessImpl: SkillImpl = {
  effect: 'declareIdentityGuess',
  todo: false,
  meta: { tags: ['info', 'harm'], targetsHarm: true },
  args(v, seat) {
    const me = v.players[seat]!;
    if (me.hand.length < 4) return [];
    return otherAlive(v, seat)
      .filter((t) => canTarget(v, 'declareIdentityGuess', seat, t))
      .map((t): ArgSet => ({ targets: [t] }));
  },
  valid(s, act) {
    const t = act.targets[0];
    return t !== undefined && t !== act.by && s.players[t]!.alive;
  },
  resolve(ctx) {
    const { s, act, ev } = ctx;
    const me = act.by;
    const t = act.targets[0];
    if (t === undefined || t === me || !s.players[t]?.alive) return ctx.fizzle('cond');
    if (ctx.phase === 0) {
      // 棄光手牌是強制代價（沒有選擇，不必在宣告時支付；指令的 cards 上限為 4 張）
      discardCards(s, me, [...s.players[me]!.hand], 'cost', ev);
      ctx.ask(me, { q: 'faction', options: ['tide', 'amber', 'drifter'], label: 'identityGuess' }, 1);
      return;
    }
    if (ctx.phase === 1) {
      const guess = ctx.answer?.[0];
      if (guess !== 'tide' && guess !== 'amber' && guess !== 'drifter') return ctx.fizzle('cond');
      const correct = guessIdentity(s, me, t, guess, ev);
      if (!correct) {
        revealIdentity(s, me, ev);
        return;
      }
      revealIdentity(s, t, ev);
      const options = s.players[t]!.area.filter((e) => !isEncrypted(s, e.card)).map((e) => e.card);
      if (!options.length) return;
      ctx.ask(me, { q: 'cards', zone: 'area', owner: t, options, pickMin: 1, pickMax: 1, done: false, label: 'identityGuessTake' }, 2, { of: t });
      return;
    }
    const { of = t } = dataOf<{ of: number }>(ctx.data);
    const card = String(ctx.answer?.[0] ?? '');
    if (!areaCard(s, of, card) || isEncrypted(s, card)) return ctx.fizzle('ref-gone');
    placeIntel(s, me, [{ card, from: 'area', owner: of }], { by: me, via: 'direct', cause: skillCause(act) }, ev);
  },
};

// ───────────── 經典 ─────────────

/** c01.k4（經典 ◎）：在自己面前放 1 張偽報（從手牌），然後抽 1 張 */
const selfForgeryDrawImpl: SkillImpl = {
  effect: 'selfForgeryDraw',
  todo: false,
  meta: { tags: ['draw'] },
  args(v, seat) {
    return forgeriesOf(v.players[seat]!.hand).map((c): ArgSet => ({ ref: c }));
  },
  valid(s, act) {
    const ref = act.ref;
    return !!ref && s.players[act.by]!.hand.includes(ref) && isForgeryCard(ref);
  },
  resolve(ctx) {
    const { s, act, ev } = ctx;
    const ref = act.ref!;
    if (!s.players[act.by]!.hand.includes(ref) || !isForgeryCard(ref)) return ctx.fizzle('ref-gone');
    placeIntel(s, act.by, [{ card: ref, from: 'hand', owner: act.by }], { by: act.by, via: 'place', cause: skillCause(act) }, ev);
    drawCards(s, act.by, 1, ev);
  },
};

/** c02.k2（經典 ○）：蓋起自己並與另一人互看身分；對方是開局蓋著、現在已翻開的潛伏人物時，可從手牌放 1 張偽報在自己面前並把對方蓋起 */
const coverAndMutualPeekImpl: SkillImpl = {
  effect: 'coverAndMutualPeek',
  todo: false,
  meta: { tags: ['info', 'defense'] },
  args(v, seat) {
    return otherAlive(v, seat)
      .filter((t) => canTarget(v, 'coverAndMutualPeek', seat, t))
      .map((t): ArgSet => ({ targets: [t] }));
  },
  valid(s, act) {
    const t = act.targets[0];
    return t !== undefined && t !== act.by && s.players[t]!.alive;
  },
  resolve(ctx) {
    const { s, act, ev } = ctx;
    const me = act.by;
    const t = act.targets[0]!;
    const cover = (seat: SeatId) => {
      const p = s.players[seat]!;
      if (!p.faceUp) return;
      p.faceUp = false;
      ev.push({ t: 'flip', seat, faceUp: false, character: p.character });
    };
    if (ctx.phase === 0) {
      cover(me);
      viewIdentity(s, me, t, ev);
      viewIdentity(s, t, me, ev);
      const tp = s.players[t]!;
      const latent = !!tp.character && tp.charPublic && tp.faceUp && characterDef(tp.character).classicHidden;
      if (!latent || !forgeriesOf(s.players[me]!.hand).length) return;
      ctx.ask(me, { q: 'option', options: ['skip', 'place'], label: 'allyForgery' }, 1);
      return;
    }
    if (ctx.phase === 1) {
      if (String(ctx.answer?.[0] ?? 'skip') !== 'place') return;
      const options = forgeriesOf(s.players[me]!.hand);
      if (!options.length) return;
      ctx.ask(me, { q: 'cards', zone: 'hand', owner: me, options, pickMin: 1, pickMax: 1, done: false, label: 'allyForgeryCard' }, 2);
      return;
    }
    const card = String(ctx.answer?.[0] ?? '');
    if (!s.players[me]!.hand.includes(card) || !isForgeryCard(card)) return ctx.fizzle('ref-gone');
    placeIntel(s, me, [{ card, from: 'hand', owner: me }], { by: me, via: 'place', cause: skillCause(act) }, ev);
    cover(t);
  },
};

/** c02.k3（經典 ◎）：翻開自己與另一名玩家的身分牌 */
const revealBothIdentitiesImpl: SkillImpl = {
  effect: 'revealBothIdentities',
  todo: false,
  meta: { tags: ['info'] },
  args(v, seat) {
    return otherAlive(v, seat)
      .filter((t) => canTarget(v, 'revealBothIdentities', seat, t))
      .map((t): ArgSet => ({ targets: [t] }));
  },
  valid(s, act) {
    const t = act.targets[0];
    return t !== undefined && t !== act.by && s.players[t]!.alive;
  },
  resolve(ctx) {
    const t = ctx.act.targets[0]!;
    revealIdentity(ctx.s, ctx.act.by, ctx.ev);
    revealIdentity(ctx.s, t, ctx.ev);
  },
};

type SnipeData = { burned: number; target: SeatId };

/** c03.k1（經典 ●）：翻開人物，焚毀另一名玩家面前最多 3 張情報（技能不能被作廢） */
const snipeThreeIntelImpl: SkillImpl = {
  effect: 'snipeThreeIntel',
  todo: false,
  meta: { tags: ['harm'], targetsHarm: true },
  args(v, seat) {
    return otherAlive(v, seat)
      .filter((t) => v.players[t]!.area.length > 0 && canTarget(v, 'snipeThreeIntel', seat, t))
      .map((t): ArgSet => ({ targets: [t] }));
  },
  valid(s, act) {
    const t = act.targets[0];
    return t !== undefined && s.players[t]!.alive;
  },
  resolve(ctx) {
    const { s, act, ev } = ctx;
    const data = dataOf<SnipeData>(ctx.data);
    const target = data.target ?? act.targets[0]!;
    if (!s.players[target]?.alive) return ctx.fizzle('target-out');
    if (ctx.phase === 0) {
      if (!s.players[target]!.area.length) return ctx.fizzle('cond');
      const options = s.players[target]!.area.map((e) => e.card);
      ctx.ask(act.by, { q: 'cards', zone: 'area', owner: target, options, pickMin: 1, pickMax: 1, done: false, label: 'snipeThree' }, 1, { burned: 0, target });
      return;
    }
    const card = String(ctx.answer?.[0] ?? '');
    if (card && areaCard(s, target, card)) {
      burnFromArea(s, target, card, act.by, ev);
      data.burned = (data.burned ?? 0) + 1;
    }
    // 空回答＝停手（第二次之後可以只燒 1、2 張）
    if (!card) return;
    if ((data.burned ?? 0) < 3 && s.players[target]!.area.length) {
      const options = s.players[target]!.area.map((e) => e.card);
      ctx.ask(act.by, { q: 'cards', zone: 'area', owner: target, options, pickMin: 0, pickMax: 1, done: true, label: 'snipeThree' }, 1, { burned: data.burned ?? 0, target });
    }
  },
};

/** c03.k2（經典 ◎）：焚毀場上任一張情報（不能被作廢）。限定技、非可回應：出牌階段與所有回應點都能用 */
const snipeAnyIntelImpl: SkillImpl = {
  effect: 'snipeAnyIntel',
  todo: false,
  meta: { tags: ['harm'], targetsHarm: true },
  args(v) {
    const out: ArgSet[] = [];
    for (const p of v.players) if (p.alive) for (const e of p.area) out.push({ targets: [p.seat], ref: e.card });
    return out;
  },
  valid: (s, act) => !!act.ref && act.targets.length === 1 && s.players[act.targets[0]!]!.area.some((e) => e.card === act.ref),
  resolve(ctx) {
    burnFromArea(ctx.s, ctx.act.targets[0]!, ctx.act.ref!, ctx.act.by, ctx.ev);
  },
};

/** c06.k1（經典 ●）：翻開人物，把另一名玩家面前 1 張情報放回牌庫頂 */
const returnIntelToDeckImpl: SkillImpl = {
  effect: 'returnIntelToDeck',
  todo: false,
  meta: { tags: ['harm'], targetsHarm: true },
  args(v, seat) {
    const out: ArgSet[] = [];
    for (const t of otherAlive(v, seat)) {
      if (!canTarget(v, 'returnIntelToDeck', seat, t)) continue;
      for (const e of v.players[t]!.area) out.push({ targets: [t], ref: e.card });
    }
    return out;
  },
  valid(s, act) {
    const t = act.targets[0];
    return t !== undefined && s.players[t]!.alive && !!act.ref && !!areaCard(s, t, act.ref);
  },
  resolve(ctx) {
    const { s, act, ev } = ctx;
    const t = act.targets[0]!;
    // 情報區的牌是公開的：放回牌庫頂之後，所有人都知道最上面是哪張
    if (moveFromArea(s, t, act.ref!, 'deckTop', ev)) s.known[act.ref!] = allSeats(s);
  },
};

type RoseData = { revealed: string[]; picked: string[]; max: number };

/** c09.k1（經典 ●）：指定另一名玩家並展示牌庫頂 2 張；其中有偽報可在他面前放最多 3 張偽報，否則最多 1 張 */
const roseImpl: SkillImpl = {
  effect: 'bloodRose',
  todo: false,
  meta: { tags: ['harm'], targetsHarm: true },
  args(v, seat) {
    return otherAlive(v, seat)
      .filter((t) => canTarget(v, 'bloodRose', seat, t))
      .map((t): ArgSet => ({ targets: [t] }));
  },
  valid(s, act) {
    const t = act.targets[0];
    return t !== undefined && s.players[t]!.alive;
  },
  resolve(ctx) {
    const { s, act, ev } = ctx;
    const to = act.targets[0]!;
    if (!s.players[to]?.alive) return ctx.fizzle('target-out');
    if (ctx.phase === 0) {
      const revealed = revealTop(s, 2, ev);
      const max = revealed.some(isForgeryCard) ? 3 : 1;
      const options = forgeriesOf(s.players[act.by]!.hand);
      if (!options.length) return returnRevealed(ctx, revealed);
      ctx.ask(act.by, { q: 'cards', zone: 'hand', owner: act.by, options, pickMin: 0, pickMax: 1, done: true, label: 'roseForgery' }, 1, { revealed, picked: [], max });
      return;
    }
    const data = dataOf<RoseData>(ctx.data);
    const revealed = data.revealed ?? [];
    const picked = [...(data.picked ?? [])];
    const card = String(ctx.answer?.[0] ?? '');
    const stop = !card;
    if (card && s.players[act.by]!.hand.includes(card) && isForgeryCard(card) && !picked.includes(card)) picked.push(card);
    const max = data.max ?? 1;
    if (!stop && picked.length < max) {
      const options = forgeriesOf(s.players[act.by]!.hand).filter((c) => !picked.includes(c));
      if (options.length) {
        ctx.ask(act.by, { q: 'cards', zone: 'hand', owner: act.by, options, pickMin: 0, pickMax: 1, done: true, label: 'roseForgery' }, 1, { revealed, picked, max });
        return;
      }
    }
    if (picked.length) placeForgeries(s, to, picked, 'hand', act.by, { by: act.by, via: 'place', cause: skillCause(act) }, ev);
    returnRevealed(ctx, revealed);
  },
};

/** c10.k1（經典 ●）：翻開人物，抽另一名玩家最多 3 張手牌（隨機），然後他抽 1 張 */
const pullHandsGiveDrawImpl: SkillImpl = {
  effect: 'pullHandsGiveDraw',
  todo: false,
  meta: { tags: ['harm', 'draw'], targetsHarm: true },
  args(v, seat) {
    return otherAlive(v, seat)
      .filter((t) => (v.players[t]!.handCount ?? 0) > 0 && canTarget(v, 'pullHandsGiveDraw', seat, t))
      .map((t): ArgSet => ({ targets: [t] }));
  },
  valid(s, act) {
    const t = act.targets[0];
    return t !== undefined && s.players[t]!.alive;
  },
  resolve(ctx) {
    const { s, act, ev } = ctx;
    const me = act.by;
    const t = act.targets[0]!;
    if (!s.players[t]?.alive) return ctx.fizzle('target-out');
    const takeAndDraw = (count: number) => {
      const hand = s.players[t]!.hand;
      const r = rng(s);
      for (let i = 0; i < count && hand.length; i++) {
        const card = r.pick(hand);
        moveCard(s, t, me, card, [me, t]);
        ev.push({ t: 'take', seat: me, from: t, card });
      }
      drawCards(s, t, 1, ev);
    };
    if (ctx.phase === 0) {
      const hand = s.players[t]!.hand;
      if (!hand.length) return takeAndDraw(0);
      const n = Math.min(3, hand.length);
      if (n === 1) return takeAndDraw(1);
      ctx.ask(me, { q: 'option', options: Array.from({ length: n }, (_, i) => String(i + 1)), label: 'pullCount' }, 1, { target: t });
      return;
    }
    const data = dataOf<{ target: number }>(ctx.data);
    const target = data.target ?? t;
    const count = Math.max(1, Math.min(3, Number(ctx.answer?.[0] ?? 1)));
    takeAndDraw(count);
  },
};

/** c18.k3（經典 ◎）：把自己面前 1 張真情報收為手牌 */
const reclaimRealIntelImpl: SkillImpl = {
  effect: 'reclaimRealIntel',
  todo: false,
  meta: { tags: ['draw'] },
  args(v, seat) {
    return v.players[seat]!.area.filter((e) => isRealIntel(e.card) && !isEncrypted(v, e.card)).map((e): ArgSet => ({ ref: e.card }));
  },
  valid(s, act) {
    return !!act.ref && !!areaCard(s, act.by, act.ref) && isRealIntel(act.ref) && !isEncrypted(s, act.ref);
  },
  resolve(ctx) {
    moveFromArea(ctx.s, ctx.act.by, ctx.act.ref!, 'hand', ctx.ev);
  },
};

/** c19.k2（經典 ○）：把 4 張手牌交給一名玩家，然後獲得他面前任一張情報（一回合可多次） */
const bribeHandsTakeIntelImpl: SkillImpl = {
  effect: 'bribeHandsTakeIntel',
  todo: false,
  meta: { tags: ['info', 'draw'] },
  args(v, seat) {
    if (v.players[seat]!.hand.length < 4) return [];
    return otherAlive(v, seat)
      .filter((t) => v.players[t]!.area.length > 0 && canTarget(v, 'bribeHandsTakeIntel', seat, t))
      .map((t): ArgSet => ({ targets: [t] }));
  },
  valid(s, act) {
    const t = act.targets[0];
    return t !== undefined && s.players[t]!.alive;
  },
  resolve(ctx) {
    const { s, act, ev } = ctx;
    const me = act.by;
    const t = act.targets[0]!;
    if (!s.players[t]?.alive) return ctx.fizzle('target-out');
    if (ctx.phase === 0) {
      if (s.players[me]!.hand.length < 4 || !s.players[t]!.area.length) return ctx.fizzle('cond');
      ctx.ask(me, { q: 'cards', zone: 'hand', owner: me, options: [...s.players[me]!.hand], pickMin: 1, pickMax: 1, done: false, label: 'bribeGift' }, 1, { gift: [] });
      return;
    }
    if (ctx.phase === 1) {
      const data = dataOf<{ gift: string[] }>(ctx.data);
      const gift = [...(data.gift ?? [])];
      const card = String(ctx.answer?.[0] ?? '');
      if (card && s.players[me]!.hand.includes(card) && !gift.includes(card)) gift.push(card);
      if (gift.length < 4) {
        const options = s.players[me]!.hand.filter((c) => !gift.includes(c));
        if (!options.length) return ctx.fizzle('cond');
        ctx.ask(me, { q: 'cards', zone: 'hand', owner: me, options, pickMin: 1, pickMax: 1, done: false, label: 'bribeGift' }, 1, { gift });
        return;
      }
      ctx.ask(me, { q: 'cards', zone: 'area', owner: t, options: s.players[t]!.area.map((e) => e.card), pickMin: 1, pickMax: 1, done: false, label: 'bribeIntel' }, 2, { gift });
      return;
    }
    const data = dataOf<{ gift: string[] }>(ctx.data);
    const card = String(ctx.answer?.[0] ?? '');
    if (!areaCard(s, t, card)) return ctx.fizzle('ref-gone');
    const gift = (data.gift ?? []).filter((c) => s.players[me]!.hand.includes(c));
    for (const c of gift) {
      moveCard(s, me, t, c, [me, t]);
      ev.push({ t: 'give', from: me, to: t, card: c });
    }
    placeIntel(s, me, [{ card, from: 'area', owner: t }], { by: me, via: 'place', cause: skillCause(act) }, ev);
  },
};

/** c19.k3（經典 ◎）：棄自己面前 2 張真情報，獲得另一名玩家面前任一張情報 */
const sellRealIntelsImpl: SkillImpl = {
  effect: 'sellRealIntels',
  todo: false,
  meta: { tags: ['harm', 'info'], targetsHarm: true },
  args(v, seat) {
    if (trueIntelsOf(v.players[seat]!.area.map((e) => e.card)).length < 2) return [];
    return otherAlive(v, seat)
      .filter((t) => v.players[t]!.area.length > 0 && canTarget(v, 'sellRealIntels', seat, t))
      .map((t): ArgSet => ({ targets: [t] }));
  },
  valid(s, act) {
    const t = act.targets[0];
    return t !== undefined && s.players[t]!.alive;
  },
  resolve(ctx) {
    const { s, act, ev } = ctx;
    const me = act.by;
    const t = act.targets[0]!;
    if (!s.players[t]?.alive) return ctx.fizzle('target-out');
    if (ctx.phase === 0) {
      const own = trueIntelsOf(s.players[me]!.area.map((e) => e.card));
      if (own.length < 2 || !s.players[t]!.area.length) return ctx.fizzle('cond');
      ctx.ask(me, { q: 'cards', zone: 'area', owner: me, options: own, pickMin: 1, pickMax: 1, done: false, label: 'sellCost' }, 1, { cost: [] });
      return;
    }
    if (ctx.phase === 1) {
      const data = dataOf<{ cost: string[] }>(ctx.data);
      const cost = [...(data.cost ?? [])];
      const card = String(ctx.answer?.[0] ?? '');
      if (card && areaCard(s, me, card) && isRealIntel(card) && !cost.includes(card)) cost.push(card);
      if (cost.length < 2) {
        const options = trueIntelsOf(s.players[me]!.area.map((e) => e.card)).filter((c) => !cost.includes(c));
        if (!options.length) return ctx.fizzle('cond');
        ctx.ask(me, { q: 'cards', zone: 'area', owner: me, options, pickMin: 1, pickMax: 1, done: false, label: 'sellCost' }, 1, { cost });
        return;
      }
      ctx.ask(me, { q: 'cards', zone: 'area', owner: t, options: s.players[t]!.area.map((e) => e.card), pickMin: 1, pickMax: 1, done: false, label: 'sellGain' }, 2, { cost });
      return;
    }
    const data = dataOf<{ cost: string[] }>(ctx.data);
    const card = String(ctx.answer?.[0] ?? '');
    if (!areaCard(s, t, card)) return ctx.fizzle('ref-gone');
    for (const c of data.cost ?? []) if (areaCard(s, me, c)) moveFromArea(s, me, c, 'discard', ev);
    placeIntel(s, me, [{ card, from: 'area', owner: t }], { by: me, via: 'place', cause: skillCause(act) }, ev);
  },
};

type BurnThreeData = { burned: number; owner?: SeatId };

/** c25.k2（經典 ○）：自己回合翻開身分牌，焚毀場上最多 3 張偽報（技能不能被作廢） */
const burnThreeForgeriesImpl: SkillImpl = {
  effect: 'burnThreeForgeries',
  todo: false,
  meta: { tags: ['harm', 'help'] },
  args(v) {
    return v.players.some((p) => p.area.some((e) => isForgeryCard(e.card))) ? [{}] : [];
  },
  resolve(ctx) {
    const { s, act, ev } = ctx;
    const me = act.by;
    const data = dataOf<BurnThreeData>(ctx.data);
    const owners = () => s.players.filter((p) => p.alive && p.area.some((e) => isForgeryCard(e.card))).map((p) => p.seat);
    if (ctx.phase === 0) {
      revealIdentity(s, me, ev);
      const options = owners();
      if (!options.length) return ctx.fizzle('cond');
      ctx.ask(me, { q: 'seats', options, pickMin: 1, pickMax: 1, label: 'burnForgeriesOwner' }, 1, { burned: 0 });
      return;
    }
    if (ctx.phase === 1) {
      const target = Number(ctx.answer?.[0] ?? -1);
      const options = s.players[target]?.area.filter((e) => isForgeryCard(e.card)).map((e) => e.card) ?? [];
      if (!options.length) return; // 空回答＝停手
      ctx.ask(me, { q: 'cards', zone: 'area', owner: target, options, pickMin: 1, pickMax: 1, done: false, label: 'burnForgeriesCard' }, 2, { burned: data.burned ?? 0, owner: target });
      return;
    }
    const owner = data.owner ?? -1;
    const card = String(ctx.answer?.[0] ?? '');
    if (owner >= 0 && card && areaCard(s, owner, card) && isForgeryCard(card)) {
      burnFromArea(s, owner, card, me, ev);
      data.burned = (data.burned ?? 0) + 1;
    }
    const options = owners();
    if ((data.burned ?? 0) < 3 && options.length) {
      ctx.ask(me, { q: 'seats', options, pickMin: 0, pickMax: 1, label: 'burnForgeriesOwner' }, 1, { burned: data.burned ?? 0 });
    }
  },
};

/** c25.k3（經典 ◎）：棄光手牌，把自己 1 張偽報放到任一位男性玩家面前 */
const dumpForgeryOnMaleImpl: SkillImpl = {
  effect: 'dumpForgeryOnMale',
  todo: false,
  meta: { tags: ['harm'], targetsHarm: true },
  args(v, seat) {
    const out: ArgSet[] = [];
    const forgeries = v.players[seat]!.area.filter((e) => isForgeryCard(e.card) && !isEncrypted(v, e.card));
    for (const p of v.players) {
      if (!p.alive || !isGender(v, p.seat, 'male')) continue;
      if (!canTarget(v, 'dumpForgeryOnMale', seat, p.seat)) continue;
      for (const e of forgeries) out.push({ targets: [p.seat], ref: e.card });
    }
    return out;
  },
  valid(s, act) {
    const t = act.targets[0];
    return (
      t !== undefined &&
      s.players[t]!.alive &&
      isGender(s, t, 'male') &&
      !!act.ref &&
      !!areaCard(s, act.by, act.ref) &&
      isForgeryCard(act.ref)
    );
  },
  resolve(ctx) {
    const { s, act, ev } = ctx;
    const t = act.targets[0]!;
    const ref = act.ref!;
    if (!s.players[t]?.alive || !isGender(s, t, 'male') || !areaCard(s, act.by, ref)) return ctx.fizzle('cond');
    discardCards(s, act.by, [...s.players[act.by]!.hand], 'cost', ev);
    placeIntel(s, t, [{ card: ref, from: 'area', owner: act.by }], { by: act.by, via: 'place', cause: skillCause(act) }, ev);
  },
};

// 批次 G：20 個技能效果全部實作。
export const SKILLS_G: SkillImplMap = {
  // c03.b1
  reloadByDiscard: reloadByDiscardImpl,
  // c03.b2
  snipeOneIntel: snipeBriskImpl,
  // c09.b1
  bloodBurst: bloodBurstImpl,
  // c13.b1
  revealBurnForgery: revealBurnForgeryImpl,
  // c15.b2
  forfeitForgeriesForIntel: forfeitForgeriesForIntelImpl,
  // c20.b2
  assassinForgery: assassinForgeryImpl,
  // c23.b2
  declareIdentityGuess: declareIdentityGuessImpl,
  // c01.k4
  selfForgeryDraw: selfForgeryDrawImpl,
  // c02.k2
  coverAndMutualPeek: coverAndMutualPeekImpl,
  // c02.k3
  revealBothIdentities: revealBothIdentitiesImpl,
  // c03.k1
  snipeThreeIntel: snipeThreeIntelImpl,
  // c03.k2
  snipeAnyIntel: snipeAnyIntelImpl,
  // c06.k1
  returnIntelToDeck: returnIntelToDeckImpl,
  // c09.k1
  bloodRose: roseImpl,
  // c10.k1
  pullHandsGiveDraw: pullHandsGiveDrawImpl,
  // c18.k3
  reclaimRealIntel: reclaimRealIntelImpl,
  // c19.k2
  bribeHandsTakeIntel: bribeHandsTakeIntelImpl,
  // c19.k3
  sellRealIntels: sellRealIntelsImpl,
  // c25.k2
  burnThreeForgeries: burnThreeForgeriesImpl,
  // c25.k3
  dumpForgeryOnMale: dumpForgeryOnMaleImpl,
};
