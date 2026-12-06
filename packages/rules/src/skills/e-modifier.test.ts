import { cardDef } from '@fogport/content';
import { seatViewer } from '@platform/game-sdk';
import { describe, expect, it } from 'vitest';
import {
  act,
  and,
  assertNoLeak,
  choose,
  effect,
  eventsOf,
  exec,
  filler,
  hasLegal,
  legalFor,
  offerAll,
  passAll,
  picker,
  respond,
  single,
  start,
  stepUntil,
} from '../fixtures/kit';
import { extraTargetsFor } from '../mods';
import { skillsOf } from '../skillstate';
import type { FCmd, FState } from '../types';
import { push } from '../util';
import { view } from '../view';

// 批次 E：修飾器類技能。每個技能至少一個「成立」與一個「不成立」；涵蓋兩套規則組、蓋著／翻開、
// 次數限制與可選／強制。替代用法另驗證會觸發「使用牌時」的觸發技（A11）。

/** 傳出指定那張牌的合法指令（依牌的傳遞方式與方向） */
function transmitOf(s: FState, seat: number, card: string): FCmd {
  const cmd = legalFor(s, seat).find((c): c is Extract<FCmd, { t: 'transmit' }> => c.t === 'transmit' && c.card === card);
  if (!cmd) throw new Error(`no transmit for ${card}`);
  return cmd;
}

const openUp = (s: FState, seat: number): FState => {
  const t = structuredClone(s);
  t.players[seat]!.faceUp = true;
  t.players[seat]!.charPublic = true;
  return t;
};

// ───────────── c01.b1／c01.b2（輕快） ─────────────

describe('c01.b1 情報區的真情報可當功能牌（輕快，固定）', () => {
  function setup() {
    const pick = picker('brisk');
    const real = pick(and(single('tide'), (c) => c.action !== 'lock'));
    const forgery = pick(single('forgery'));
    const hand = pick(filler);
    const s = start({
      ruleset: 'brisk',
      n: 4,
      chars: ['c01', null, null, null],
      hands: [[hand]],
      deckTop: [pick(filler), pick(filler)],
      areas: [[{ card: real }], [], [], [{ card: forgery }]],
    });
    return { s, real, forgery, hand };
  }

  it('情報區的真情報可以當急件打出，使用的是那張實體牌', () => {
    const { s: s0, real } = setup();
    expect(hasLegal(s0, 0, { t: 'play', card: real, as: 'lock', targets: [1], from: 'area' })).toBe(true);
    const s = passAll(act(s0, 0, { t: 'play', card: real, as: 'lock', targets: [1], from: 'area' }));
    expect(s.turnLocks).toEqual([1]);
    expect(s.discard).toContain(real);
    expect(s.players[0]!.area.map((e) => e.card)).not.toContain(real);
    assertNoLeak(s);
  });

  it('偽報、手牌與蓋著的人物都不能用替代用法', () => {
    const { s, real, forgery, hand } = setup();
    expect(hasLegal(s, 0, { t: 'play', card: forgery, as: 'lock', targets: [1], from: 'area' })).toBe(false);
    expect(hasLegal(s, 0, { t: 'play', card: hand, as: 'lock', targets: [1] })).toBe(false);
    const covered = structuredClone(s);
    covered.players[0]!.faceUp = false;
    expect(hasLegal(covered, 0, { t: 'play', card: real, as: 'lock', targets: [1], from: 'area' })).toBe(false);
  });

  it('經典規則組沒有這個技能', () => {
    const pick = picker('classic');
    const real = pick(single('tide'));
    const s = start({ ruleset: 'classic', n: 4, chars: ['c01', null, null, null], areas: [[{ card: real }], [], [], []] });
    expect(hasLegal(s, 0, { t: 'play', card: real, as: 'lock', targets: [1], from: 'area' })).toBe(false);
  });
});

describe('c01.b2 他人的探口風不能指定你（輕快，固定）', () => {
  function setup() {
    const pick = picker('brisk');
    const probe = pick(effect('probe'));
    const lock = pick(effect('lock'));
    const s = start({
      ruleset: 'brisk',
      n: 4,
      chars: ['c01', null, null, null],
      first: 1,
      hands: [[], [probe, lock], [pick(filler)]],
      deckTop: [pick(filler)],
    });
    return { s, probe, lock };
  }

  it('他人的探口風不能指定擁有者，其他牌與其他目標不受影響', () => {
    const { s, probe, lock } = setup();
    expect(hasLegal(s, 1, { t: 'play', card: probe, targets: [0] })).toBe(false);
    expect(hasLegal(s, 1, { t: 'play', card: probe, targets: [2] })).toBe(true);
    expect(hasLegal(s, 1, { t: 'play', card: lock, targets: [0] })).toBe(true);
    const covered = structuredClone(s);
    covered.players[0]!.faceUp = false;
    expect(hasLegal(covered, 1, { t: 'play', card: probe, targets: [0] })).toBe(true);
  });

  it('出局時不公開身分；其他人物照常公開', () => {
    const pick = picker('brisk');
    const [f1, f2, f3] = [pick(single('forgery')), pick(single('forgery')), pick(single('forgery'))];
    const mk = (char: string) =>
      start({ ruleset: 'brisk', n: 4, chars: [char, null, null, null], areas: [[{ card: f1 }, { card: f2 }, { card: f3 }], [], [], []] });
    const hidden = exec(mk('c01'), (t) => push(t, { s: 'check', by: null, cause: null })).state;
    expect(hidden.players[0]!.alive).toBe(false);
    expect(view(hidden, seatViewer(2)).elims[0]!.faction).toBeNull();
    const shown = exec(mk('c02'), (t) => push(t, { s: 'check', by: null, cause: null })).state;
    expect(shown.players[0]!.alive).toBe(false);
    expect(view(shown, seatViewer(2)).elims[0]!.faction).not.toBeNull();
  });

  it('經典規則組沒有這個技能', () => {
    const pick = picker('classic');
    const probe = pick(effect('probe'));
    const s = start({ ruleset: 'classic', n: 4, chars: ['c01', null, null, null], first: 1, hands: [[], [probe], [pick(filler)]] });
    expect(hasLegal(s, 1, { t: 'play', card: probe, targets: [0] })).toBe(true);
  });
});

