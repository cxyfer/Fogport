import { cardDef } from '@fogport/content';
import type { SeatId } from '@platform/game-sdk';
import { interceptCard } from '../cards/intercept';
import { skipCard } from '../cards/skip';
import { handleTransmit } from '../flow/xmit';
import { arriveAt } from '../prim/arrive';
import { burnFromArea } from '../prim/burn';
import { addFlag } from '../prim/classic';
import { lookTop, putTop } from '../prim/deck';
import { grantExtraXmit } from '../prim/extra-xmit';
import { discardCards } from '../prim/hand';
import { canTarget } from '../prim/modifiers';
import { isForgeryCard, placeIntel } from '../prim/place';
import { setTurnFlag } from '../prim/phase';
import { swapArea, swapXmitWithDeckTop } from '../prim/replace';
import { differentColor } from '../prim/traits';
import { todoSkill, type ArgSet, type SkillImpl, type SkillImplMap } from '../registry';
import { skillAvailable, skillsOf } from '../skillstate';
import type { FState } from '../types';
import { drawCards, isEncrypted, moveCard, rng, union } from '../util';

// 批次 C：傳遞干擾：替換、改由自己收下、抵達與傳回時機、額外傳出、傳出方式修飾。
// 與傳遞狀態機耦合最深的一批：綁定傳遞的效果用 bindsXmit／valid 檢查 Xmit.id 是否還在，
// 「視為使用某牌」的技能直接重用 cards/intercept.ts、cards/skip.ts 的 resolve（不修改那兩個檔案）。

const SHIELD_FLAG = 'shieldXmit';
const COURIER_FLAG = 'forgeryCourier';
const GIVE_FLAG = 'declareGive';
const TAKE_FLAG = 'declareTake';

/** 真情報：青報或琥報（含複合） */
const isRealIntel = (token: string): boolean => {
  const cls = cardDef(token).intel.classes;
  return cls.includes('tide') || cls.includes('amber');
};

/** 手牌中所有兩張的組合（付代價列舉用） */
function handPairs(hand: string[]): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < hand.length; i++) for (let j = i + 1; j < hand.length; j++) out.push([hand[i]!, hand[j]!]);
  return out;
}

/** 情報區中可以焚毀／替換的牌（加密牌不能動） */
const swappable = (s: { rulesetId: string }, card: string): boolean => !isEncrypted(s, card);

// ───────────── 輕快 ─────────────

/** c02.b2（輕快，固定）：他人的情報進入接收宣告時，互換你的一張真情報與對方一張情報（不算接收） */
const swapRealIntelAtRecvImpl: SkillImpl = {
  effect: 'swapRealIntelAtRecv',
  todo: false,
  meta: { tags: ['xmit', 'info'] },
  args(v, seat, at) {
    if (at.at !== 'point' || at.point !== 'recv') return [];
    const x = v.xmit;
    if (!x?.declared || x.declared.seat === seat) return [];
    const declared = x.declared.seat;
    const other = v.players[declared]!;
    if (!other.alive || !other.area.some((e) => swappable(v, e.card))) return [];
    return v.players[seat]!.area.filter((e) => isRealIntel(e.card) && swappable(v, e.card)).map((e): ArgSet => ({ targets: [declared], ref: e.card }));
  },
  valid(s, act) {
    const x = s.xmit;
    if (!x?.declared || !act.ref) return false;
    return act.targets.length === 1 && act.targets[0] === x.declared.seat && s.players[act.by]!.area.some((e) => e.card === act.ref);
  },
  resolve(ctx) {
    const { s, act, ev } = ctx;
    const x = s.xmit;
    if (!x?.declared) return ctx.fizzle('xmit-gone');
    const other = x.declared.seat;
    if (ctx.phase === 0) {
      const options = s.players[other]!.area.filter((e) => swappable(s, e.card)).map((e) => e.card);
      if (!options.length) return ctx.fizzle('cond');
      ctx.ask(act.by, { q: 'cards', zone: 'area', owner: other, options, pickMin: 1, pickMax: 1, done: false, label: 'swapRealIntel' }, 1, { other });
      return;
    }
    const data = ctx.data as unknown as { other?: number } | null;
    const target = typeof data?.other === 'number' ? data.other : other;
    const card = String(ctx.answer?.[0] ?? '');
    if (!act.ref) return ctx.fizzle('cond');
    swapArea(s, { seat: act.by, card: act.ref }, { seat: target, card }, act.by, ev);
  },
};

