import { cardDef } from '@fogport/content';
import { seatViewer } from '@platform/game-sdk';
import { describe, expect, it } from 'vitest';
import { fogport } from './module';
import { act, assertNoLeak, effect, eventsOf, exec, filler, hasLegal, isForgery, legalFor, offerAll, passAll, picker, start, withCardImpls, withSkillImpls } from './fixtures/kit';
import { cardOverrideFor, extraTargetsFor, idActionChoiceFor, isXmitImmune } from './mods';
import { discardCards, showCards } from './prim/hand';
import type { Alias } from './registry';
import type { FCmd, FEvent, FState } from './types';
import { view } from './view';

// 核心接口的 mock 測試：事件掛鉤（on／relation）、牌的效果改寫、收下當情報、傳遞免疫、延伸時機、
// 額外目標與身分動作選擇、棄牌與展示（第 3 組）。

/** 傳出指定那張牌的合法指令（依牌的傳遞方式與方向） */
function transmitOf(s: FState, seat: number, card: string): FCmd {
  const cmd = legalFor(s, seat).find((c): c is Extract<FCmd, { t: 'transmit' }> => c.t === 'transmit' && c.card === card);
  if (!cmd) throw new Error(`no transmit for ${card}`);
  return cmd;
}

describe('SkillImpl.on／relation（B6）', () => {
  it('修飾技可以用 on 掛上內容層沒列的事件；relation 覆寫內容層的主體關係', () => {
    let hits = 0;
    let bySeat: number[] = [];
    const restore = withSkillImpls({
      outOfTurnLockRummage: {
        effect: 'outOfTurnLockRummage',
        todo: false,
        on: ['cardUsed'],
        // 內容層是「自己使用急件或翻找時」；這裡改成「別人使用任何牌時」
        relation: (_v, owner, _def, t) => t.by !== null && t.by !== owner,
        resolve: (ctx) => {
          hits++;
          bySeat.push(ctx.act.by);
        },
      },
    });
    try {
      const pick = picker('brisk');
      const lock = pick(effect('lock'));
      // 座位 0 是 c16（c16.b1 是 fixed＝翻開），座位 1 先手打出急件
      let s = start({ ruleset: 'brisk', n: 4, chars: ['c16'], first: 1, hands: [[], [lock], [pick(filler)]] });
      s = act(s, 1, { t: 'play', card: lock, targets: [3] });
      expect(hits).toBe(1);
      expect(bySeat).toEqual([0]);
      expect(eventsOf(s)).toContainEqual(expect.objectContaining({ t: 'trigger', seat: 0, skill: 'c16.b1', trig: 'cardUsed' }));
      assertNoLeak(s);
    } finally {
      restore();
    }
  });

  it('沒有 relation 的掛鉤沿用內容層的關係（自己使用才算）', () => {
    let hits = 0;
    const restore = withSkillImpls({ outOfTurnLockRummage: { effect: 'outOfTurnLockRummage', todo: false, on: ['cardUsed'], resolve: () => void hits++ } });
    try {
      const pick = picker('brisk');
      const lock = pick(effect('lock'));
      const s = start({ ruleset: 'brisk', n: 4, chars: ['c16'], first: 1, hands: [[], [lock], [pick(filler)]] });
      act(s, 1, { t: 'play', card: lock, targets: [3] });
      expect(hits).toBe(0);
    } finally {
      restore();
    }
  });
});

describe('修飾技的內容層 triggers（B6）', () => {
  it('抽牌階段的事件在抽牌之前結算（c10.b1 這類修飾技不用寫 impl.on）', () => {
    let seen = -1;
    const restore = withSkillImpls({
      drawFourOrEndDraw: { effect: 'drawFourOrEndDraw', todo: false, resolve: (ctx) => void (seen = ctx.s.players[ctx.act.by]!.hand.length) },
    });
    try {
      const s = start({ ruleset: 'brisk', n: 4, chars: ['c10'] });
      // kit 預設不發手牌：hook 在抽牌之前執行（看到 0 張），之後才抽 2 張
      expect(seen).toBe(0);
      expect(s.players[0]!.hand).toHaveLength(2);
    } finally {
      restore();
    }
  });
});