// ───────────── c07.b1（輕快） ─────────────

describe('c07.b1 抄檢多 1 個目標、可收入被作廢或挑撥的牌（輕快，固定）', () => {
  it('extraTargets 對擁有者的抄檢查詢值 +1，legal 因此只列 2 個目標', () => {
    const pick = picker('brisk');
    const card = pick(effect('rummage'));
    const s = start({
      ruleset: 'brisk',
      n: 4,
      chars: ['c07', null, null, null],
      hands: [[card], [], [], []],
      deckTop: [pick(filler)],
    });
    expect(extraTargetsFor(s, 'rummage', 0)).toBe(1);
    expect(extraTargetsFor(s, 'rummage', 1)).toBe(0);
    expect(extraTargetsFor(s, 'lock', 0)).toBe(0);
    expect(hasLegal(s, 0, { t: 'play', card, targets: [1, 2] })).toBe(true);
    expect(hasLegal(s, 0, { t: 'play', card, targets: [1] })).toBe(false);
  });

  it('被你作廢的牌可以收入手牌；可選窗口可以放棄', () => {
    const pick = picker('brisk');
    const v = pick(effect('void'));
    const l = pick(effect('lock'));
    const mk = () =>
      start({
        ruleset: 'brisk',
        n: 4,
        chars: ['c07', null, null, null],
        first: 1,
        hands: [[v], [l], [pick(filler)]],
        deckTop: [pick(filler)],
      });
    let s = mk();
    s = act(s, 1, { t: 'play', card: l, targets: [2] });
    s = passAll(act(s, 0, { t: 'play', card: v }));
    expect(s.decision).toMatchObject({ k: 'offer' });
    s = offerAll(s, [[0, { t: 'skill', skill: 'c07.b1' }]]);
    expect(s.players[0]!.hand).toContain(l);
    expect(s.discard).not.toContain(l);
    expect(eventsOf(s)).toContainEqual(expect.objectContaining({ t: 'take', seat: 0, card: l }));
    assertNoLeak(s);

    // 放棄：牌留在棄牌堆
    let t = mk();
    t = act(t, 1, { t: 'play', card: l, targets: [2] });
    t = passAll(act(t, 0, { t: 'play', card: v }));
    t = offerAll(t, []);
    expect(t.players[0]!.hand).not.toContain(l);
    expect(t.discard).toContain(l);
  });

  it('不是自己作廢的牌不會詢問', () => {
    const pick = picker('brisk');
    const l = pick(effect('lock'));
    const v = pick(effect('void'));
    let s = start({
      ruleset: 'brisk',
      n: 4,
      chars: ['c07', null, null, null],
      first: 1,
      hands: [[], [l], [v]],
      deckTop: [pick(filler)],
    });
    s = act(s, 1, { t: 'play', card: l, targets: [3] });
    s = act(s, 2, { t: 'play', card: v });
    s = passAll(s);
    expect(s.decision?.k).not.toBe('offer');
    expect(s.discard).toContain(l);
  });

  it('被你挑撥的牌結算後可以收入手牌；可選窗口可以放棄', () => {
    const pick = picker('brisk');
    const l = pick(effect('lock'));
    const dv = pick(effect('divert'));
    const mk = () =>
      start({
        ruleset: 'brisk',
        n: 4,
        chars: ['c07', null, null, null],
        first: 1,
        hands: [[dv], [l], [pick(filler)], []],
        deckTop: [pick(filler)],
      });
    // 座位 1 打急件指定 3，座位 0 用挑撥改成自己；急件結算後（已進棄牌堆）詢問是否收回
    let s = mk();
    s = act(s, 1, { t: 'play', card: l, targets: [2] });
    s = respond(s, [[0, { t: 'play', card: dv, targets: [3] }]]);
    s = passAll(s);
    expect(s.turnLocks).toEqual([3]);
    expect(s.decision).toMatchObject({ k: 'offer' });
    s = offerAll(s, [[0, { t: 'skill', skill: 'c07.b1' }]]);
    expect(s.players[0]!.hand).toContain(l);
    expect(s.discard).not.toContain(l);
    expect(eventsOf(s)).toContainEqual(expect.objectContaining({ t: 'take', seat: 0, card: l }));
    assertNoLeak(s);

    // 放棄：牌留在棄牌堆
    let t = mk();
    t = act(t, 1, { t: 'play', card: l, targets: [2] });
    t = respond(t, [[0, { t: 'play', card: dv, targets: [3] }]]);
    t = passAll(t);
    t = offerAll(t, []);
    expect(t.players[0]!.hand).not.toContain(l);
    expect(t.discard).toContain(l);
  });

  it('別人挑撥的牌不會詢問', () => {
    const pick = picker('brisk');
    const l = pick(effect('lock'));
    const dv = pick(effect('divert'));
    let s = start({
      ruleset: 'brisk',
      n: 4,
      chars: ['c07', null, null, null],
      first: 1,
      hands: [[], [l], [dv], []],
      deckTop: [pick(filler)],
    });
    s = act(s, 1, { t: 'play', card: l, targets: [3] });
    s = respond(s, [[2, { t: 'play', card: dv, targets: [0] }]]);
    s = passAll(s);
    expect(s.turnLocks).toEqual([0]);
    expect(s.decision?.k).not.toBe('offer');
    expect(s.discard).toContain(l);
  });
});

// ───────────── c16.b1（輕快）／c16.k1（經典） ─────────────