/** c04.b1（輕快，隱）：他人的情報進入接收宣告時，棄 1 張窺鏡或 2 張手牌，蓋起並焚毀對方 1 張情報 */
const counterBurnAtRecvImpl: SkillImpl = {
  effect: 'counterBurnAtRecv',
  todo: false,
  meta: { tags: ['xmit', 'harm'], targetsHarm: true },
  pays: 'discard',
  args(v, seat, at) {
    if (at.at !== 'point' || at.point !== 'recv') return [];
    const x = v.xmit;
    if (!x?.declared || x.declared.seat === seat) return [];
    if (!v.players[x.declared.seat]!.area.some((e) => swappable(v, e.card))) return [];
    const hand = v.players[seat]!.hand;
    const out: ArgSet[] = [];
    for (const c of hand) if (cardDef(c).action === 'peek') out.push({ targets: [x.declared.seat], cards: [c] });
    for (const pair of handPairs(hand)) out.push({ targets: [x.declared.seat], cards: pair });
    return out;
  },
  valid(s, act) {
    const x = s.xmit;
    return !!x?.declared && act.targets.length === 1 && act.targets[0] === x.declared.seat;
  },
  resolve(ctx) {
    const { s, act, ev } = ctx;
    const x = s.xmit;
    if (!x?.declared) return ctx.fizzle('xmit-gone');
    const other = x.declared.seat;
    if (ctx.phase === 0) {
      const options = s.players[other]!.area.filter((e) => swappable(s, e.card)).map((e) => e.card);
      if (!options.length) return ctx.fizzle('cond');
      ctx.ask(act.by, { q: 'cards', zone: 'area', owner: other, options, pickMin: 1, pickMax: 1, done: false, label: 'counterBurn' }, 1, { other });
      return;
    }
    const data = ctx.data as unknown as { other?: number } | null;
    const target = typeof data?.other === 'number' ? data.other : other;
    const card = String(ctx.answer?.[0] ?? '');
    burnFromArea(s, target, card, act.by, ev);
  },
};

/** c04.b2（輕快，顯）：他人的情報進入接收宣告時，翻開並改由你直接收下 */
const takeOverRecvImpl: SkillImpl = {
  effect: 'takeOverRecv',
  todo: false,
  meta: { tags: ['xmit', 'defense'] },
  bindsXmit: true,
  args(v, seat, at) {
    if (at.at !== 'point' || at.point !== 'recv') return [];
    const x = v.xmit;
    if (!x?.declared || x.declared.seat === seat) return [];
    return [{ targets: [x.declared.seat] }];
  },
  valid(s, act) {
    const x = s.xmit;
    return !!x?.declared && act.targets.length === 1 && act.targets[0] === x.declared.seat && x.declared.seat !== act.by;
  },
  resolve(ctx) {
    const { s, act, ev } = ctx;
    const x = s.xmit;
    if (!x?.declared) return ctx.fizzle('xmit-gone');
    placeIntel(s, act.by, [{ from: 'xmit' }], { by: act.by, mode: x.mode, via: 'direct', cause: { kind: 'skill', seat: act.by, id: act.skill } }, ev);
  },
};

/** c08.b2（輕快，顯）：他人回合中檢視一張未翻開的情報，再選翻開並抽 1 張或維持不變 */
const quickPeekIntelImpl: SkillImpl = {
  effect: 'quickPeekIntel',
  todo: false,
  meta: { tags: ['xmit', 'info'] },
  args(v, seat, at) {
    const point = (at.at === 'point' || at.at === 'receive') && !!v.xmit && !v.xmit.faceUp;
    return point ? [{}] : [];
  },
  valid: (s) => !!s.xmit && !s.xmit.faceUp,
  resolve(ctx) {
    const { s, act, ev } = ctx;
    const x = s.xmit;
    if (!x || x.faceUp) return ctx.fizzle('xmit-gone');
    if (ctx.phase === 0) {
      s.known[x.card] = union(s.known[x.card] ?? [], [act.by]);
      ev.push({ t: 'peek', seat: act.by, card: x.card });
      // 逾時預設不翻開（對自己最中性）
      ctx.ask(act.by, { q: 'option', options: ['keep', 'reveal'], label: 'quickPeekIntel' }, 1);
      return;
    }
    if (String(ctx.answer?.[0] ?? 'keep') !== 'reveal') return;
    x.faceUp = true;
    delete s.known[x.card];
    drawCards(s, act.by, 1, ev);
  },
};