describe('CardImpl.onReceivedAsIntel', () => {
  it('傳遞收下成立後結算牌的情報效果（act.ref＝那張牌，牌留在情報區）', () => {
    let calls: Array<{ ref: string | null; by: number }> = [];
    const restore = withCardImpls({ notice: { onReceivedAsIntel: (ctx) => void calls.push({ ref: ctx.act.ref, by: ctx.act.by }) } });
    try {
      const pick = picker('brisk');
      const n = pick(effect('notice'));
      let s = start({ ruleset: 'brisk', n: 4, hands: [[n]], deckTop: [pick(filler), pick(filler)] });
      s = passAll(act(s, 0, { t: 'end' }));
      s = act(s, 0, transmitOf(s, 0, n));
      s = passAll(s);
      // 候選者不一定是座位 1（專遞的目標或方向依牌面）：由決策決定
      const d = s.decision as Extract<FState['decision'], { k: 'receive' }>;
      s = act(s, d.seat, { t: 'accept' });
      s = passAll(s);
      expect(calls).toEqual([{ ref: n, by: d.seat }]);
      expect(s.players[d.seat]!.area.map((e) => e.card)).toEqual([n]);
      expect(s.discard).not.toContain(n);
    } finally {
      restore();
    }
  });

  it('沒有收下當情報效果的牌照常收下', () => {
    const pick = picker('brisk');
    const x = pick(effect('resupply'));
    let s = start({ ruleset: 'brisk', n: 4, hands: [[x]], deckTop: [pick(filler), pick(filler)] });
    s = passAll(act(s, 0, { t: 'end' }));
    s = act(s, 0, transmitOf(s, 0, x));
    s = passAll(s);
    const d = s.decision as Extract<FState['decision'], { k: 'receive' }>;
    s = passAll(act(s, d.seat, { t: 'accept' }));
    expect(s.players[d.seat]!.area.map((e) => e.card)).toEqual([x]);
  });
});

describe('ModHooks.cardOverride', () => {
  it('使用當下決定改寫，結算改用改寫後的實作', () => {
    const pick = picker('brisk');
    const lock = pick(effect('lock'));
    const drawn = [pick(filler), pick(filler)];
    let overridden: string[] = [];
    const restore = withSkillImpls({
      rummageReach: {
        effect: 'rummageReach',
        todo: false,
        mods: { cardOverride: (_m, a) => (a.card === lock ? 'skill:drawOnGain' : null) },
      },
      drawOnGain: {
        effect: 'drawOnGain',
        todo: false,
        resolve: (ctx) => {
          overridden.push(String(ctx.act.card));
          ctx.s.players[ctx.act.by]!.hand.push(...ctx.s.deck.splice(-2).reverse());
        },
      },
    });
    try {
      const s = start({ ruleset: 'brisk', n: 4, chars: ['c07'], hands: [[lock], [pick(filler)]], deckTop: drawn });
      expect(cardOverrideFor(s, { by: 0, src: 'card', effect: 'lock', card: lock, as: null, from: 'hand', skill: null, targets: [1], ref: null, cards: [], data: {} })).toBe('skill:drawOnGain');
      const { state } = exec(s, (t) => void t);
      void state;
      const before = s.players[0]!.hand.length;
      const after = passAll(act(s, 0, { t: 'play', card: lock, targets: [1] }));
      // 急件沒有生效、改抽 2 張（打出 -1、抽 2）
      expect(after.turnLocks).toEqual([]);
      expect(after.players[0]!.hand).toHaveLength(before - 1 + 2);
      expect(overridden).toEqual([lock]);
    } finally {
      restore();
    }
  });
});

describe('ModHooks.xmitImmune', () => {
  it('傳遞免疫：綁定傳遞的牌不再列入，immune 清單也算', () => {
    const pick = picker('brisk');
    const x = pick(effect('resupply'));
    const lock = pick(effect('lock'));
    // 座位 0 是 c16（fixed＝翻開）→ 傳出者的急件無效
    const fills = [pick(filler), pick(filler)];
    const setup = () => start({ ruleset: 'brisk', n: 4, chars: ['c16'], hands: [[x, lock], [fills[0]!]], deckTop: [fills[1]!] });
    let s = setup();
    s = passAll(act(s, 0, { t: 'end' }));
    s = act(s, 0, transmitOf(s, 0, x));
    expect(s.decision).toMatchObject({ k: 'window', point: 'xmit' });
    // 沒有修飾器：傳出者在回應點可以再使用急件
    expect(hasLegal(s, 0, { t: 'play', card: lock, targets: [2] })).toBe(true);
    const restore = withSkillImpls({ outOfTurnLockRummage: { effect: 'outOfTurnLockRummage', todo: false, mods: { xmitImmune: (_m, xi, effect) => effect === 'lock' && xi.sender === 0 } } });
    try {
      let t = setup();
      t = passAll(act(t, 0, { t: 'end' }));
      t = act(t, 0, transmitOf(t, 0, x));
      expect(hasLegal(t, 0, { t: 'play', card: lock, targets: [2] })).toBe(false);
      expect(isXmitImmune(t, t.xmit!, 'lock')).toBe(true);
      expect(isXmitImmune(t, t.xmit!, 'void')).toBe(false);
      const marked = structuredClone(t);
      marked.xmit!.immune.push('void');
      expect(isXmitImmune(marked, marked.xmit!, 'void')).toBe(true);
    } finally {
      restore();
    }
  });

  it('宣告後才變成免疫：綁定傳遞的效果結算失敗', () => {
    const pick = picker('brisk');
    const x = pick(effect('resupply'));
    const lock = pick(effect('lock'));
    let s = start({ ruleset: 'brisk', n: 4, chars: ['c16'], hands: [[x, lock], [pick(filler)]], deckTop: [pick(filler)] });
    s = passAll(act(s, 0, { t: 'end' }));
    s = act(s, 0, transmitOf(s, 0, x));
    // 沒有免疫：傳出者的急件在回應窗口提交（窗口關閉後才放上堆疊）
    s = act(s, 0, { t: 'play', card: lock, targets: [2] });
    expect((s.decision as { subs: Record<string, unknown> }).subs[0]).toMatchObject({ t: 'play', card: lock });
    const restore = withSkillImpls({ outOfTurnLockRummage: { effect: 'outOfTurnLockRummage', todo: false, mods: { xmitImmune: (_m, xi, effect) => effect === 'lock' && xi.sender === 0 } } });
    try {
      const ev: FEvent[] = [];
      const after = passAll(s, ev);
      // 結算失敗：急件的效果沒有套用，牌進棄牌堆，傳遞照常
      expect(after.turnLocks).toEqual([]);
      expect(after.xmit).not.toBeNull();
      expect(after.discard).toContain(lock);
      expect(ev).toContainEqual(expect.objectContaining({ t: 'fizzle', reason: 'immune' }));
    } finally {
      restore();
    }
  });
});