describe('c16.b1 急件與抄檢可在他人回合使用（輕快，固定）', () => {
  function setup() {
    const pick = picker('brisk');
    const bait = pick(effect('lock'));
    const lock = pick(effect('lock'));
    const rummage = pick(effect('rummage'));
    const s = start({
      ruleset: 'brisk',
      n: 4,
      chars: ['c16', null, null, null],
      first: 1,
      hands: [[lock, rummage], [bait], [pick(filler)]],
      deckTop: [pick(filler)],
    });
    return { s, bait, lock, rummage, pick };
  }

  it('他人打牌的回應點可以打出急件與抄檢', () => {
    const { s, bait, lock, rummage, pick } = setup();
    const open = act(s, 1, { t: 'play', card: bait, targets: [2] });
    expect(hasLegal(open, 0, { t: 'play', card: lock, targets: [2] })).toBe(true);
    expect(hasLegal(open, 0, { t: 'play', card: rummage, targets: [1] })).toBe(true);
    // 同一張牌在其他人物身上沒有延伸時機
    const other = start({
      ruleset: 'brisk',
      n: 4,
      chars: [null, null, null, null],
      first: 1,
      hands: [[lock, rummage], [bait], [pick(filler)]],
      deckTop: [pick(filler)],
    });
    const window = act(other, 1, { t: 'play', card: bait, targets: [2] });
    expect(hasLegal(window, 0, { t: 'play', card: lock, targets: [2] })).toBe(false);
    expect(hasLegal(window, 0, { t: 'play', card: rummage, targets: [1] })).toBe(false);
  });

  it('蓋著的人物不生效', () => {
    const { s, bait, lock, rummage } = setup();
    const open = act(s, 1, { t: 'play', card: bait, targets: [2] });
    const covered = structuredClone(open);
    covered.players[0]!.faceUp = false;
    expect(hasLegal(covered, 0, { t: 'play', card: lock, targets: [2] })).toBe(false);
    expect(hasLegal(covered, 0, { t: 'play', card: rummage, targets: [1] })).toBe(false);
  });
});

describe('c16.k1 他人回合也可以使用急件（經典，翻開時）', () => {
  function setup() {
    const pick = picker('classic');
    const bait = pick(effect('lock'));
    const lock = pick(effect('lock'));
    const s = start({
      ruleset: 'classic',
      n: 4,
      chars: ['c16', null, null, null],
      first: 1,
      hands: [[lock], [bait], [pick(filler)]],
      deckTop: [pick(filler)],
    });
    return { s, bait, lock, pick };
  }

  it('他人打牌的回應點可以打出急件；沒有技能的人不行', () => {
    const { s, bait, lock, pick } = setup();
    const open = act(s, 1, { t: 'play', card: bait, targets: [2] });
    expect(hasLegal(open, 0, { t: 'play', card: lock, targets: [2] })).toBe(true);
    const other = start({
      ruleset: 'classic',
      n: 4,
      chars: [null, null, null, null],
      first: 1,
      hands: [[lock], [bait], [pick(filler)]],
      deckTop: [pick(filler)],
    });
    const window = act(other, 1, { t: 'play', card: bait, targets: [2] });
    expect(hasLegal(window, 0, { t: 'play', card: lock, targets: [2] })).toBe(false);
  });

  it('蓋著的人物不生效', () => {
    const { s, bait, lock } = setup();
    const open = act(s, 1, { t: 'play', card: bait, targets: [2] });
    const covered = structuredClone(open);
    covered.players[0]!.faceUp = false;
    expect(hasLegal(covered, 0, { t: 'play', card: lock, targets: [2] })).toBe(false);
  });
});

// ───────────── c17.b2（輕快） ─────────────

describe('c17.b2 探口風與布告改成三選一（輕快，固定）', () => {
  function setup(card: 'probe' | 'notice' = 'probe') {
    const pick = picker('brisk');
    const action = pick(effect(card));
    const [h1, h2] = [pick(filler), pick(filler)];
    const real = pick(single('tide'));
    const s = start({
      ruleset: 'brisk',
      n: 4,
      chars: ['c17', null, null, null],
      hands: [[action], [h1, h2], [], []],
      deckTop: [pick(), pick()],
      areas: [[], [{ card: real }], [], []],
    });
    return { s, action, h1, h2, real };
  }

  it('探口風：目標選擇棄 2 張手牌，探口風移出遊戲', () => {
    const { s: s0, action, h1, h2 } = setup();
    let s = passAll(act(s0, 0, { t: 'play', card: action, targets: [1] }));
    expect(s.decision).toMatchObject({ k: 'choose', seat: 1, q: { label: 'interrogateChoice' } });
    s = choose(s, 1, ['discard2']);
    s = choose(s, 1, [h1, h2]);
    expect(s.players[1]!.hand).not.toContain(h1);
    expect(s.players[1]!.hand).not.toContain(h2);
    expect(s.exile.map((e) => e.card)).toContain(action);
    assertNoLeak(s);
  });

  it('探口風：目標選擇焚毀自己的真情報或被檢視身分', () => {
    const { s: s0, action, real } = setup();
    let s = passAll(act(s0, 0, { t: 'play', card: action, targets: [1] }));
    s = choose(s, 1, ['burnReal']);
    s = choose(s, 1, [real]);
    expect(s.players[1]!.area).toEqual([]);
    expect(s.discard).toContain(real);

    let t = passAll(act(s0, 0, { t: 'play', card: action, targets: [1] }));
    t = choose(t, 1, ['peekIdentity']);
    expect(t.players[1]!.idKnownBy).toContain(0);
    expect(t.exile.map((e) => e.card)).toContain(action);
  });

  it('布告也套用改寫效果', () => {
    const { s: s0, action } = setup('notice');
    const s = passAll(act(s0, 0, { t: 'play', card: action, targets: [1] }));
    expect(s.decision).toMatchObject({ k: 'choose', seat: 1, q: { label: 'interrogateChoice' } });
  });

  it('人物蓋著時不套用改寫效果', () => {
    const { s: s0, action } = setup();
    const covered = structuredClone(s0);
    covered.players[0]!.faceUp = false;
    const s = passAll(act(covered, 0, { t: 'play', card: action, targets: [1] }));
    expect(s.decision?.k === 'choose' && (s.decision as { q: { label: string } }).q.label === 'interrogateChoice').toBe(false);
  });

  it('經典規則組沒有這個技能', () => {
    const pick = picker('classic');
    const probe = pick(effect('probe'));
    const s = start({ ruleset: 'classic', n: 4, chars: ['c17', null, null, null], hands: [[probe], [pick(filler), pick(filler)], [], []] });
    expect(hasLegal(s, 0, { t: 'play', card: probe, targets: [1] })).toBe(true);
    expect(skillsOf(s, 0).map((r) => r.def.id)).not.toContain('c17.b2');
  });
});

// ───────────── c19.b1（輕快） ─────────────