/** c11.b2（輕快，顯）：自己回合外情報傳到你面前時，公開它並交給另一名玩家（不能拒收） */
const exposeAndHandoffImpl: SkillImpl = {
  effect: 'exposeAndHandoff',
  todo: false,
  meta: { tags: ['xmit', 'info'] },
  args(v, seat, at) {
    if (at.at !== 'receive') return [];
    const x = v.xmit;
    if (!x || x.candidate !== seat) return [];
    return v.players
      .filter((p) => p.alive && p.seat !== seat && canTarget(v, 'exposeAndHandoff', seat, p.seat))
      .map((p): ArgSet => ({ targets: [p.seat] }));
  },
  valid(s, act) {
    const x = s.xmit;
    const t = act.targets[0];
    if (!x || x.candidate !== act.by || t === undefined || t === act.by) return false;
    return act.targets.length === 1 && s.players[t]!.alive;
  },
  resolve(ctx) {
    const { s, act, ev } = ctx;
    const x = s.xmit;
    const t = act.targets[0];
    if (!x) return ctx.fizzle('xmit-gone');
    if (t === undefined || !s.players[t]!.alive) return ctx.fizzle('target-out');
    // 公開傳遞中的情報（所有人看得到），再交給對方；對方視為被強制收下
    x.faceUp = true;
    delete s.known[x.card];
    x.forcedBy.push({ seat: t, by: act.by, why: 'skill' });
    arriveAt(s, t);
    ev.push({ t: 'flag', seat: t, flag: 'must' });
  },
};

/** c13.b2（輕快，顯）：自己回合棄任意張手牌，抽「棄牌數 + 2」張；本回合額外傳出一次且方式任選 */
const redrawExtraSendImpl: SkillImpl = {
  effect: 'redrawExtraSend',
  todo: false,
  meta: { tags: ['draw', 'xmit'] },
  args: () => [{}],
  resolve(ctx) {
    const { s, act, ev } = ctx;
    const p = s.players[act.by]!;
    const count = typeof ctx.data === 'number' ? ctx.data : 0;
    if (ctx.phase === 0) {
      ctx.ask(act.by, { q: 'cards', zone: 'hand', owner: act.by, options: [...p.hand], pickMin: 0, pickMax: 1, done: true, label: 'redrawExtraSend' }, 1, 0);
      return;
    }
    const card = ctx.answer?.[0];
    if (typeof card === 'string') {
      if (!p.hand.includes(card)) return ctx.fizzle('ref-gone');
      discardCards(s, act.by, [card], 'cost', ev);
      const next = count + 1;
      if (p.hand.length) {
        ctx.ask(act.by, { q: 'cards', zone: 'hand', owner: act.by, options: [...p.hand], pickMin: 0, pickMax: 1, done: true, label: 'redrawExtraSend' }, 1, next);
        return;
      }
      drawCards(s, act.by, next + 2, ev);
    } else {
      drawCards(s, act.by, count + 2, ev);
    }
    grantExtraXmit(s, act.by, { anyMode: true });
  },
};

/**
 * c14.b2（輕快，固定，必須執行）：傳出情報時宣言「接收者抽 2 張」或「你抽接收者 1 張手牌」。
 * 傳出宣告時只記下宣言（公開的 turnFlags），等這張情報真的被收下時才執行。
 */