describe('ModHooks.extraTiming（{ slots, anyTurn }）', () => {
  it('anyTurn 放寬回合限制，slots 指定放寬的時機', () => {
    const pick = picker('brisk');
    const a = pick(effect('lock'));
    const b = pick(effect('lock'));
    // 基線用沒有 c16 的座位，避免批次 E 已實作的 c16.b1 延伸時機干擾
    const plain = act(start({ ruleset: 'brisk', n: 4, chars: [null, null], hands: [[a], [b], [pick(filler)]] }), 0, { t: 'play', card: a, targets: [3] });
    // 沒有修飾：座位 1 在座位 0 的回合不能用急件
    expect(hasLegal(plain, 1, { t: 'play', card: b, targets: [3] })).toBe(false);
    const restore = withSkillImpls({ outOfTurnLockRummage: { effect: 'outOfTurnLockRummage', todo: false, mods: { extraTiming: (_m, _seat, e) => (e === 'lock' ? { slots: ['card'], anyTurn: true } : null) } } });
    try {
      const s = start({ ruleset: 'brisk', n: 4, chars: [null, 'c16'], hands: [[a], [b], [pick(filler)]] });
      const open = act(s, 0, { t: 'play', card: a, targets: [3] });
      expect(hasLegal(open, 1, { t: 'play', card: b, targets: [3] })).toBe(true);
    } finally {
      restore();
    }
  });
});

describe('anyTime 的時機（N6）', () => {
  it('anyTime 主動技在別人打牌的回應點不受事件主體（actor）篩選；自己的回合仍受 turn 限制', () => {
    const restore = withSkillImpls({
      assassinForgery: {
        effect: 'assassinForgery',
        todo: false,
        args: (v, seat) => v.players.filter((p) => p.alive && p.seat !== seat).map((p) => ({ targets: [p.seat] })),
        resolve: () => {},
      },
    });
    try {
      const pick = picker('brisk');
      const lock = pick(effect('lock'));
      let base = start({ ruleset: 'brisk', n: 4, chars: [null, 'c20'], hands: [[lock], [pick(filler)]] });
      // c20.b1 的開局雇主選擇
      if (base.decision?.k === 'setup') base = act(base, base.decision.seat, { t: 'choose', pick: [0] });
      const s = act(base, 0, { t: 'play', card: lock, targets: [3] });
      expect(s.decision).toMatchObject({ k: 'window', point: 'card' });
      expect(hasLegal(s, 1, { t: 'skill', skill: 'c20.b2', targets: [0] })).toBe(true);
      const mine = structuredClone(s);
      mine.active = 1;
      expect(hasLegal(mine, 1, { t: 'skill', skill: 'c20.b2', targets: [0] })).toBe(false);
    } finally {
      restore();
    }
  });
});