describe('c19.b1 技能暫借（輕快，固定）', () => {
  function setup(lender = 'c07') {
    const pick = picker('brisk');
    return start({
      ruleset: 'brisk',
      n: 4,
      chars: ['c19', lender, null, null],
      first: 0,
      hands: [[], [], [pick(filler)]],
      deckTop: [pick(filler), pick(filler)],
    });
  }

  it('回合開始借走他人的固定技能，回合結束歸還', () => {
    let s = setup();
    expect(s.decision).toMatchObject({ k: 'offer' });
    expect(hasLegal(s, 0, { t: 'skill', skill: 'c19.b1', targets: [1], opt: 'c07.b1' })).toBe(true);
    s = offerAll(s, [[0, { t: 'skill', skill: 'c19.b1', targets: [1], opt: 'c07.b1' }]]);
    expect(s.players[0]!.borrowed).toEqual({ skill: 'c07.b1', from: 1 });
    expect(s.players[1]!.lent).toBe('c07.b1');
    expect(skillsOf(s, 0).map((r) => r.def.id)).toContain('c07.b1');
    expect(skillsOf(s, 1).map((r) => r.def.id)).not.toContain('c07.b1');
    // 借來的修飾器立即生效
    expect(extraTargetsFor(s, 'rummage', 0)).toBe(1);

    const turn = s.turn;
    s = stepUntil(s, (t) => t.turn > turn, 500);
    expect(s.players[0]!.borrowed).toBeNull();
    expect(s.players[1]!.lent).toBeNull();
    expect(skillsOf(s, 1).map((r) => r.def.id)).toContain('c07.b1');
  });

  it('狀態技能不能借；借走後不能再借', () => {
    const s = setup('c03');
    expect(s.decision).toMatchObject({ k: 'offer' });
    expect(hasLegal(s, 0, { t: 'skill', skill: 'c19.b1', targets: [1], opt: 'c03.b1' })).toBe(false);
    expect(hasLegal(s, 0, { t: 'skill', skill: 'c19.b1', targets: [1], opt: 'c03.b2' })).toBe(false);
    const passed = offerAll(s, []);
    expect(passed.players[0]!.borrowed).toBeNull();
    const again = setup('c07');
    const borrowed = offerAll(again, [[0, { t: 'skill', skill: 'c19.b1', targets: [1], opt: 'c07.b1' }]]);
    expect(hasLegal(borrowed, 0, { t: 'skill', skill: 'c19.b1', targets: [1], opt: 'c07.b2' })).toBe(false);
  });

  it('經典規則組沒有這個技能', () => {
    const s = start({ ruleset: 'classic', n: 4, chars: ['c19', 'c20', null, null], first: 0 });
    expect(skillsOf(s, 0).map((r) => r.def.id)).not.toContain('c19.b1');
  });
});

// ───────────── c22.b2（輕快） ─────────────

describe('c22.b2 委託與抄檢改成強制他人傳出指定的手牌（輕快，固定）', () => {
  function setup() {
    const pick = picker('brisk');
    const comm = pick(effect('commission'));
    const c1 = pick(and(single('tide'), (c) => c.action !== 'commission' && !c.intel.anyMode));
    const c2 = pick(and(single('amber'), (c) => c.action !== 'commission' && !c.intel.anyMode));
    const s = start({
      ruleset: 'brisk',
      n: 4,
      chars: ['c22', null, null, null],
      first: 1,
      hands: [[comm], [c1, c2], [pick(filler)]],
      deckTop: [pick(filler)],
    });
    return { s, comm, c1, c2, pick };
  }

  it('他人回合的選牌前時機：檢視手牌並指定強制傳出的牌', () => {
    const { s: s0, comm, c1 } = setup();
    let s = act(s0, 1, { t: 'end' });
    expect(s.decision).toMatchObject({ k: 'window', point: 'preXmit' });
    expect(hasLegal(s, 0, { t: 'play', card: comm, opt: 'tide' })).toBe(true);
    s = passAll(act(s, 0, { t: 'play', card: comm, opt: 'tide' }));
    expect(s.decision).toMatchObject({ k: 'choose', seat: 0, q: { label: 'forcedSendPick' } });
    s = choose(s, 0, [c1]);
    expect(s.xmitConstraint).toMatchObject({ forced: c1 });
    // 委託正常使用時移出遊戲
    expect(s.exile.map((e) => e.card)).toContain(comm);
    // 回合玩家只能傳出被指定的那張牌
    s = passAll(s);
    expect(s.decision).toMatchObject({ k: 'transmit', seat: 1 });
    const transmits = legalFor(s, 1).filter((c): c is Extract<FCmd, { t: 'transmit' }> => c.t === 'transmit');
    expect(new Set(transmits.map((c) => c.card))).toEqual(new Set([c1]));
    assertNoLeak(s);
  });

  it('人物蓋著時照委託原本的效果（指定顏色，沒有強制牌）', () => {
    const { s: s0, comm, c1 } = setup();
    const covered = structuredClone(s0);
    covered.players[0]!.faceUp = false;
    let s = act(covered, 1, { t: 'end' });
    s = passAll(act(s, 0, { t: 'play', card: comm, opt: 'tide' }));
    expect(s.xmitConstraint).toMatchObject({ color: 'tide', forced: null });
    expect(s.players[1]!.hand).toContain(c1);
  });

  it('自己回合的抄檢照原效果，不改寫', () => {
    const pick = picker('brisk');
    const rummage = pick(effect('rummage'));
    const h = pick(filler);
    const s0 = start({
      ruleset: 'brisk',
      n: 4,
      chars: ['c22', null, null, null],
      first: 0,
      hands: [[rummage], [h]],
      deckTop: [pick(filler)],
    });
    const s = passAll(act(s0, 0, { t: 'play', card: rummage, targets: [1] }));
    expect(s.decision).toMatchObject({ k: 'choose', seat: 0, q: { label: 'rummageDiscard' } });
  });
});

// ───────────── c01.k2（經典） ─────────────