const declareGiveOrTakeImpl: SkillImpl = {
  effect: 'declareGiveOrTake',
  todo: false,
  meta: { tags: ['draw', 'info'] },
  on: ['transmitted', 'received'],
  relation(v, owner, _def, t) {
    if (t.id === 'transmitted') return t.seat === owner && t.sender === owner;
    if (t.id !== 'received') return false;
    if (t.sender !== owner || t.seat === null || t.seat === owner) return false;
    const flags = v.players[owner]!.turnFlags;
    return flags.includes(GIVE_FLAG) || flags.includes(TAKE_FLAG);
  },
  args: () => [{}],
  valid(s, act, trig) {
    if (!trig) return false;
    if (trig.id === 'transmitted') return !!s.xmit;
    const flags = s.players[act.by]!.turnFlags;
    return flags.includes(GIVE_FLAG) || flags.includes(TAKE_FLAG);
  },
  resolve(ctx) {
    const { s, act, ev, trig } = ctx;
    if (!trig) return ctx.fizzle('cond');
    const p = s.players[act.by]!;
    if (trig.id === 'transmitted') {
      if (ctx.phase === 0) {
        // 逾時預設「接收者抽 2 張」（對自己最中性）
        ctx.ask(act.by, { q: 'option', options: ['give', 'take'], label: 'declareGiveOrTake' }, 1);
        return;
      }
      const pick = String(ctx.answer?.[0] ?? 'give');
      p.turnFlags = p.turnFlags.filter((f) => f !== GIVE_FLAG && f !== TAKE_FLAG);
      p.turnFlags.push(pick === 'take' ? TAKE_FLAG : GIVE_FLAG);
      return;
    }
    const take = p.turnFlags.includes(TAKE_FLAG);
    p.turnFlags = p.turnFlags.filter((f) => f !== GIVE_FLAG && f !== TAKE_FLAG);
    const receiver = trig.seat;
    if (receiver === null || !s.players[receiver]!.alive) return;
    if (take) {
      const hand = s.players[receiver]!.hand;
      if (!hand.length) return;
      const card = rng(s).pick(hand);
      moveCard(s, receiver, act.by, card, [act.by, receiver]);
      ev.push({ t: 'take', seat: act.by, from: receiver, card });
    } else {
      drawCards(s, receiver, 2, ev);
    }
  },
};

/**
 * c18.b2（輕快，固定）：有人情報接收時，抽 1 張，再把至少 2 張手牌與該情報洗混，
 * 隨機取 1 張當新情報，其餘放到牌庫底。隨機一律走 state 的 rng（同種子同結果）。
 */
const shuffleHatIntelImpl: SkillImpl = {
  effect: 'shuffleHatIntel',
  todo: false,
  meta: { tags: ['xmit', 'info'] },
  args(v, seat, at) {
    if (at.at !== 'point' || at.point !== 'recv') return [];
    const x = v.xmit;
    if (!x?.declared) return [];
    return v.players[seat]!.hand.length >= 2 ? [{}] : [];
  },
  valid(s, act) {
    const x = s.xmit;
    return !!x?.declared && s.players[act.by]!.hand.length >= 2;
  },
  resolve(ctx) {
    const { s, act, ev } = ctx;
    const x = s.xmit;
    if (!x?.declared) return ctx.fizzle('xmit-gone');
    if (ctx.phase === 0) {
      drawCards(s, act.by, 1, ev);
      const hand = s.players[act.by]!.hand;
      if (hand.length < 2) return ctx.fizzle('cond');
      ctx.ask(act.by, { q: 'cards', zone: 'hand', owner: act.by, options: [...hand], pickMin: 2, pickMax: 2, done: false, label: 'shuffleHatIntel' }, 1);
      return;
    }
    const picked = (ctx.answer ?? []).map(String);
    const hand = s.players[act.by]!.hand;
    if (picked.length !== 2 || new Set(picked).size !== 2 || !picked.every((c) => hand.includes(c))) return ctx.fizzle('ref-gone');
    const old = x.card;
    const wasFaceUp = x.faceUp;
    const oldKnown = [...(s.known[old] ?? [])];
    const p = s.players[act.by]!;
    for (const c of picked) {
      p.hand = p.hand.filter((t) => t !== c);
      s.known[c] = union(s.known[c] ?? [], [act.by]);
    }
    const pool = [old, ...picked];
    const shuffled = rng(s).shuffle(pool);
    const next = shuffled[0]!;
    const rest = shuffled.slice(1);
    x.card = next;
    x.origin = act.by;
    x.faceUp = false;
    // 洗混的人看過這三張：新的情報由他（以及原本就知道的人）知道
    s.known[next] = next === old ? union(oldKnown, [act.by]) : union(s.known[next] ?? [], [act.by]);
    // 其餘的牌放牌庫底；原本公開過的牌大家都知道它是哪張
    for (const c of rest) {
      s.deck.unshift(c);
      s.known[c] = c === old ? (wasFaceUp ? s.players.map((q) => q.seat) : union(oldKnown, [act.by])) : union(s.known[c] ?? [], [act.by]);
    }
    if (next !== old) ev.push({ t: 'replace', zone: 'xmit', seat: act.by, out: old, in: next, faceUp: false, outTo: [...(s.known[old] ?? [])], outPublic: wasFaceUp });
  },
};

