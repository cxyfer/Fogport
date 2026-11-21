import { cardDef, RULESET_ACTIONS } from '@fogport/content';
import type { SeatId } from '@platform/game-sdk';
import { burnFromArea } from '../prim/burn';
import { borrowSkill, borrowable } from '../prim/borrow';
import { addFlag } from '../prim/classic';
import { discardCards } from '../prim/hand';
import { viewIdentity } from '../prim/identity';
import { isForgeryCard } from '../prim/place';
import { todoSkill, type Alias, type ArgSet, type SkillImpl, type SkillImplMap } from '../registry';
import { skillsOf } from '../skillstate';
import type { FState, StackItem } from '../types';
import { allSeats, drawCards, isEncrypted, moveCard, union } from '../util';

// 批次 E：修飾器（10）：替代用法、時機延伸、不可指定、不可回應、不可作廢、改寫牌效果、技能暫借（9）、技能版作廢。
// 修飾器只在擁有者人物翻開時生效（D-RULE-05）；需要影響他人合法指令的掛鉤都掛在公開人物（fixed／○）上。

const isRealIntel = (token: string): boolean => {
  const cls = cardDef(token).intel.classes;
  return cls.includes('tide') || cls.includes('amber');
};

const hasFlag = (s: { players: ReadonlyArray<{ turnFlags: string[] }> }, seat: SeatId, flag: string): boolean =>
  s.players[seat]!.turnFlags.includes(flag);

// ─── c01.b1 情報區的真情報可當功能牌 ───

/**
 * c01.b1（輕快 固定）：情報區中已收下的真情報可以當任意功能牌打出。
 * 🔶 後半句「委託被當成情報時效果視為作廢」：內容層的 commission 沒有 onReceivedAsIntel，
 * 目前沒有可對應的結算點，暫不實作，待核對（不影響替代用法）。
 */
const intelAsCardImpl: SkillImpl = {
  effect: 'intelAsCard',
  todo: false,
  meta: { tags: ['info', 'harm'] },
  mods: {
    aliases: (m, seat) =>
      seat !== m.owner
        ? []
        : RULESET_ACTIONS[m.s.ruleset].map(
            (as): Alias => ({ accept: isRealIntel, from: 'area', as, skill: m.skill.id }),
          ),
  },
};

// ─── c01.b2 他人的探口風／委託不能指定你；出局時不公開身分 ───

const probeShieldImpl: SkillImpl = {
  effect: 'probeShield',
  todo: false,
  meta: { tags: ['defense'] },
  mods: {
    // 他人（by !== owner）的探口風與委託不能指定擁有者；自己指定自己不受影響
    canTarget: (m, effect, by, target) =>
      !(target === m.owner && by !== m.owner && (effect === 'probe' || effect === 'commission')),
    /** 出局時不翻開身分牌（除非宣告勝利；勝利的宣告點尚未 emit，見 ENGINE_DESIGN §11.9） */
    hideIdentityOnElim: (m, seat) => seat === m.owner,
  },
};

// ─── c07.b1 抄檢多 1 個目標；可收入被作廢或挑撥的牌 ───

/**
 * c07.b1（輕快 固定）：抄檢可多指定 1 個目標；被你作廢或挑撥的牌可以收入手牌。
 * - extraTargets：rummage 的 args 依 extraTargetsFor 列出「恰好 1 + 額外數」個目標，valid 也接受。
 * - 收入手牌：訂閱 cardVoided（by＝作廢者）與 cardResolved（extra.divertedBy＝挑撥者）；
 *   兩者發生時牌都已進公開棄牌堆，以可選詢問窗口發動，從棄牌堆取回手牌。
 */