describe('c01.k2 被探口風時可任選身分動作（經典，翻開時）', () => {
  function setup() {
    const pick = picker('classic');
    const probe = pick(effect('probe'));
    return {
      s: start({ ruleset: 'classic', n: 4, chars: ['c01', null, null, null], first: 1, hands: [[], [probe], [pick(filler)]] }),
      probe,
      pick,
    };
  }

  it('探口風的目標可以任選牌上的動作', () => {
    const { s: s0, probe } = setup();
    const open = openUp(s0, 0);
    let s = passAll(act(open, 1, { t: 'play', card: probe, targets: [0] }));
    expect(s.decision).toMatchObject({ k: 'choose', seat: 0, q: { label: 'idActionChoice' } });
    const before = s.players[0]!.hand.length;
    s = choose(s, 0, ['draw2']);
    expect(s.players[0]!.hand.length).toBe(before + 2);
  });

  it('蓋著時不能任選；輕快規則組沒有這個技能', () => {
    const { s: s0, probe } = setup();
    const s = passAll(act(s0, 1, { t: 'play', card: probe, targets: [0] }));
    expect(s.decision?.k === 'choose' && (s.decision as { q: { label: string } }).q.label === 'idActionChoice').toBe(false);

    const pick = picker('brisk');
    const bp = pick(effect('probe'));
    const b = start({ ruleset: 'brisk', n: 4, chars: ['c01', null, null, null], first: 0, hands: [[bp], [pick(filler)], []] });
    const r = passAll(act(b, 0, { t: 'play', card: bp, targets: [1] }));
    expect(r.decision?.k === 'choose' && (r.decision as { q: { label: string } }).q.label === 'idActionChoice').toBe(false);
  });
});

// ───────────── c05.k3（經典） ─────────────

describe('c05.k3 本回合使用的牌不能被回應（經典，限定）', () => {
  function setup() {
    const pick = picker('classic');
    const lock = pick(effect('lock'));
    return {
      s: openUp(
        start({ ruleset: 'classic', n: 4, chars: ['c05', null, null, null], first: 0, hands: [[lock], [pick(filler)]], deckTop: [pick(filler)] }),
        0,
      ),
      lock,
      pick,
    };
  }

  it('發動後打出的牌直接結算，不開回應窗口', () => {
    const { s: s0, lock } = setup();
    expect(hasLegal(s0, 0, { t: 'skill', skill: 'c05.k3' })).toBe(true);
    const lit = act(s0, 0, { t: 'skill', skill: 'c05.k3' });
    expect(lit.players[0]!.turnFlags).toContain('unrespondableCards');
    const s = act(lit, 0, { t: 'play', card: lock, targets: [1] });
    expect(s.decision?.k).not.toBe('window');
    expect(s.turnLocks).toEqual([1]);
  });

  it('沒有發動時照常開回應窗口；限定技只能用一次', () => {
    const { s: s0, lock } = setup();
    const s = act(s0, 0, { t: 'play', card: lock, targets: [1] });
    expect(s.decision).toMatchObject({ k: 'window', point: 'card' });
    const lit = act(s0, 0, { t: 'skill', skill: 'c05.k3' });
    expect(hasLegal(lit, 0, { t: 'skill', skill: 'c05.k3' })).toBe(false);
  });

  it('人物蓋著時不能發動', () => {
    const pick = picker('classic');
    const s = start({ ruleset: 'classic', n: 4, chars: ['c05', null, null, null], first: 0, hands: [[pick(effect('lock'))]] });
    expect(hasLegal(s, 0, { t: 'skill', skill: 'c05.k3' })).toBe(false);
  });
});

// ───────────── c06.k3（經典） ─────────────

describe('c06.k3 指定他人視為被急件指定（經典，限定）', () => {
  function setup() {
    const pick = picker('classic');
    const x = pick(and(effect('lock'), (c) => c.intel.mode !== 'courier'));
    return {
      s: openUp(
        start({ ruleset: 'classic', n: 4, chars: ['c06', null, null, null], first: 1, hands: [[], [x], [pick(filler)]], deckTop: [pick(filler)] }),
        0,
      ),
      x,
      pick,
    };
  }

  it('他人回合的傳遞中可以指定目標為急件', () => {
    const { s: s0, x } = setup();
    let s = passAll(act(s0, 1, { t: 'end' }));
    expect(s.decision).toMatchObject({ k: 'transmit' });
    s = act(s, 1, transmitOf(s, 1, x));
    expect(s.decision).toMatchObject({ k: 'window', point: 'xmit' });
    expect(hasLegal(s, 0, { t: 'skill', skill: 'c06.k3', targets: [2] })).toBe(true);
    s = passAll(act(s, 0, { t: 'skill', skill: 'c06.k3', targets: [2] }));
    expect(s.xmit!.must).toContain(2);
    // 限定技：同一局不能再發動
    expect(s.players[0]!.gameUses).toContain('c06.k3');
    assertNoLeak(s);
  });

  it('自己回合不能使用；蓋著時也不生效', () => {
    const pick = picker('classic');
    const s = openUp(
      start({ ruleset: 'classic', n: 4, chars: ['c06', null, null, null], first: 0, hands: [[pick(effect('lock'))], [pick(filler)]] }),
      0,
    );
    expect(hasLegal(s, 0, { t: 'skill', skill: 'c06.k3', targets: [1] })).toBe(false);

    const { s: s0, x } = setup();
    const covered = structuredClone(s0);
    covered.players[0]!.faceUp = false;
    let t = passAll(act(covered, 1, { t: 'end' }));
    t = act(t, 1, transmitOf(t, 1, x));
    expect(t.decision).toMatchObject({ k: 'window', point: 'xmit' });
    expect(hasLegal(t, 0, { t: 'skill', skill: 'c06.k3', targets: [2] })).toBe(false);
  });
});

// ───────────── c07.k1／c07.k3（經典） ─────────────