/** c22.b1（輕快，固定）：他人的情報進入接收宣告時，棄 1 張手牌，檢視該情報與牌庫頂，選擇是否互換 */
const peekSwapDeckTopImpl: SkillImpl = {
  effect: 'peekSwapDeckTop',
  todo: false,
  meta: { tags: ['xmit', 'info'] },
  pays: 'discard',
  args(v, seat, at) {
    if (at.at !== 'point' || at.point !== 'recv') return [];
    const x = v.xmit;
    if (!x?.declared || x.declared.seat === seat) return [];
    const declared = x.declared.seat;
    if (!v.deckCount && !v.discard.length) return [];
    return v.players[seat]!.hand.map((c): ArgSet => ({ targets: [declared], cards: [c] }));
  },
  valid(s, act) {
    const x = s.xmit;
    return !!x?.declared && act.targets.length === 1 && act.targets[0] === x.declared.seat && act.targets[0] !== act.by;
  },
  resolve(ctx) {
    const { s, act, ev } = ctx;
    const x = s.xmit;
    if (!x) return ctx.fizzle('xmit-gone');
    if (ctx.phase === 0) {
      const top = lookTop(s, act.by, 1, ev);
      if (!top.length) return ctx.fizzle('cond');
      s.known[x.card] = union(s.known[x.card] ?? [], [act.by]);
      ev.push({ t: 'peek', seat: act.by, card: x.card });
      ctx.ask(act.by, { q: 'option', options: ['keep', 'swap'], label: 'peekSwapTop' }, 1, { top: top[0]! });
      return;
    }
    const data = ctx.data as unknown as { top?: string } | null;
    const top = data?.top;
    if (typeof top !== 'string') return;
    // 先放回牌庫頂；要換時由原語與傳遞中的情報交換（保持朝向、責任歸屬變成替換者）
    putTop(s, act.by, [top], ev);
    if (String(ctx.answer?.[0] ?? 'keep') !== 'swap') return;
    swapXmitWithDeckTop(s, act.by, ev);
  },
};

// ───────────── 經典 ─────────────

/** c04.k1（經典 ●）：翻開並視為使用攔截；重用攔截牌的 resolve（技能本身不能被作廢） */
const asInterceptImpl: SkillImpl = {
  effect: 'asIntercept',
  todo: false,
  meta: { tags: ['xmit', 'defense'] },
  bindsXmit: true,
  args(v, seat, at) {
    if (at.at !== 'point' || at.point !== 'xmit') return [];
    return v.xmit && v.xmit.sender !== seat ? [{}] : [];
  },
  valid: (s, act) => !!s.xmit && s.xmit.sender !== act.by,
  resolve(ctx) {
    interceptCard.resolve(ctx);
  },
};

/** c04.k2（經典 ○）：他人在傳遞階段攔截／換單你面前的情報時，抽 1 張並焚毀該玩家面前 1 張情報 */
const counterInterceptSwapImpl: SkillImpl = {
  effect: 'counterInterceptSwap',
  todo: false,
  meta: { tags: ['draw', 'harm'], targetsHarm: true },
  // 只依公開資訊：情報現在就在你面前（目前位置或候選者是你）。ViewLike 沒有 xmit，條件放在 args／valid
  args: (v, seat, at) => (at.at === 'offer' && !!v.xmit && (v.xmit.candidate === seat || v.xmit.pos === seat) ? [{}] : []),
  valid(s, act, trig) {
    const x = s.xmit;
    const by = trig?.by;
    if (!x || by === null || by === undefined) return false;
    return (x.candidate === act.by || x.pos === act.by) && s.players[by]!.alive;
  },
  resolve(ctx) {
    const { s, act, ev, trig } = ctx;
    const user = trig?.by;
    if (user === null || user === undefined) return ctx.fizzle('cond');
    if (ctx.phase === 1) {
      burnFromArea(s, user, String(ctx.answer?.[0] ?? ''), act.by, ev);
      return;
    }
    drawCards(s, act.by, 1, ev);
    const options = s.players[user]!.area.filter((e) => swappable(s, e.card)).map((e) => e.card);
    if (!options.length) return;
    ctx.ask(act.by, { q: 'cards', zone: 'area', owner: user, options, pickMin: 1, pickMax: 1, done: false, label: 'counterInterceptSwap' }, 1, { user });
  },
};