describe('Alias.unvoidable', () => {
  const aliasImpl = (unvoidable: boolean) => ({
    effect: 'forgeryAsLock' as const,
    todo: false,
    mods: {
      aliases: (): Alias[] => [
        { accept: (c: string) => cardDef(c).intel.classes.includes('forgery'), from: 'hand' as const, as: 'lock' as const, skill: 'c13.k1', unvoidable },
      ],
    },
  });

  function setup() {
    const pick = picker('classic');
    const f = pick(isForgery);
    const v = pick(effect('void'));
    const s = start({
      ruleset: 'classic',
      n: 4,
      chars: ['c13', null, null, null],
      hands: [[f], [v, pick(filler)], [pick(filler)], [pick(filler)]],
      deckTop: [pick(filler)],
    });
    return { s, f, v };
  }

  it('替代用法產生的使用套用 Alias.unvoidable：牌不能被作廢', () => {
    const restore = withSkillImpls({ forgeryAsLock: aliasImpl(true) });
    try {
      const { s: s0, f, v } = setup();
      const s = act(s0, 0, { t: 'play', card: f, as: 'lock', targets: [1] });
      expect(s.stack[s.stack.length - 1]!.unvoidable).toBe(true);
      expect(hasLegal(s, 1, { t: 'play', card: v })).toBe(false);
      assertNoLeak(s);
    } finally {
      restore();
    }
  });

  it('Alias 沒有 unvoidable 時照常可以被作廢', () => {
    const restore = withSkillImpls({ forgeryAsLock: aliasImpl(false) });
    try {
      const { s: s0, f, v } = setup();
      const s = act(s0, 0, { t: 'play', card: f, as: 'lock', targets: [1] });
      expect(s.stack[s.stack.length - 1]!.unvoidable).toBe(false);
      expect(hasLegal(s, 1, { t: 'play', card: v })).toBe(true);
    } finally {
      restore();
    }
  });
});

describe('ModHooks.extraTargets／idActionChoice', () => {
  it('extraTargets 各修飾器相加；idActionChoice 任一為 true', () => {
    const s = start({ ruleset: 'brisk', n: 4, chars: ['c07', 'c16'] });
    // c07.b1 已由批次 E 實作：基線是 1，替換實作後以 mock 的 2 為準
    expect(extraTargetsFor(s, 'rummage', 0)).toBe(1);
    expect(idActionChoiceFor(s, 1, 'c001')).toBe(false);
    const restore = withSkillImpls({
      rummageReach: { effect: 'rummageReach', todo: false, mods: { extraTargets: () => 2 } },
      outOfTurnLockRummage: { effect: 'outOfTurnLockRummage', todo: false, mods: { idActionChoice: (_m, seat) => seat === 1 } },
    });
    try {
      expect(extraTargetsFor(s, 'rummage', 0)).toBe(2);
      expect(idActionChoiceFor(s, 1, 'c001')).toBe(true);
      expect(idActionChoiceFor(s, 2, 'c001')).toBe(false);
    } finally {
      restore();
    }
  });
});

describe('discardCards／showCards', () => {
  it('discardCards：每張送 discard 事件，整批送一次 discarded 觸發（c23.b1 會開詢問）', () => {
    const pick = picker('brisk');
    const c = pick(filler);
    const d = pick(filler);
    let fired = 0;
    const restore = withSkillImpls({ scavengeDiscard: { effect: 'scavengeDiscard', todo: false, resolve: () => void fired++ } });
    try {
      const s = start({ ruleset: 'brisk', n: 4, chars: [null, null, null, 'c23'], faceUp: [false, false, false, true], hands: [[c, d]] });
      const all = [...s.players[0]!.hand];
      // 清掉回合剩下的流程，只跑這次棄牌（結尾停在出牌階段）
      const base = structuredClone(s);
      base.flow = [{ s: 'main', after: false }];
      const { state, events } = exec(base, (t, ev) => discardCards(t, 0, [...all, 'nope'], 'effect', ev));
      expect(state.players[0]!.hand).toEqual([]);
      expect(events.filter((e) => e.t === 'discard').map((e) => (e as { card: string }).card)).toEqual(all);
      expect(state.decision).toMatchObject({ k: 'offer', trig: { id: 'discarded', seat: 0, cards: all }, seats: [3] });
      const ev: FEvent[] = [];
      const after = offerAll(state, [[3, { t: 'skill', skill: 'c23.b1' }]], ev);
      expect(after.decision).toMatchObject({ k: 'main', seat: 0 });
      expect(fired).toBe(1);
      assertNoLeak(state, events);
    } finally {
      restore();
    }
  });

  it('showCards：牌留在手上，所有人都看得到', () => {
    const pick = picker('brisk');
    const c = pick(filler);
    const { state, events } = exec(start({ ruleset: 'brisk', n: 4, hands: [[c, pick(filler)]] }), (t, ev) => showCards(t, 0, [c], ev));
    expect(events).toContainEqual({ t: 'show', seat: 0, cards: [c] });
    expect(view(state, seatViewer(1)).players[0]!.hand).toContain(c);
    expect(state.players[0]!.hand).toContain(c);
    expect(fogport.hiddenFacts(state)).toContainEqual({ id: `hand:0:${c}`, token: c, visibleTo: [0, 1, 2, 3] });
    assertNoLeak(state, events);
  });
});