describe('c07.k1 技能版作廢（經典，蓋著可用）', () => {
  function setup() {
    const pick = picker('classic');
    const l = pick(effect('lock'));
    return {
      s: start({ ruleset: 'classic', n: 4, chars: ['c07', null, null, null], first: 1, hands: [[], [l], [pick(filler)]], deckTop: [pick(filler)] }),
      l,
      pick,
    };
  }

  it('回應他人的牌使其失效；使用後翻開', () => {
    const { s: s0, l } = setup();
    let s = act(s0, 1, { t: 'play', card: l, targets: [2] });
    expect(hasLegal(s, 0, { t: 'skill', skill: 'c07.k1' })).toBe(true);
    s = passAll(act(s, 0, { t: 'skill', skill: 'c07.k1' }));
    expect(s.turnLocks).toEqual([]);
    expect(s.discard).toContain(l);
    expect(s.players[0]!.faceUp).toBe(true);
  });

  it('堆疊上沒有牌時不能用；翻開後技能失效', () => {
    const { s, l } = setup();
    expect(hasLegal(s, 0, { t: 'skill', skill: 'c07.k1' })).toBe(false);
    const open = openUp(s, 0);
    const window = act(open, 1, { t: 'play', card: l, targets: [2] });
    expect(hasLegal(window, 0, { t: 'skill', skill: 'c07.k1' })).toBe(false);
  });
});

describe('c07.k3 獲得他人使用的作廢牌並使其失效（經典，限定）', () => {
  function setup() {
    const pick = picker('classic');
    const l = pick(effect('lock'));
    const v = pick(effect('void'));
    return {
      s: openUp(
        start({ ruleset: 'classic', n: 4, chars: ['c07', null, null, null], first: 1, hands: [[], [l], [v], [pick(filler)]], deckTop: [pick(filler)] }),
        0,
      ),
      l,
      v,
      pick,
    };
  }

  it('取得該作廢牌，作廢失效、原本的牌照常結算', () => {
    const { s: s0, l, v } = setup();
    let s = act(s0, 1, { t: 'play', card: l, targets: [3] });
    s = respond(s, [[2, { t: 'play', card: v }]]);
    expect(s.decision).toMatchObject({ k: 'window', point: 'card' });
    expect(hasLegal(s, 0, { t: 'skill', skill: 'c07.k3' })).toBe(true);
    s = passAll(act(s, 0, { t: 'skill', skill: 'c07.k3' }));
    expect(s.players[0]!.hand).toContain(v);
    expect(s.players[0]!.gameUses).toContain('c07.k3');
    expect(s.discard).not.toContain(v);
    expect(s.turnLocks).toEqual([3]);
    assertNoLeak(s);
  });

  it('蓋著時不能用；自己的作廢牌也不能取得', () => {
    const { s: s0, l, v } = setup();
    const covered = structuredClone(s0);
    covered.players[0]!.faceUp = false;
    let s = act(covered, 1, { t: 'play', card: l, targets: [3] });
    s = respond(s, [[2, { t: 'play', card: v }]]);
    expect(hasLegal(s, 0, { t: 'skill', skill: 'c07.k3' })).toBe(false);

    const pick = picker('classic');
    const own = pick(effect('void'));
    const l2 = pick(effect('lock'));
    let t = act(
      openUp(
        start({ ruleset: 'classic', n: 4, chars: ['c07', null, null, null], first: 1, hands: [[own], [l2], [pick(filler)]], deckTop: [pick(filler)] }),
        0,
      ),
      1,
      { t: 'play', card: l2, targets: [3] },
    );
    t = act(t, 0, { t: 'play', card: own });
    t = respond(t, []);
    expect(t.decision).toMatchObject({ k: 'window', point: 'card' });
    expect(hasLegal(t, 0, { t: 'skill', skill: 'c07.k3' })).toBe(false);
    t = passAll(t);
    expect(t.players[0]!.hand).not.toContain(own);
  });
});

// ───────────── c16.k2（經典，觸發） ─────────────

describe('c16.k2 使用急件時抽 3 給 1（經典，翻開時）', () => {
  function setup() {
    const pick = picker('classic');
    const lock = pick(effect('lock'));
    const d1 = pick(filler);
    const d2 = pick(filler);
    const d3 = pick(filler);
    const s = start({
      ruleset: 'classic',
      n: 4,
      chars: ['c16', null, null, null],
      first: 0,
      hands: [[lock], [pick(filler)]],
      deckTop: [d1, d2, d3],
    });
    return { s, lock, d1, d2, d3, pick };
  }

  it('打出急件 → 可選觸發；抽 3 並選 1 張給另一名玩家', () => {
    const { s: s0, lock, d1, d2, d3 } = setup();
    let s = act(s0, 0, { t: 'play', card: lock, targets: [1] });
    expect(s.decision).toMatchObject({ k: 'offer' });
    s = offerAll(s, [[0, { t: 'skill', skill: 'c16.k2', targets: [2] }]]);
    expect(s.decision).toMatchObject({ k: 'choose', seat: 0, q: { label: 'lockDrawGiveCard' } });
    const drawn = [d1, d2, d3].find((c) => s.players[0]!.hand.includes(c))!;
    s = choose(s, 0, [drawn]);
    expect(s.players[2]!.hand).toContain(drawn);
    assertNoLeak(s);
  });

  it('打出其他牌不觸發；可選窗口可以放棄', () => {
    const pick = picker('classic');
    const probe = pick(effect('probe'));
    const p = start({ ruleset: 'classic', n: 4, chars: ['c16', null, null, null], first: 0, hands: [[probe], [pick(filler)]], deckTop: [pick(filler)] });
    const after = act(p, 0, { t: 'play', card: probe, targets: [1] });
    expect(after.decision).toMatchObject({ k: 'window' });

    const { s: s0, lock } = setup();
    let s = act(s0, 0, { t: 'play', card: lock, targets: [1] });
    const hand = s.players[0]!.hand.length;
    s = offerAll(s, []);
    expect(s.players[0]!.hand.length).toBe(hand);
  });

  it('人物蓋著時不觸發', () => {
    const { s: s0, lock } = setup();
    const covered = structuredClone(s0);
    covered.players[0]!.faceUp = false;
    const s = act(covered, 0, { t: 'play', card: lock, targets: [1] });
    expect(s.decision).toMatchObject({ k: 'window' });
  });
});

// ───────────── c16.k4／c20.k2／c20.k3／c21.k3（經典） ─────────────