const rummageReachImpl: SkillImpl = {
  effect: 'rummageReach',
  todo: false,
  meta: { tags: ['info'] },
  on: ['cardVoided', 'cardResolved'],
  optional: true,
  relation: (_v, owner, _def, t) => {
    if (t.id === 'cardVoided') return t.by === owner;
    if (t.id === 'cardResolved') return t.extra.divertedBy === owner;
    return true;
  },
  when: (_v, seat, t) => {
    // 面朝下使用的牌被作廢或結算後移出遊戲，不在公開棄牌堆，不能收回
    if (t.knownBy || !t.card) return false;
    if (t.id === 'cardVoided') return t.by === seat;
    if (t.id === 'cardResolved') return t.extra.divertedBy === seat;
    return false;
  },
  args: () => [{}],
  mods: {
    extraTargets: (m, effect, by) => (by === m.owner && effect === 'rummage' ? 1 : 0),
  },
  resolve(ctx) {
    const token = ctx.trig?.card;
    if (!token) return ctx.fizzle('cond');
    const i = ctx.s.discard.lastIndexOf(token);
    if (i < 0) return ctx.fizzle('ref-gone');
    ctx.s.discard.splice(i, 1);
    ctx.s.players[ctx.act.by]!.hand.push(token);
    // 這張牌本來就在公開的棄牌堆，所有人知道它現在在誰手上
    ctx.s.known[token] = allSeats(ctx.s);
    ctx.ev.push({ t: 'take', seat: ctx.act.by, from: ctx.trig?.by ?? ctx.act.by, card: token });
  },
};

// ─── c16.b1 急件與抄檢可在他人回合使用 ───

const outOfTurnLockRummageImpl: SkillImpl = {
  effect: 'outOfTurnLockRummage',
  todo: false,
  meta: { tags: ['xmit'] },
  mods: {
    extraTiming: (m, seat, effect) => {
      if (seat !== m.owner || m.s.active === m.owner) return null;
      if (effect !== 'lock' && effect !== 'rummage') return null;
      // 他人回合的所有回應點；anyTurn 只放寬這一筆的回合限制
      return { slots: ['card', 'xmit', 'arrive', 'recv', 'back', 'preXmit'], anyTurn: true };
    },
  },
};

// ─── c17.b2 探口風與布告改成三選一 ───

const INTERROGATE_DISCARD = 'discard2';
const INTERROGATE_BURN = 'burnReal';
const INTERROGATE_PEEK = 'peekIdentity';

const interrogateProbeImpl: SkillImpl = {
  effect: 'interrogateProbe',
  todo: false,
  meta: { tags: ['harm', 'info'], targetsHarm: true },
  mods: {
    // 擁有者使用探口風或布告時改寫成這個效果（結算時改用 skill:interrogateProbe）
    cardOverride: (m, act) =>
      act.by === m.owner && (act.effect === 'probe' || act.effect === 'notice') ? 'skill:interrogateProbe' : null,
  },
  valid(s, act) {
    const t = act.targets[0];
    return t !== undefined && s.players[t]!.alive;
  },
  resolve(ctx) {
    const { s, act, ev } = ctx;
    const t = act.targets[0];
    if (t === undefined || !s.players[t]!.alive) return ctx.fizzle('target-out');
    const target = s.players[t]!;
    const finish = (): void => {
      // 探口風正常使用時移出遊戲；布告照一般牌進棄牌堆
      if (act.effect === 'probe') ctx.exileCard();
    };
    const realIntels = (): string[] =>
      target.area.filter((e) => isRealIntel(e.card) && !isEncrypted(s, e.card)).map((e) => e.card);

    if (ctx.phase === 0) {
      const options: string[] = [];
      if (target.hand.length >= 2) options.push(INTERROGATE_DISCARD);
      if (realIntels().length) options.push(INTERROGATE_BURN);
      options.push(INTERROGATE_PEEK);
      if (options.length === 1) {
        viewIdentity(s, act.by, t, ev);
        finish();
        return;
      }
      ctx.ask(t, { q: 'option', options, label: 'interrogateChoice' }, 1);
      return;
    }
    if (ctx.phase === 1) {
      const choice = String(ctx.answer?.[0] ?? '');
      if (choice === INTERROGATE_DISCARD && target.hand.length >= 2) {
        ctx.ask(
          t,
          { q: 'cards', zone: 'hand', owner: t, options: [...target.hand], pickMin: 2, pickMax: 2, done: false, label: 'interrogateDiscard' },
          2,
        );
        return;
      }
      const real = realIntels();
      if (choice === INTERROGATE_BURN && real.length) {
        ctx.ask(t, { q: 'cards', zone: 'area', owner: t, options: real, pickMin: 1, pickMax: 1, done: false, label: 'interrogateBurn' }, 3);
        return;
      }
      viewIdentity(s, act.by, t, ev);
      finish();
      return;
    }
    if (ctx.phase === 2) {
      const picked = (ctx.answer ?? []).map(String).filter((c) => target.hand.includes(c));
      if (picked.length) discardCards(s, t, picked, 'effect', ev);
      finish();
      return;
    }
    if (ctx.phase === 3) {
      const card = String(ctx.answer?.[0] ?? '');
      if (card) burnFromArea(s, t, card, act.by, ev);
      finish();
    }
  },
};