/** c04.k3（經典 ◎）：用攔截收下情報後，從棄牌堆選一張與它不同色的牌當自己的情報 */
const pickOffColorAfterInterceptImpl: SkillImpl = {
  effect: 'pickOffColorAfterIntercept',
  todo: false,
  meta: { tags: ['info'] },
  args: () => [{}],
  when: (_v, seat, t) => t.id === 'received' && t.extra.interceptedBy === seat,
  valid(s, act, trig) {
    const card = trig?.card;
    return trig?.extra.interceptedBy === act.by && !!card && s.players[act.by]!.area.some((e) => e.card === card);
  },
  resolve(ctx) {
    const { s, act, ev, trig } = ctx;
    const received = trig?.card;
    if (!received) return ctx.fizzle('cond');
    if (ctx.phase === 0) {
      const dual = cardDef(received).intel.classes.length > 1;
      // 「不同顏色」＝沒有共同類別；複合情報只能選純色的牌
      const options = [...new Set(s.discard.filter((c) => differentColor(c, received) && (!dual || cardDef(c).intel.classes.length === 1)))];
      if (!options.length) return ctx.fizzle('cond');
      ctx.ask(act.by, { q: 'cards', zone: 'discard', owner: null, options, pickMin: 1, pickMax: 1, done: false, label: 'pickOffColor' }, 1, { options });
      return;
    }
    const data = ctx.data as unknown as { options?: string[] } | null;
    const card = String(ctx.answer?.[0] ?? '');
    if (!data?.options?.includes(card) || !s.discard.includes(card)) return ctx.fizzle('ref-gone');
    placeIntel(s, act.by, [{ card, from: 'discard' }], { by: act.by, via: 'place', cause: { kind: 'skill', seat: act.by, id: act.skill } }, ev);
  },
};

/** c08.k1（經典 ●）：傳遞時翻開並檢視傳遞中的情報（已公開的不能用），抽 1 張 */
const quickPeekDrawImpl: SkillImpl = {
  effect: 'quickPeekDraw',
  todo: false,
  meta: { tags: ['xmit', 'info', 'draw'] },
  args(v, seat, at) {
    if (at.at !== 'point' || (at.point !== 'xmit' && at.point !== 'arrive')) return [];
    return v.xmit && !v.xmit.faceUp ? [{}] : [];
  },
  valid: (s) => !!s.xmit && !s.xmit.faceUp,
  resolve(ctx) {
    const { s, act, ev } = ctx;
    const x = s.xmit;
    if (!x || x.faceUp) return ctx.fizzle('xmit-gone');
    s.known[x.card] = union(s.known[x.card] ?? [], [act.by]);
    ev.push({ t: 'peek', seat: act.by, card: x.card });
    drawCards(s, act.by, 1, ev);
  },
};

/** 不受影響的牌種（c08.k3）：技能仍然有效 */
const SHIELDED: ReadonlySet<string> = new Set(['intercept', 'swap', 'consign', 'peek']);

/** c08.k3（經典 ◎）：本回合你傳出的情報不受攔截、換單、過手、窺鏡影響（技能仍有效） */
const shieldSentIntelImpl: SkillImpl = {
  effect: 'shieldSentIntel',
  todo: false,
  meta: { tags: ['xmit', 'defense'] },
  args: () => [{}],
  resolve(ctx) {
    setTurnFlag(ctx.s, ctx.act.by, SHIELD_FLAG);
  },
  mods: {
    xmitImmune: (m, x, effect) =>
      x.sender === m.owner && m.s.players[m.owner]!.turnFlags.includes(SHIELD_FLAG) && SHIELDED.has(effect),
  },
};