describe('c16.k4 專遞手牌當急件（經典，限定、不能被作廢）', () => {
  function setup() {
    const pick = picker('classic');
    const cu = pick(and((c) => c.intel.mode === 'courier', (c) => c.action !== 'lock'));
    const cu2 = pick(and((c) => c.intel.mode === 'courier', (c) => c.action !== 'lock'));
    const sealed = pick(and((c) => c.intel.mode === 'sealed', (c) => c.action !== 'lock'));
    const v = pick(effect('void'));
    return {
      s: start({
        ruleset: 'classic',
        n: 4,
        chars: ['c16', null, null, null],
        first: 0,
        hands: [[cu, cu2, sealed], [v, pick(filler)]],
        deckTop: [pick(filler)],
      }),
      cu,
      cu2,
      sealed,
      v,
      pick,
    };
  }

  it('專遞可以當急件；打出即消耗限定次數，且不能被作廢', () => {
    const { s: s0, cu, cu2, sealed, v } = setup();
    expect(hasLegal(s0, 0, { t: 'play', card: cu, as: 'lock', targets: [2] })).toBe(true);
    expect(hasLegal(s0, 0, { t: 'play', card: sealed, as: 'lock', targets: [2] })).toBe(false);
    let s = act(s0, 0, { t: 'play', card: cu, as: 'lock', targets: [2] });
    // A11：替代用法觸發「使用急件時」的 c16.k2
    expect(s.decision).toMatchObject({ k: 'offer' });
    s = offerAll(s, []);
    expect(s.players[0]!.gameUses).toContain('c16.k4');
    expect(s.stack[s.stack.length - 1]!.unvoidable).toBe(true);
    expect(hasLegal(s, 0, { t: 'play', card: cu2, as: 'lock', targets: [2] })).toBe(false);
    expect(hasLegal(s, 1, { t: 'play', card: v })).toBe(false);
  });

  it('他人回合也能用；蓋著的人物不行', () => {
    const pick = picker('classic');
    const cu = pick(and((c) => c.intel.mode === 'courier', (c) => c.action !== 'lock'));
    const bait = pick(effect('lock'));
    const s = start({
      ruleset: 'classic',
      n: 4,
      chars: ['c16', null, null, null],
      first: 1,
      hands: [[cu], [bait], [pick(filler)]],
      deckTop: [pick(filler)],
    });
    const open = act(s, 1, { t: 'play', card: bait, targets: [2] });
    expect(hasLegal(open, 0, { t: 'play', card: cu, as: 'lock', targets: [2] })).toBe(true);
    const covered = structuredClone(open);
    covered.players[0]!.faceUp = false;
    expect(hasLegal(covered, 0, { t: 'play', card: cu, as: 'lock', targets: [2] })).toBe(false);
  });
});

describe('c20.k2 暗傳當急件（經典，翻開時）', () => {
  it('暗傳可以當急件，其他傳遞方式不行；可被作廢', () => {
    const pick = picker('classic');
    const sealed = pick(and((c) => c.intel.mode === 'sealed', (c) => c.action !== 'lock'));
    const openMode = pick(and((c) => c.intel.mode === 'open', (c) => c.action !== 'lock'));
    const v = pick(effect('void'));
    const s = start({
      ruleset: 'classic',
      n: 4,
      chars: ['c20', null, null, null],
      first: 0,
      hands: [[sealed, openMode], [v, pick(filler)]],
      deckTop: [pick(filler)],
    });
    expect(hasLegal(s, 0, { t: 'play', card: sealed, as: 'lock', targets: [1] })).toBe(true);
    expect(hasLegal(s, 0, { t: 'play', card: openMode, as: 'lock', targets: [1] })).toBe(false);
    const played = act(s, 0, { t: 'play', card: sealed, as: 'lock', targets: [1] });
    expect(played.stack[played.stack.length - 1]!.unvoidable).toBe(false);
    expect(hasLegal(played, 1, { t: 'play', card: v })).toBe(true);
  });

  it('蓋著的人物不生效；輕快規則組沒有這個技能', () => {
    const pick = picker('classic');
    const sealed = pick(and((c) => c.intel.mode === 'sealed', (c) => c.action !== 'lock'));
    const s = start({ ruleset: 'classic', n: 4, chars: ['c20', null, null, null], first: 0, hands: [[sealed]] });
    const covered = structuredClone(s);
    covered.players[0]!.faceUp = false;
    expect(hasLegal(covered, 0, { t: 'play', card: sealed, as: 'lock', targets: [1] })).toBe(false);
    const brisk = start({ ruleset: 'brisk', n: 4, chars: ['c20', null, null, null], first: 0 });
    expect(skillsOf(brisk, 0).map((r) => r.def.id)).not.toContain('c20.k2');
  });
});

describe('c20.k3 本回合任一手牌當急件（經典，限定）', () => {
  function setup() {
    const pick = picker('classic');
    const a = pick(and((c) => c.intel.mode !== 'sealed', (c) => c.action !== 'lock'));
    const b = pick(and((c) => c.intel.mode !== 'sealed', (c) => c.action !== 'lock'));
    const v = pick(effect('void'));
    const s = start({
      ruleset: 'classic',
      n: 4,
      chars: ['c20', null, null, null],
      first: 0,
      hands: [[a, b], [v, pick(filler)]],
      deckTop: [pick(filler)],
    });
    return { s, a, b, v, pick };
  }

  it('發動後本回合任一手牌可當急件且不能被作廢；限定只能用一次', () => {
    const { s: s0, a, v } = setup();
    expect(hasLegal(s0, 0, { t: 'play', card: a, as: 'lock', targets: [1] })).toBe(false);
    expect(hasLegal(s0, 0, { t: 'skill', skill: 'c20.k3' })).toBe(true);
    const lit = act(s0, 0, { t: 'skill', skill: 'c20.k3' });
    expect(lit.players[0]!.turnFlags).toContain('anyCardAsLock');
    expect(hasLegal(lit, 0, { t: 'play', card: a, as: 'lock', targets: [1] })).toBe(true);
    expect(hasLegal(lit, 0, { t: 'skill', skill: 'c20.k3' })).toBe(false);
    const s = act(lit, 0, { t: 'play', card: a, as: 'lock', targets: [1] });
    expect(s.stack[s.stack.length - 1]!.unvoidable).toBe(true);
    expect(hasLegal(s, 1, { t: 'play', card: v })).toBe(false);
    // 本回合結束後失效
    const later = structuredClone(lit);
    later.players[0]!.turnFlags = [];
    expect(hasLegal(later, 0, { t: 'play', card: a, as: 'lock', targets: [1] })).toBe(false);
  });

  it('未發動時不生效；蓋著時不能發動；指令數仍在上限內', () => {
    const { s, a } = setup();
    expect(hasLegal(s, 0, { t: 'play', card: a, as: 'lock', targets: [1] })).toBe(false);
    const covered = structuredClone(s);
    covered.players[0]!.faceUp = false;
    expect(hasLegal(covered, 0, { t: 'skill', skill: 'c20.k3' })).toBe(false);
    expect(legalFor(s, 0).length).toBeLessThanOrEqual(300);
  });
});