// ─── c19.b1 技能暫借 ───

const borrowSkillImpl: SkillImpl = {
  effect: 'borrowSkill',
  todo: false,
  meta: { tags: ['info', 'help'] },
  args(v, seat, at) {
    if (at.at !== 'offer' || at.trig.id !== 'turnStart') return [];
    const me = v.players[seat]!;
    if (me.borrowed) return [];
    const out: ArgSet[] = [];
    for (const p of v.players) {
      if (!p.alive || p.seat === seat || p.borrowed || p.lent) continue;
      for (const ref of skillsOf(v, p.seat)) {
        if (ref.borrowed) continue;
        // 只借非狀態技能：輕快固定技，經典不限
        if (ref.def.ruleset === 'brisk' && ref.def.state !== 'fixed') continue;
        out.push({ targets: [p.seat], opt: ref.def.id });
      }
    }
    return out;
  },
  valid(s, act) {
    const t = act.targets[0];
    const skill = typeof act.data.opt === 'string' ? act.data.opt : '';
    return t !== undefined && !!skill && borrowable(s, t, skill);
  },
  resolve(ctx) {
    const t = ctx.act.targets[0];
    const skill = String(ctx.act.data.opt ?? '');
    if (t === undefined || !skill) return ctx.fizzle('cond');
    borrowSkill(ctx.s, ctx.act.by, t, skill, ctx.ev);
  },
};

// ─── c22.b2 委託／抄檢改成強制他人傳出指定的手牌 ───

const forcedSendCommissionImpl: SkillImpl = {
  effect: 'forcedSendCommission',
  todo: false,
  meta: { tags: ['info', 'harm'], targetsHarm: true },
  mods: {
    cardOverride(m, act) {
      if (act.by !== m.owner || act.from !== 'hand') return null;
      if (act.effect !== 'commission' && act.effect !== 'rummage') return null;
      // 只在他人回合、尚未傳出（委託的 preXmit 時機）改寫；自己的回合照原效果
      if (m.s.active === m.owner) return null;
      return 'skill:forcedSendCommission';
    },
  },
  valid(s, act) {
    const active = s.players[s.active]!;
    return s.active !== act.by && !s.xmit && active.alive && active.hand.length > 0;
  },
  resolve(ctx) {
    const { s, act, ev } = ctx;
    const active = s.players[s.active]!;
    if (s.active === act.by || s.xmit || !active.alive) return ctx.fizzle('cond');
    if (ctx.phase === 0) {
      if (!active.hand.length) return ctx.fizzle('cond');
      for (const c of active.hand) s.known[c] = union(s.known[c] ?? [], [act.by]);
      ev.push({ t: 'hand-seen', seat: act.by, of: active.seat, cards: [...active.hand] });
      ctx.ask(
        act.by,
        { q: 'cards', zone: 'hand', owner: active.seat, options: [...active.hand], pickMin: 1, pickMax: 1, done: false, label: 'forcedSendPick' },
        1,
      );
      return;
    }
    const card = String(ctx.answer?.[0] ?? '');
    if (!card || !active.hand.includes(card)) return ctx.fizzle('ref-gone');
    // 委託的限制由 legal 的 constrainedHand 套用；forced 優先於顏色
    s.xmitConstraint = { by: act.by, color: cardDef(card).intel.classes[0] ?? 'forgery', forced: card };
    // 委託正常使用時移出遊戲；抄檢照一般牌進棄牌堆
    if (act.effect === 'commission') ctx.exileCard(allSeats(s));
  },
};

// ─── c01.k2 被探口風時可任選身分動作 ───

const probeBluffImpl: SkillImpl = {
  effect: 'probeBluff',
  todo: false,
  meta: { tags: ['defense', 'info'] },
  mods: {
    idActionChoice: (m, seat, token) => seat === m.owner && cardDef(token).action === 'probe',
  },
};

// ─── c05.k3 本回合使用的牌不能被回應 ───

const UNRESPONDABLE_CARDS_FLAG = 'unrespondableCards';