/** c09.k2（經典 ◎）：自己回合把手中一張偽報當專遞傳出，目標視為被急件鎖定 */
const kissForgeryCourierImpl: SkillImpl = {
  effect: 'kissForgeryCourier',
  todo: false,
  meta: { tags: ['xmit', 'harm'], targetsHarm: true },
  args(v, seat) {
    return !v.xmit && v.players[seat]!.alive && v.players[seat]!.hand.some(isForgeryCard) ? [{}] : [];
  },
  valid(s, act) {
    return !s.xmit && s.players[act.by]!.alive && s.players[act.by]!.hand.some(isForgeryCard);
  },
  resolve(ctx) {
    const { s, act, ev } = ctx;
    const p = s.players[act.by]!;
    if (s.xmit) return ctx.fizzle('cond');
    if (ctx.phase === 0) {
      const options = p.hand.filter(isForgeryCard);
      if (!options.length) return ctx.fizzle('cond');
      ctx.ask(act.by, { q: 'cards', zone: 'hand', owner: act.by, options, pickMin: 1, pickMax: 1, done: false, label: 'kissForgery' }, 1);
      return;
    }
    if (ctx.phase === 1) {
      const card = String(ctx.answer?.[0] ?? '');
      if (!p.hand.includes(card) || !isForgeryCard(card)) return ctx.fizzle('ref-gone');
      const targets = s.players.filter((q) => q.alive && q.seat !== act.by).map((q) => q.seat);
      if (!targets.length) return ctx.fizzle('cond');
      ctx.ask(act.by, { q: 'seats', options: targets, pickMin: 1, pickMax: 1, label: 'kissTarget' }, 2, { card });
      return;
    }
    const data = ctx.data as unknown as { card?: string } | null;
    const card = data?.card;
    const target = Number(ctx.answer?.[0]);
    if (typeof card !== 'string' || !p.hand.includes(card) || !isForgeryCard(card)) return ctx.fizzle('ref-gone');
    if (!s.players[target]?.alive || target === act.by) return ctx.fizzle('target-out');
    // 這是本回合的傳出：不再進入一般的傳遞階段
    s.xmitLeft = 0;
    handleTransmit(s, act.by, { t: 'transmit', card, mode: 'courier', target }, ev);
    const x = s.xmit;
    if (x) addFlag(s, x, target, 'must', ev);
  },
};

/** c11.k3（經典 ◎）：自己回合，你的任一張偽報可以當專遞使用 */
const forgeryAsCourierImpl: SkillImpl = {
  effect: 'forgeryAsCourier',
  todo: false,
  meta: { tags: ['xmit'] },
  args: () => [{}],
  resolve(ctx) {
    setTurnFlag(ctx.s, ctx.act.by, COURIER_FLAG);
  },
  mods: {
    transmitModes: (m, seat, card) =>
      seat === m.owner && m.s.players[m.owner]!.turnFlags.includes(COURIER_FLAG) && isForgeryCard(card) ? ['courier'] : null,
  },
};

/** c22.k3 是否還能提供「先看牌庫頂 5 張」的強化（常駐、限定一次） */
function deepLookDef(s: FState, seat: SeatId) {
  const ref = skillsOf(s, seat).find((r) => r.def.effect === 'deepDeckLook');
  return ref && skillAvailable(s, seat, ref.def) ? ref.def : null;
}

/** c22.k2（經典 ○）：情報傳到你面前時，可與牌庫頂第 1 張牌互換（保持朝向，之後仍可收下或拒收）。
 *  c22.k3 生效時，先看牌庫頂最多 5 張並選 1 張來換（消耗限定技）。 */
const swapWithDeckTopImpl: SkillImpl = {
  effect: 'swapWithDeckTop',
  todo: false,
  meta: { tags: ['info', 'xmit'] },
  args: (v, seat, at) => (at.at === 'point' && at.point === 'arrive' && v.xmit?.candidate === seat && !v.xmit.declared ? [{}] : []),
  valid: (s, act) => !!s.xmit && s.xmit.candidate === act.by && !s.xmit.declared,
  resolve(ctx) {
    const { s, act, ev } = ctx;
    if (ctx.phase === 0) {
      const deep = deepLookDef(s, act.by);
      if (deep) {
        const cards = lookTop(s, act.by, 5, ev);
        if (cards.length) {
          // 限定技：這次使用消耗掉，之後的偷龍轉鳳回到只看牌庫頂 1 張
          s.players[act.by]!.gameUses.push(deep.id);
          ctx.ask(act.by, { q: 'cards', zone: 'look', owner: act.by, options: cards, pickMin: 1, pickMax: 1, done: false, label: 'deepDeckLook' }, 1, { cards });
          return;
        }
      }
      swapXmitWithDeckTop(s, act.by, ev);
      return;
    }
    const data = ctx.data as unknown as { cards?: string[] } | null;
    const cards = data?.cards ?? [];
    const chosen = String(ctx.answer?.[0] ?? '');
    if (!cards.includes(chosen)) return ctx.fizzle('ref-gone');
    const rest = cards.filter((c) => c !== chosen);
    if (rest.length) putTop(s, act.by, rest, ev);
    putTop(s, act.by, [chosen], ev);
    swapXmitWithDeckTop(s, act.by, ev);
  },
};