describe('c21.k3 情報區的一張情報當任意功能牌（經典，限定）', () => {
  function setup() {
    const pick = picker('classic');
    const real = pick(and(single('tide'), (c) => c.action !== 'lock'));
    const real2 = pick(and(single('amber'), (c) => c.action !== 'lock'));
    const forgery = pick(single('forgery'));
    const s = start({
      ruleset: 'classic',
      n: 4,
      chars: ['c21', null, null, null],
      first: 0,
      hands: [[pick(filler)]],
      deckTop: [pick(filler)],
      areas: [[{ card: real }, { card: real2 }, { card: forgery }], [], [], []],
    });
    return { s, real, real2, forgery, pick };
  }

  it('發動後情報區的真情報可當任意功能牌打出，且不能被回應', () => {
    const { s: s0, real, real2 } = setup();
    expect(hasLegal(s0, 0, { t: 'play', card: real, as: 'lock', targets: [1], from: 'area' })).toBe(false);
    let s = act(s0, 0, { t: 'skill', skill: 'c21.k3' });
    expect(s.players[0]!.turnFlags).toContain('intelAsAnyCard');
    expect(hasLegal(s, 0, { t: 'play', card: real, as: 'lock', targets: [1], from: 'area' })).toBe(true);
    s = act(s, 0, { t: 'play', card: real, as: 'lock', targets: [1], from: 'area' });
    expect(s.decision?.k).not.toBe('window');
    expect(s.stack).toEqual([]);
    expect(s.turnLocks).toEqual([1]);
    expect(s.discard).toContain(real);
    expect(s.players[0]!.turnFlags).not.toContain('intelAsAnyCard');
    expect(s.players[0]!.gameUses).toContain('c21.k3');
    // 限定：第二張情報不能再當牌打出
    expect(hasLegal(s, 0, { t: 'play', card: real2, as: 'lock', targets: [1], from: 'area' })).toBe(false);
    assertNoLeak(s);
  });

  it('偽報不能當牌；蓋著時不能發動；輕快沒有這個技能', () => {
    const { s, forgery } = setup();
    const lit = act(s, 0, { t: 'skill', skill: 'c21.k3' });
    expect(hasLegal(lit, 0, { t: 'play', card: forgery, as: 'lock', targets: [1], from: 'area' })).toBe(false);
    const covered = structuredClone(s);
    covered.players[0]!.faceUp = false;
    expect(hasLegal(covered, 0, { t: 'skill', skill: 'c21.k3' })).toBe(false);
    const brisk = start({ ruleset: 'brisk', n: 4, chars: ['c21', null, null, null], first: 0 });
    expect(skillsOf(brisk, 0).map((r) => r.def.id)).not.toContain('c21.k3');
  });
});

// ───────────── c13.k1（經典，範例技能） ─────────────

function c13Setup() {
  const pick = picker('classic');
  const f = pick((c) => c.intel.classes.length === 1 && c.intel.classes[0] === 'forgery' && c.action !== 'lock');
  const t = pick(and(single('tide')));
  const lock = pick(effect('lock'));
  const x = pick(and((c) => c.intel.mode === 'sealed' && c.intel.dir === 'cw', single('tide')));
  const s = start({ ruleset: 'classic', n: 4, chars: ['c13', null, null, null], hands: [[f, t, x, lock]], deckTop: [pick(filler), pick(filler)] });
  return { s, f, t, lock, x };
}

describe('c13.k1 偽報當急件（經典，翻開時）', () => {
  it('偽報可以當急件、真情報不行；原本的急件牌照常可用', () => {
    const { s, f, t, lock } = c13Setup();
    expect(hasLegal(s, 0, { t: 'play', card: f, as: 'lock', targets: [1] })).toBe(true);
    expect(hasLegal(s, 0, { t: 'play', card: t, as: 'lock', targets: [1] })).toBe(false);
    expect(hasLegal(s, 0, { t: 'play', card: lock, targets: [1] })).toBe(true);
    // 沒有 as 的直接打出偽報：它自己的牌效果不是急件，不合法
    expect(cardDef(f).action).not.toBe('lock');
    expect(hasLegal(s, 0, { t: 'play', card: f, targets: [1] })).toBe(false);
  });

  it('結算依 as：被指定者必須收下；使用的牌是那張實體牌，進棄牌堆', () => {
    const { s: s0, f, x } = c13Setup();
    let s = passAll(act(s0, 0, { t: 'play', card: f, as: 'lock', targets: [1] }));
    expect(s.turnLocks).toEqual([1]);
    expect(s.discard).toContain(f);
    expect(s.players[0]!.hand).not.toContain(f);
    s = passAll(act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' }));
    expect(s.decision).toMatchObject({ k: 'receive', seat: 1, canReject: false });
    assertNoLeak(s);
  });

  it('人物蓋著時不生效；其他座位沒有這個替代用法', () => {
    const { s, f } = c13Setup();
    const covered = structuredClone(s);
    covered.players[0]!.faceUp = false;
    expect(hasLegal(covered, 0, { t: 'play', card: f, as: 'lock', targets: [1] })).toBe(false);
    const other = structuredClone(s);
    other.players[1]!.hand = [f];
    expect(hasLegal(other, 1, { t: 'play', card: f, as: 'lock', targets: [2] })).toBe(false);
  });

  it('輕快規則組沒有這個技能', () => {
    const pick = picker('brisk');
    const f = pick(single('forgery'));
    const s = start({ ruleset: 'brisk', n: 4, chars: ['c13', null, null, null], faceUp: [true], hands: [[f]], deckTop: [pick(filler), pick(filler)] });
    expect(hasLegal(s, 0, { t: 'play', card: f, as: 'lock', targets: [1] })).toBe(false);
  });
});