const unrespondableCardsImpl: SkillImpl = {
  effect: 'unrespondableCards',
  todo: false,
  meta: { tags: ['defense'] },
  args: () => [{}],
  resolve(ctx) {
    const p = ctx.s.players[ctx.act.by]!;
    if (!p.turnFlags.includes(UNRESPONDABLE_CARDS_FLAG)) p.turnFlags.push(UNRESPONDABLE_CARDS_FLAG);
  },
  mods: {
    unrespondable: (m, act) =>
      act.src === 'card' && act.by === m.owner && hasFlag(m.s, m.owner, UNRESPONDABLE_CARDS_FLAG),
  },
};

// ─── c06.k3 指定他人視為被急件指定 ───

const forceLockOtherImpl: SkillImpl = {
  effect: 'forceLockOther',
  todo: false,
  meta: { tags: ['xmit', 'harm'], targetsHarm: true },
  args(v, seat) {
    // 這回合的傳遞已經結束（且目前沒有傳遞中）時，急件鎖定沒有對象可作用
    if (!v.xmit && (v.xmitNth ?? 0) > 0) return [];
    const out: ArgSet[] = [];
    for (const p of v.players) {
      if (!p.alive || p.seat === seat) continue;
      if (v.xmit && p.seat === v.xmit.sender) continue;
      out.push({ targets: [p.seat] });
    }
    return out;
  },
  valid(s, act) {
    const t = act.targets[0];
    if (!s.xmit && s.xmitNth > 0) return false;
    return t !== undefined && t !== act.by && s.players[t]!.alive && (!s.xmit || t !== s.xmit.sender);
  },
  resolve(ctx) {
    const t = ctx.act.targets[0]!;
    if (ctx.s.xmit) addFlag(ctx.s, ctx.s.xmit, t, 'must', ctx.ev);
    else if (!ctx.s.turnLocks.includes(t)) ctx.s.turnLocks.push(t);
  },
};

// ─── c07.k1 技能版作廢 ───

const voidAnyCardImpl: SkillImpl = {
  effect: 'voidAnyCard',
  todo: false,
  meta: { tags: ['defense'] },
  refTop: true,
  args: (v) => {
    const top = v.stack[v.stack.length - 1];
    return top && top.src === 'card' && !top.voided && !top.unvoidable ? [{}] : [];
  },
  valid(s, act) {
    const t = s.stack.find((x) => x.id === (act as StackItem).refItem);
    return !!t && t.src === 'card' && !t.voided && !t.unvoidable;
  },
  resolve(ctx) {
    const t = ctx.s.stack.find((x) => x.id === ctx.item?.refItem);
    if (!t) return ctx.fizzle('cond');
    t.voided = true;
    t.data.voidedBy = ctx.act.by;
  },
};

// ─── c07.k3 獲得他人使用的作廢牌並使其失效 ───

const seizeVoidImpl: SkillImpl = {
  effect: 'seizeVoid',
  todo: false,
  meta: { tags: ['defense'] },
  refTop: true,
  args: (v, seat) => {
    const top = v.stack[v.stack.length - 1];
    return top && top.src === 'card' && top.effect === 'void' && top.by !== seat && !top.voided && !top.unvoidable ? [{}] : [];
  },
  valid(s, act) {
    const t = s.stack.find((x) => x.id === (act as StackItem).refItem);
    return !!t && t.src === 'card' && t.effect === 'void' && t.by !== act.by && !t.voided && !t.unvoidable;
  },
  resolve(ctx) {
    const { s, act, ev } = ctx;
    const t = s.stack.find((x) => x.id === ctx.item?.refItem);
    if (!t || t.src !== 'card' || t.effect !== 'void' || t.by === act.by) return ctx.fizzle('cond');
    const card = t.card;
    if (!card) return ctx.fizzle('cond');
    // 取得該作廢牌：標記失效、從堆疊取下（不再進棄牌堆），加入手牌
    t.voided = true;
    t.data.voidedBy = act.by;
    t.card = null;
    s.players[act.by]!.hand.push(card);
    // 作廢牌在堆疊上是公開的，所有人知道它被誰取得
    s.known[card] = allSeats(s);
    ev.push({ t: 'take', seat: act.by, from: t.by, card });
  },
};

// ─── c13.k1 偽報當急件（範例技能，核心預建） ───