/** c22.k3（經典 ◎，常駐）：使用偷龍轉鳳時先看牌庫頂最多 5 張再選 1 張換；行為在 c22.k2 的 resolve */
const deepDeckLookImpl: SkillImpl = {
  effect: 'deepDeckLook',
  todo: false,
  meta: { tags: ['info'] },
};

/** c23.k1（經典 ○）：傳遞時棄 1 張手牌，翻開一張傳遞中的暗傳；若為偽報抽 2 張 */
const exposeSealedDrawImpl: SkillImpl = {
  effect: 'exposeSealedDraw',
  todo: false,
  meta: { tags: ['xmit', 'info', 'draw'] },
  pays: 'discard',
  args(v, seat, at) {
    if (at.at !== 'point' || (at.point !== 'xmit' && at.point !== 'arrive')) return [];
    if (!v.xmit || v.xmit.faceUp) return [];
    return v.players[seat]!.hand.map((c): ArgSet => ({ cards: [c] }));
  },
  valid: (s) => !!s.xmit && !s.xmit.faceUp,
  resolve(ctx) {
    const { s, ev } = ctx;
    const x = s.xmit;
    if (!x || x.faceUp) return ctx.fizzle('xmit-gone');
    x.faceUp = true;
    delete s.known[x.card];
    if (isForgeryCard(x.card)) drawCards(s, ctx.act.by, 2, ev);
  },
};

/** c24.k1（經典 ○）：傳遞時蓋起人物並視為使用封鎖；重用封鎖牌的 resolve（技能不能被作廢） */
const coverAsSkipImpl: SkillImpl = {
  effect: 'coverAsSkip',
  todo: false,
  meta: { tags: ['xmit', 'harm'], targetsHarm: true },
  args(v, seat, at) {
    if (at.at !== 'point' || at.point !== 'xmit') return [];
    const x = v.xmit;
    if (!x || x.sender === seat) return [];
    const out: ArgSet[] = [];
    for (const p of v.players) {
      if (!p.alive || p.seat === x.sender || x.skip.includes(p.seat)) continue;
      if (!canTarget(v, 'skip', seat, p.seat)) continue;
      out.push({ targets: [p.seat] });
    }
    return out;
  },
  valid(s, act) {
    const x = s.xmit;
    return !!x && act.targets.length === 1 && act.targets[0] !== x.sender;
  },
  resolve(ctx) {
    const { s, act, ev } = ctx;
    const p = s.players[act.by]!;
    skipCard.resolve(ctx);
    // 技能效果：蓋起人物（人物已公開過，charPublic 不變）
    if (p.faceUp) {
      p.faceUp = false;
      ev.push({ t: 'flip', seat: p.seat, faceUp: false, character: p.character });
    }
  },
};

export const SKILLS_C: SkillImplMap = {
  // c02.b2
  swapRealIntelAtRecv: swapRealIntelAtRecvImpl,
  // c04.b1
  counterBurnAtRecv: counterBurnAtRecvImpl,
  // c04.b2
  takeOverRecv: takeOverRecvImpl,
  // c08.b2
  quickPeekIntel: quickPeekIntelImpl,
  // c11.b2
  exposeAndHandoff: exposeAndHandoffImpl,
  // c13.b2
  redrawExtraSend: redrawExtraSendImpl,
  // c14.b2
  declareGiveOrTake: declareGiveOrTakeImpl,
  // c18.b2
  shuffleHatIntel: shuffleHatIntelImpl,
  // c22.b1
  peekSwapDeckTop: peekSwapDeckTopImpl,
  // c04.k1
  asIntercept: asInterceptImpl,
  // c04.k2
  counterInterceptSwap: counterInterceptSwapImpl,
  // c04.k3
  pickOffColorAfterIntercept: pickOffColorAfterInterceptImpl,
  // c08.k1
  quickPeekDraw: quickPeekDrawImpl,
  // c08.k3
  shieldSentIntel: shieldSentIntelImpl,
  // c09.k2
  kissForgeryCourier: kissForgeryCourierImpl,
  // c11.k3
  forgeryAsCourier: forgeryAsCourierImpl,
  // c22.k2
  swapWithDeckTop: swapWithDeckTopImpl,
  // c22.k3
  deepDeckLook: deepDeckLookImpl,
  // c23.k1
  exposeSealedDraw: exposeSealedDrawImpl,
  // c24.k1
  coverAsSkip: coverAsSkipImpl,
};