/** c13.k1（經典 ○）：你的偽報手牌可當急件使用。修飾器：aliases 讓 legal 多列出 { play, as: 'lock' } */
const forgeryAsLockImpl: SkillImpl = {
  effect: 'forgeryAsLock',
  todo: false,
  meta: { tags: ['xmit'] },
  mods: {
    aliases: (m, seat) => (seat === m.owner ? [{ accept: isForgeryCard, from: 'hand', as: 'lock', skill: m.skill.id, unvoidable: false }] : []),
  },
};

// ─── c16.k1 他人回合也可以使用急件 ───

const lockOutOfTurnImpl: SkillImpl = {
  effect: 'lockOutOfTurn',
  todo: false,
  meta: { tags: ['xmit'] },
  mods: {
    extraTiming: (m, seat, effect) => {
      if (seat !== m.owner || m.s.active === m.owner || effect !== 'lock') return null;
      return { slots: ['card', 'xmit', 'arrive', 'recv'], anyTurn: true };
    },
  },
};

// ─── c16.k2 使用急件時抽 3 給 1 ───

const lockDrawGiveImpl: SkillImpl = {
  effect: 'lockDrawGive',
  todo: false,
  meta: { tags: ['draw', 'help'] },
  when: (v, seat) => v.players.some((p) => p.alive && p.seat !== seat),
  args: (v, seat) => v.players.filter((p) => p.alive && p.seat !== seat).map((p) => ({ targets: [p.seat] })),
  valid(s, act) {
    const t = act.targets[0];
    return t !== undefined && s.players[t]!.alive;
  },
  resolve(ctx) {
    const { s, act, ev } = ctx;
    const t = act.targets[0]!;
    if (ctx.phase === 0) {
      drawCards(s, act.by, 3, ev);
      const hand = s.players[act.by]!.hand;
      if (!hand.length) return;
      ctx.ask(act.by, { q: 'cards', zone: 'hand', owner: act.by, options: [...hand], pickMin: 1, pickMax: 1, done: false, label: 'lockDrawGiveCard' }, 1);
      return;
    }
    const card = String(ctx.answer?.[0] ?? '');
    if (card && s.players[act.by]!.hand.includes(card)) moveCard(s, act.by, t, card, [act.by, t]);
  },
};

// ─── c16.k4 專遞當急件（限定、不能被作廢、可在他人回合） ───

const courierAsLockImpl: SkillImpl = {
  effect: 'courierAsLock',
  todo: false,
  meta: { tags: ['xmit', 'harm'], targetsHarm: true },
  // 沒有主動指令：只能透過替代用法使用；限定次數由 cardUsed 掛鉤記下（打出即算用過）
  args: () => [],
  on: ['cardUsed'],
  when: (v, seat, t) =>
    t.id === 'cardUsed' &&
    t.seat === seat &&
    !v.players[seat]!.gameUses.includes('c16.k4') &&
    !!t.card &&
    t.action === 'lock' &&
    cardDef(t.card).action !== 'lock' &&
    cardDef(t.card).intel.mode === 'courier',
  resolve(ctx) {
    const p = ctx.s.players[ctx.act.by]!;
    if (!p.gameUses.includes('c16.k4')) p.gameUses.push('c16.k4');
  },
  mods: {
    aliases: (m, seat) =>
      seat !== m.owner || m.s.players[m.owner]!.gameUses.includes(m.skill.id)
        ? []
        : [
            {
              accept: (c) => cardDef(c).intel.mode === 'courier' && cardDef(c).action !== 'lock',
              from: 'hand',
              as: 'lock',
              skill: m.skill.id,
              unvoidable: true,
              anyTurn: true,
            },
          ],
  },
};

// ─── c20.k2 暗傳當急件 ───

const sealedAsLockImpl: SkillImpl = {
  effect: 'sealedAsLock',
  todo: false,
  meta: { tags: ['xmit'] },
  mods: {
    aliases: (m, seat) =>
      seat !== m.owner
        ? []
        : [
            {
              accept: (c) => cardDef(c).intel.mode === 'sealed' && cardDef(c).action !== 'lock',
              from: 'hand',
              as: 'lock',
              skill: m.skill.id,
            },
          ],
  },
};

// ─── c20.k3 本回合任一手牌當急件、不能被作廢 ───

const ANY_CARD_AS_LOCK_FLAG = 'anyCardAsLock';

const anyCardAsLockImpl: SkillImpl = {
  effect: 'anyCardAsLock',
  todo: false,
  meta: { tags: ['xmit', 'harm'], targetsHarm: true },
  args: () => [{}],
  resolve(ctx) {
    const p = ctx.s.players[ctx.act.by]!;
    if (!p.turnFlags.includes(ANY_CARD_AS_LOCK_FLAG)) p.turnFlags.push(ANY_CARD_AS_LOCK_FLAG);
  },
  mods: {
    aliases: (m, seat) =>
      seat !== m.owner || !hasFlag(m.s, m.owner, ANY_CARD_AS_LOCK_FLAG)
        ? []
        : [
            {
              accept: (c) => cardDef(c).action !== 'lock',
              from: 'hand',
              as: 'lock',
              skill: m.skill.id,
              unvoidable: true,
            },
          ],
  },
};

// ─── c21.k3 情報區的一張情報當任意功能牌、不能被回應 ───

const INTEL_AS_ANY_CARD_FLAG = 'intelAsAnyCard';

const intelAsAnyCardImpl: SkillImpl = {
  effect: 'intelAsAnyCard',
  todo: false,
  meta: { tags: ['info', 'harm'] },
  args: () => [{}],
  on: ['cardUsed'],
  // 發動後的第一張牌就是替代用法的牌：打出時消耗這個準備狀態
  when: (v, seat, t) => t.id === 'cardUsed' && t.seat === seat && hasFlag(v, seat, INTEL_AS_ANY_CARD_FLAG),
  resolve(ctx) {
    const p = ctx.s.players[ctx.act.by]!;
    // 同一個 effect 兼作主動技（ctx.trig 為 null）與 cardUsed 掛鉤（清掉準備狀態）
    if (ctx.trig?.id === 'cardUsed') p.turnFlags = p.turnFlags.filter((f) => f !== INTEL_AS_ANY_CARD_FLAG);
    else if (!p.turnFlags.includes(INTEL_AS_ANY_CARD_FLAG)) p.turnFlags.push(INTEL_AS_ANY_CARD_FLAG);
  },
  mods: {
    aliases: (m, seat) =>
      seat !== m.owner || !hasFlag(m.s, m.owner, INTEL_AS_ANY_CARD_FLAG)
        ? []
        : RULESET_ACTIONS[m.s.ruleset].map(
            (as): Alias => ({
              // 排除與牌面相同的效果，讓「打出的是替代用法」在事件上可辨識
              accept: (c) => isRealIntel(c) && cardDef(c).action !== as,
              from: 'area',
              as,
              skill: m.skill.id,
            }),
          ),
    unrespondable: (m, act) =>
      act.src === 'card' && act.by === m.owner && act.from === 'area' && hasFlag(m.s, m.owner, INTEL_AS_ANY_CARD_FLAG),
  },
};

// 批次 E 的完整實作表。
export const SKILLS_E: SkillImplMap = {
  intelAsCard: intelAsCardImpl, // c01.b1
  probeShield: probeShieldImpl, // c01.b2
  rummageReach: rummageReachImpl, // c07.b1
  outOfTurnLockRummage: outOfTurnLockRummageImpl, // c16.b1
  interrogateProbe: interrogateProbeImpl, // c17.b2
  borrowSkill: borrowSkillImpl, // c19.b1
  forcedSendCommission: forcedSendCommissionImpl, // c22.b2
  probeBluff: probeBluffImpl, // c01.k2
  unrespondableCards: unrespondableCardsImpl, // c05.k3
  forceLockOther: forceLockOtherImpl, // c06.k3
  voidAnyCard: voidAnyCardImpl, // c07.k1
  seizeVoid: seizeVoidImpl, // c07.k3
  forgeryAsLock: forgeryAsLockImpl, // c13.k1
  lockOutOfTurn: lockOutOfTurnImpl, // c16.k1
  lockDrawGive: lockDrawGiveImpl, // c16.k2
  courierAsLock: courierAsLockImpl, // c16.k4
  sealedAsLock: sealedAsLockImpl, // c20.k2
  anyCardAsLock: anyCardAsLockImpl, // c20.k3
  intelAsAnyCard: intelAsAnyCardImpl, // c21.k3
};
