import { seatViewer } from '@platform/game-sdk';
import { describe, expect, it } from 'vitest';
import { forceEliminate, runCheck } from '../check';
import { mkTrig } from '../events';
import { act, assertNoLeak, choose, eventsOf, exec, filler, hasSkill, isForgery, offerAll, picker, single, start } from '../fixtures/kit';
import { EXTRA_MISSION_EXCLUDE } from '../missions';
import { genders, triggersBeforeCheck, winBeforeElim } from '../prim/modifiers';
import { placeIntel } from '../prim/place';
import { fogport } from '../module';
import type { FState } from '../types';
import { counts, push } from '../util';
import { view } from '../view';

// 批次 D：出局與勝負（ENGINE_DESIGN §7.2）。每個技能至少一個成立與一個不成立；
// 涉及隱藏資訊的流程在關鍵步驟跑 assertNoLeak（選項只有選擇者看得到、事件卡片依 knownBy 遮蔽）。

type Pick = ReturnType<typeof picker>;
const forgeries = (p: Pick, n: number) => Array.from({ length: n }, () => ({ card: p(single('forgery')) }));
const forge = (p: Pick) => p(single('forgery'));

describe('c07.b2 出局時給一張手牌（輕快固定）', () => {
  it('自己出局 → offer；選牌與對象後直接收下', () => {
    const b = picker('brisk');
    const hand1 = b(single('tide'));
    const hand2 = b(single('amber'));
    let s = start({ ruleset: 'brisk', n: 4, chars: [null, 'c07', null, null], hands: [[], [hand1, hand2], [], []] });
    const { state, events } = exec(s, (t) => forceEliminate(t, [1]));
    s = state;
    expect(s.players[1]!.alive).toBe(false);
    expect(s.decision).toMatchObject({ k: 'offer', trig: { id: 'eliminated', seat: 1 }, seats: [1] });
    const evs = [...events];
    s = offerAll(s, [[1, { t: 'skill', skill: 'c07.b2' }]], evs);
    expect(s.decision).toMatchObject({ k: 'choose', seat: 1, q: { q: 'cards', label: 'dyingCard' } });
    // 其他座位只看到張數
    const other = view(s, seatViewer(0)).decision as { q: Record<string, unknown> };
    expect(other.q).toEqual({ q: 'cards', label: 'dyingCard', count: 2 });
    assertNoLeak(s, evs);
    s = choose(s, 1, [hand1]);
    expect(s.decision).toMatchObject({ k: 'choose', q: { q: 'seats', label: 'dyingTo' } });
    s = choose(s, 1, [0]);
    const placed = s.players[0]!.area.find((e) => e.card === hand1);
    expect(placed).toMatchObject({ via: 'direct' });
    expect(evs.concat(eventsOf(s))).toContainEqual(expect.objectContaining({ t: 'place', seat: 0, cards: [hand1], via: 'direct' }));
    assertNoLeak(s, evs.concat(eventsOf(s)));
  });

  it('沒有手牌不開 offer；別人出局不觸發（actor 是自己）', () => {
    let s = start({ ruleset: 'brisk', n: 4, chars: [null, 'c07', null, null] });
    s = exec(s, (t) => forceEliminate(t, [1])).state;
    expect(s.decision?.k).not.toBe('offer');

    const hand = picker('brisk')(single('tide'));
    let t = start({ ruleset: 'brisk', n: 4, chars: [null, 'c07', null, null], hands: [[], [hand], [], []] });
    t = exec(t, (x) => forceEliminate(x, [2])).state;
    expect(t.decision?.k).not.toBe('offer');
  });
});

describe('c01.k3 出局時把最多 2 張手牌放到一人面前（經典 ○）', () => {
  it('出局（人物公開）→ offer；選 2 張放到目標面前（via place）', () => {
    const c = picker('classic');
    const h1 = c(single('tide'));
    const h2 = c(single('amber'));
    let s = start({ ruleset: 'classic', n: 4, chars: ['c01', null, null, null], hands: [[h1, h2], [], [], []] });
    const { state, events } = exec(s, (t) => forceEliminate(t, [0]));
    s = state;
    expect(s.players[0]!.faceUp).toBe(true);
    expect(s.decision).toMatchObject({ k: 'offer', trig: { id: 'eliminated', seat: 0 }, seats: [0] });
    const evs = [...events];
    s = offerAll(s, [[0, { t: 'skill', skill: 'c01.k3' }]], evs);
    const q = s.decision as { q: { options: string[] } };
    const picks = [...q.q.options].sort().slice(0, 2);
    s = choose(s, 0, picks);
    s = choose(s, 0, [2]);
    const area = s.players[2]!.area;
    expect(area.map((e) => e.card)).toEqual(expect.arrayContaining(picks));
    expect(area.every((e) => e.via === 'place')).toBe(true);
    assertNoLeak(s, evs.concat(eventsOf(s)));
  });

  it('沒有手牌不開 offer；不是自己出局不觸發', () => {
    const p = picker('classic');
    const plain = p(filler);
    // 先手換人，c01 才不會在開局抽牌補到手牌
    let s = start({ ruleset: 'classic', n: 4, chars: ['c01', null, null, null], hands: [[], [plain], [], []], first: 1 });
    s = exec(s, (t) => forceEliminate(t, [0])).state;
    expect(s.decision?.k).not.toBe('offer');
    const h = p(single('tide'));
    let t = start({ ruleset: 'classic', n: 4, chars: ['c01', null, null, null], hands: [[h], [], [p(filler)], []] });
    t = exec(t, (x) => forceEliminate(x, [2])).state;
    expect(t.decision?.k).not.toBe('offer');
  });
});

describe('c06.k2 他人出局時放最多 2 張偽報（經典 ○）', () => {
  it('翻開時他人出局 → offer；2 張同時放置，只判定一次並造成第二位出局', () => {
    const c = picker('classic');
    const f1 = forge(c);
    const f2 = forge(c);
    const before = forge(c);
    const victim = forgeries(c, 3);
    let s = start({
      ruleset: 'classic',
      n: 4,
      chars: [null, 'c06', null, null],
      hands: [[], [f1, f2], [], []],
      areas: [[{ card: before }], [], victim, []],
      first: 1,
    });
    s = act(s, 1, { t: 'reveal' });
    const { state, events } = exec(s, (t) => forceEliminate(t, [2]));
    s = state;
    expect(s.decision).toMatchObject({ k: 'offer', trig: { id: 'eliminated', seat: 2 }, seats: [1] });
    const evs = [...events];
    s = offerAll(s, [[1, { t: 'skill', skill: 'c06.k2' }]], evs);
    s = choose(s, 1, [f1, f2].sort());
    s = choose(s, 1, [0]);
    // 同時放置：目標累積到 3 張偽報，出局一次（延後判定，order 為 2）
    expect(s.players[0]!.alive).toBe(false);
    expect(s.elims.filter((e) => e.seat === 0)).toHaveLength(1);
    expect(s.elims.find((e) => e.seat === 0)!.order).toBe(2);
    expect(s.elims.find((e) => e.seat === 2)!.order).toBe(1);
    assertNoLeak(s, evs.concat(eventsOf(s)));
  });

  it('蓋著時不可用；自己出局不觸發（actor 是他人）', () => {
    const c = picker('classic');
    const victim = forgeries(c, 3);
    let s = start({ ruleset: 'classic', n: 4, chars: [null, 'c06', null, null], hands: [[], [forge(c)], [], []], areas: [[], [], victim, []], first: 1 });
    s = exec(s, (t) => forceEliminate(t, [2])).state;
    expect(s.decision?.k).not.toBe('offer');

    const victim2 = forgeries(c, 3);
    let t = start({ ruleset: 'classic', n: 4, chars: [null, 'c06', null, null], hands: [[], [forge(c)], [], []], areas: [[], victim2, [], []], first: 1 });
    t = act(t, 1, { t: 'reveal' });
    t = exec(t, (x) => forceEliminate(x, [1])).state;
    expect(t.decision?.k).not.toBe('offer');
  });
});

describe('c10.k2 出局時檢視手牌並放情報（經典 ○）；c10.k3 先多檢視一人', () => {
  it('自己出局 → 先多檢視一人手牌（限定技記次），再檢視另一人並放 1 張到任一人面前', () => {
    const c = picker('classic');
    const card = c(single('tide'));
    const victim = forgeries(c, 3);
    let s = start({ ruleset: 'classic', n: 4, chars: [null, null, 'c10', null], hands: [[card], [], [], []], areas: [[], [], victim, []] });
    let { state, events } = exec(s, (t) => forceEliminate(t, [2]));
    s = state;
    const evs = [...events];
    expect(s.decision).toMatchObject({ k: 'offer', trig: { id: 'eliminated', seat: 2 }, seats: [2] });
    s = offerAll(s, [[2, { t: 'skill', skill: 'c10.k2' }]], evs);
    expect(s.decision).toMatchObject({ k: 'choose', seat: 2, q: { q: 'seats', label: 'deepLookTarget' } });
    s = choose(s, 2, [0]);
    expect(s.decision).toMatchObject({ k: 'choose', q: { q: 'cards', label: 'deepLookHand' } });
    // 非選擇者只看到張數
    const hidden = view(s, seatViewer(1)).decision as { q: Record<string, unknown> };
    expect(hidden.q).toEqual({ q: 'cards', label: 'deepLookHand', count: s.players[0]!.hand.length });
    assertNoLeak(s, evs);
    s = choose(s, 2, []);
    expect(s.players[2]!.gameUses).toContain('c10.k3');
    expect(s.decision).toMatchObject({ k: 'choose', q: { q: 'seats', label: 'lastGambitTarget' } });
    s = choose(s, 2, [0]);
    expect(s.decision).toMatchObject({ k: 'choose', q: { q: 'cards', label: 'lastGambitCard' } });
    s = choose(s, 2, [card]);
    expect(s.decision).toMatchObject({ k: 'choose', q: { q: 'seats', label: 'lastGambitTo' } });
    s = choose(s, 2, [3]);
    expect(s.players[0]!.hand).not.toContain(card);
    expect(s.players[3]!.area.find((e) => e.card === card)).toMatchObject({ via: 'place' });
    assertNoLeak(s, evs.concat(eventsOf(s)));
  });

  it('c10.k3 已用過就不再詢問額外檢視；沒有其他手牌時發動後 fizzle', () => {
    const c = picker('classic');
    const card = c(single('tide'));
    const victim = forgeries(c, 3);
    let s = start({ ruleset: 'classic', n: 4, chars: [null, null, 'c10', null], hands: [[card], [], [], []], areas: [[], [], victim, []] });
    s.players[2]!.gameUses.push('c10.k3');
    s = exec(s, (t) => forceEliminate(t, [2])).state;
    s = offerAll(s, [[2, { t: 'skill', skill: 'c10.k2' }]]);
    expect(s.decision).toMatchObject({ k: 'choose', q: { q: 'seats', label: 'lastGambitTarget' } });

    const victim2 = forgeries(c, 3);
    // 先手換成 c10 自己，其他座位沒有抽牌，才不會有人有手牌可檢視
    let t = start({ ruleset: 'classic', n: 4, chars: [null, null, 'c10', null], areas: [[], [], victim2, []], first: 2 });
    t.players[2]!.gameUses.push('c10.k3');
    t = exec(t, (x) => forceEliminate(x, [2])).state;
    const evs: ReturnType<typeof eventsOf> = [];
    t = offerAll(t, [[2, { t: 'skill', skill: 'c10.k2' }]], evs);
    expect(evs).toContainEqual(expect.objectContaining({ t: 'fizzle', reason: 'cond' }));
  });

  it('別人出局不觸發（actor 是自己）', () => {
    const c = picker('classic');
    const victim = forgeries(c, 3);
    let s = start({ ruleset: 'classic', n: 4, chars: [null, null, 'c10', null], hands: [[], [], [], [c(single('tide'))]], areas: [[], victim, [], []] });
    s = exec(s, (t) => forceEliminate(t, [1])).state;
    expect(s.decision?.k).not.toBe('offer');
  });
});

describe('c14.k2 救援女性（經典 ○）', () => {
  it('女性即將出局 → offer；翻開身分、焚毀所有偽報並記下救援者', () => {
    const victim = forgeries(picker('classic'), 3);
    let s = start({ ruleset: 'classic', n: 4, chars: [null, null, null, 'c14'], genders: [null, 'female', null, null], areas: [[], victim, [], []] });
    const { state, events } = exec(s, (t) => push(t, { s: 'check', by: null, cause: null }));
    s = state;
    expect(s.decision).toMatchObject({ k: 'offer', trig: { id: 'beforeElim', seat: 1 }, seats: [3] });
    const evs = [...events];
    s = offerAll(s, [[3, { t: 'skill', skill: 'c14.k2' }]], evs);
    expect(s.players[1]!.alive).toBe(true);
    expect(s.elims).toEqual([]);
    expect(s.rescues).toEqual([{ seat: 1, by: 3, turn: 1 }]);
    expect(counts(s.players[1]!.area).forgery).toBe(0);
    expect(s.players[3]!.idRevealed).toBe(true);
    expect(evs.filter((e) => e.t === 'burn')).toHaveLength(3);
    expect(evs).toContainEqual({ t: 'rescued', seat: 1, by: 3 });
  });

  it('男性不能救；不能救自己', () => {
    const p = picker('classic');
    const victim = forgeries(p, 3);
    const plain = p(filler);
    let s = start({ ruleset: 'classic', n: 4, chars: [null, null, null, 'c14'], genders: [null, 'male', null, null], hands: [[], [plain], [], []], areas: [[], victim, [], []] });
    s = exec(s, (t) => forceEliminate(t, [1])).state;
    // 不會在 beforeElim 詢問；c14 的另一個出局技能（c14.k3）才會在 eliminated 詢問
    expect(s.decision).toMatchObject({ k: 'offer', trig: { id: 'eliminated' } });
    expect(s.players[1]!.alive).toBe(false);

    const own = forgeries(picker('classic'), 3);
    let t = start({ ruleset: 'classic', n: 4, chars: [null, 'c14', null, null], genders: [null, 'female', null, null], areas: [[], own, [], []] });
    t = exec(t, (x) => forceEliminate(x, [1])).state;
    expect(t.decision?.k).not.toBe('offer');
    expect(t.players[1]!.alive).toBe(false);
  });
});

describe('c14.k3 取得男性出局者的手牌（經典 ◎）', () => {
  it('男性出局 → offer；取得全部手牌，事件只對雙方公開', () => {
    const c = picker('classic');
    const h1 = c(single('tide'));
    const h2 = c(single('amber'));
    let s = start({ ruleset: 'classic', n: 4, chars: [null, null, 'c14', null], genders: [null, 'male', null, null], hands: [[], [h1, h2], [], []] });
    const { state, events } = exec(s, (t) => forceEliminate(t, [1]));
    s = state;
    expect(s.decision).toMatchObject({ k: 'offer', trig: { id: 'eliminated', seat: 1 }, seats: [2] });
    const evs = [...events];
    s = offerAll(s, [[2, { t: 'skill', skill: 'c14.k3' }]], evs);
    expect(s.players[2]!.hand).toEqual(expect.arrayContaining([h1, h2]));
    expect(s.players[1]!.hand).toEqual([]);
    expect(s.players[2]!.gameUses).toContain('c14.k3');
    const give = evs.find((e) => e.t === 'give')!;
    expect(fogport.redact(give, seatViewer(0))).toMatchObject({ card: null });
    expect(fogport.redact(give, seatViewer(2))).toMatchObject({ card: h1 });
    assertNoLeak(s, evs);
  });

  it('女性或沒有手牌不觸發；限定次數用過後不再詢問', () => {
    const plain = picker('classic')(filler);
    let s = start({ ruleset: 'classic', n: 4, chars: [null, null, 'c14', null], genders: [null, 'female', null, null], hands: [[], [plain], [], []] });
    s = exec(s, (t) => forceEliminate(t, [1])).state;
    expect(s.decision).toMatchObject({ k: 'offer', trig: { id: 'beforeElim' } }); // 只有 c14.k2 的救援詢問
    s = offerAll(s, []);
    expect(s.decision?.k).not.toBe('offer');

    let t = start({ ruleset: 'classic', n: 4, chars: [null, null, 'c14', null], genders: [null, 'male', null, null] });
    t = exec(t, (x) => forceEliminate(x, [1])).state;
    expect(t.decision?.k).not.toBe('offer');

    // 限定（◎）：用過一次之後，下一次男性出局不再詢問
    const p = picker('classic');
    const victim = forgeries(p, 3);
    let u = start({ ruleset: 'classic', n: 4, chars: [null, null, 'c14', null], genders: [null, 'male', null, null], hands: [[], [p(filler)], [], []], areas: [[], victim, [], []] });
    u.players[2]!.gameUses.push('c14.k3');
    u = exec(u, (x) => forceEliminate(x, [1])).state;
    expect(u.decision?.k).not.toBe('offer');
  });
});

describe('c15.k2 先判勝利、最後才判出局（經典 ◎）', () => {
  it('獲得第 3 張偽報且有宣告 → 先走輸贏管線；掛鉤在公開視角一致', () => {
    const c = picker('classic');
    const area = [...Array.from({ length: 3 }, () => ({ card: c(single('tide')) })), ...forgeries(picker('classic'), 3)];
    const s = start({ ruleset: 'classic', n: 4, chars: ['c15', null, null, null], factions: ['tide', 'tide', 'amber', 'amber'], areas: [area, [], [], []] });
    expect(winBeforeElim(s, 0)).toBe(true);
    expect(triggersBeforeCheck(s, 0)).toBe(true);
    expect(winBeforeElim(s, 1)).toBe(false);
    const { state } = exec(s, (t, ev) => runCheck(t, null, null, ev));
    expect(state.end).toMatchObject({ reason: 'faction', winners: [0, 1] });
    expect(state.elims).toEqual([]);
  });

  it('限定技已用過 → 不再先判勝利，照常出局', () => {
    const c = picker('classic');
    const area = [...Array.from({ length: 3 }, () => ({ card: c(single('tide')) })), ...forgeries(picker('classic'), 3)];
    const s = start({ ruleset: 'classic', n: 4, chars: ['c15', null, null, null], factions: ['tide', 'tide', 'amber', 'amber'], areas: [area, [], [], []] });
    s.players[0]!.gameUses.push('c15.k2');
    expect(winBeforeElim(s, 0)).toBe(false);
    const { state } = exec(s, (t, ev) => runCheck(t, null, null, ev));
    expect(state.elims).toMatchObject([{ seat: 0 }]);
    expect(state.end).toBeNull();
  });
});

describe('c16.k3 宣告勝利時帶一位女性共同獲勝（經典 ○）', () => {
  it('有女性時必須選一位；她個人加入勝利者，不影響其他人', () => {
    const c = picker('classic');
    const area = Array.from({ length: 3 }, () => ({ card: c(single('tide')) }));
    let s = start({
      ruleset: 'classic',
      n: 4,
      chars: ['c16', null, null, null],
      factions: ['tide', 'tide', 'amber', 'amber'],
      genders: ['male', 'male', 'female', 'male'],
      areas: [area, [], [], []],
    });
    const { state } = exec(s, (t, ev) => runCheck(t, null, null, ev));
    s = state;
    expect(s.decision).toMatchObject({ k: 'choose', seat: 0, q: { q: 'seats', label: 'coWinner', options: [2] } });
    s = choose(s, 0, [2]);
    expect(s.end).toMatchObject({ winners: [0, 1, 2] });
    expect(s.end!.outcome.seats[2]!.result).toBe('win');
    expect(s.end!.outcome.seats[3]!.result).toBe('loss');
  });

  it('沒有女性時不詢問，直接由宣告者獲勝', () => {
    const c = picker('classic');
    const area = Array.from({ length: 3 }, () => ({ card: c(single('tide')) }));
    const s = start({ ruleset: 'classic', n: 4, chars: ['c16', null, null, null], factions: ['tide', 'tide', 'amber', 'amber'], areas: [area, [], [], []] });
    const { state } = exec(s, (t, ev) => runCheck(t, null, null, ev));
    expect(state.end).toMatchObject({ winners: [0, 1] });
  });
});

describe('c17.k2 檢視出局者手牌並取一張（經典 ○）', () => {
  it('他人出局 → offer；選 1 張加入手牌（其他人只看到張數）', () => {
    const c = picker('classic');
    const h1 = c(single('tide'));
    const h2 = c(single('amber'));
    const victim = forgeries(picker('classic'), 3);
    let s = start({ ruleset: 'classic', n: 4, chars: [null, null, 'c17', null], hands: [[], [h1, h2], [], []], areas: [[], victim, [], []] });
    const { state, events } = exec(s, (t) => forceEliminate(t, [1]));
    s = state;
    expect(s.decision).toMatchObject({ k: 'offer', trig: { id: 'eliminated', seat: 1 }, seats: [2] });
    const evs = [...events];
    s = offerAll(s, [[2, { t: 'skill', skill: 'c17.k2' }]], evs);
    expect(s.decision).toMatchObject({ k: 'choose', q: { q: 'cards', label: 'lootCard' } });
    const hidden = view(s, seatViewer(0)).decision as { q: Record<string, unknown> };
    expect(hidden.q).toEqual({ q: 'cards', label: 'lootCard', count: 2 });
    assertNoLeak(s, evs);
    s = choose(s, 2, [h1]);
    expect(s.decision).toMatchObject({ k: 'choose', q: { q: 'option', options: ['hand', 'intel'] } });
    s = choose(s, 2, ['hand']);
    expect(s.players[2]!.hand).toContain(h1);
    expect(s.players[1]!.hand).not.toContain(h1);
    assertNoLeak(s, evs.concat(eventsOf(s)));
  });

  it('選擇當情報時放到任一人面前；無人可檢視時不開 offer', () => {
    const c = picker('classic');
    const h1 = c(single('tide'));
    const victim = forgeries(picker('classic'), 3);
    let s = start({ ruleset: 'classic', n: 4, chars: [null, null, 'c17', null], hands: [[], [h1], [], []], areas: [[], victim, [], []] });
    s = exec(s, (t) => forceEliminate(t, [1])).state;
    s = offerAll(s, [[2, { t: 'skill', skill: 'c17.k2' }]]);
    s = choose(s, 2, [h1]);
    s = choose(s, 2, ['intel']);
    s = choose(s, 2, [3]);
    expect(s.players[3]!.area.find((e) => e.card === h1)).toMatchObject({ via: 'place' });

    const victim2 = forgeries(picker('classic'), 3);
    let t = start({ ruleset: 'classic', n: 4, chars: [null, null, 'c17', null], areas: [[], victim2, [], []] });
    t = exec(t, (x) => forceEliminate(x, [1])).state;
    expect(t.decision?.k).not.toBe('offer');
  });
});

describe('c19.k1 視為男性也視為女性（經典 ○）', () => {
  it('翻開時兩種性別都成立；蓋著時沒有人物性別', () => {
    const s = start({ ruleset: 'classic', n: 4, chars: ['c19', null, null, null] });
    expect(genders(s, 0).sort()).toEqual(['female', 'male']);
    s.players[0]!.faceUp = false;
    expect(genders(s, 0)).toEqual([]);
  });
});

describe('c21.k2 出局前換身分（經典 ○）', () => {
  it('他人出局前 → offer；取得其身分牌，出局者不公開身分', () => {
    const victim = forgeries(picker('classic'), 3);
    let s = start({
      ruleset: 'classic',
      n: 4,
      chars: [null, 'c21', null, null],
      factions: ['tide', 'amber', 'tide', 'amber'],
      hands: [[], [], [], []],
      areas: [[], [], victim, []],
    });
    const mine = { ...s.players[1]!.identity };
    const theirs = { ...s.players[2]!.identity };
    const { state, events } = exec(s, (t) => forceEliminate(t, [2]));
    s = state;
    expect(s.decision).toMatchObject({ k: 'offer', trig: { id: 'elimPreReveal', seat: 2 }, seats: [1] });
    const evs = [...events];
    s = offerAll(s, [[1, { t: 'skill', skill: 'c21.k2' }]], evs);
    expect(s.players[1]!.identity).toEqual(theirs);
    expect(s.players[1]!.origIdentity).toEqual(mine);
    expect(s.players[2]!.idTakenBy).toBe(1);
    expect(s.players[2]!.idRevealed).toBe(false);
    expect(evs).toContainEqual(expect.objectContaining({ t: 'eliminated', seat: 2, identity: null }));
    // 被移出的身分牌沒有人看得到
    expect(fogport.hiddenFacts(s)).toContainEqual(expect.objectContaining({ id: 'id-removed:1', visibleTo: [] }));
    assertNoLeak(s, evs);
  });

  it('同一批第二位出局者不能再換一次（身分牌已移出）', () => {
    const pick = picker('classic');
    const victimA = forgeries(pick, 3);
    const victimB = forgeries(pick, 3);
    let s = start({ ruleset: 'classic', n: 4, chars: [null, 'c21', null, null], areas: [[], [], victimA, victimB] });
    s = exec(s, (t) => forceEliminate(t, [2, 3])).state;
    s = offerAll(s, [[1, { t: 'skill', skill: 'c21.k2' }]]);
    const afterFirst = { ...s.players[1]!.identity };
    expect(s.decision).toMatchObject({ k: 'offer', trig: { id: 'elimPreReveal', seat: 3 } });
    const evs: ReturnType<typeof eventsOf> = [];
    s = offerAll(s, [[1, { t: 'skill', skill: 'c21.k2' }]], evs);
    expect(evs).toContainEqual(expect.objectContaining({ t: 'fizzle', skill: 'c21.k2' }));
    expect(s.players[1]!.identity).toEqual(afterFirst);
  });

  it('自己出局不觸發；沒有其他 c21 時不開 offer', () => {
    const pick = picker('classic');
    let s = start({ ruleset: 'classic', n: 4, chars: [null, 'c21', null, null], areas: [[], forgeries(pick, 3), [], []] });
    s = exec(s, (t) => forceEliminate(t, [1])).state;
    expect(s.decision?.k).not.toBe('offer');
  });
});

describe('c21.b2 開局取得額外任務（輕快固定）', () => {
  it('開局抽一張未發出、且不在排除名單的人物；只有本人看得到', () => {
    const s = start({ ruleset: 'brisk', n: 4, chars: [null, 'c21', null, null] });
    const extra = s.players[1]!.extraMission;
    expect(extra).toBeTruthy();
    expect(EXTRA_MISSION_EXCLUDE).not.toContain(extra);
    const dealt = new Set(s.players.flatMap((p) => p.options));
    expect(dealt.has(extra!)).toBe(false);
    expect(view(s, seatViewer(0)).players[1]!.extraMission).toBeNull();
    expect(view(s, seatViewer(1)).players[1]!.extraMission).toBe(extra);
    expect(fogport.hiddenFacts(s)).toContainEqual(expect.objectContaining({ id: 'extra-mission:1', token: extra }));
    assertNoLeak(s, []);
  });

  it('沒有人物的座位不會取得額外任務', () => {
    const s = start({ ruleset: 'brisk', n: 4 });
    expect(s.players.every((p) => p.extraMission === null)).toBe(true);
  });
});

describe('c24.k3 本回合免疫偽報出局、回合結束焚毀（經典 ◎）', () => {
  it('發動後獲得偽報不出局；回合結束焚毀本回合獲得的所有偽報', () => {
    const c = picker('classic');
    const f1 = forge(c);
    const f2 = forge(c);
    const hand = c(filler);
    let s = start({ ruleset: 'classic', n: 4, chars: [null, null, null, 'c24'], first: 3, hands: [[f1, f2], [], [], [hand]] });
    s = act(s, 3, { t: 'skill', skill: 'c24.k3' });
    expect(s.players[3]!.turnFlags).toContain('forgeryImmune');
    expect(s.players[3]!.gameUses).toContain('c24.k3');
    let r = exec(s, (t, ev) => {
      placeIntel(t, 3, [{ card: f1, from: 'hand', owner: 0 }, { card: f2, from: 'hand', owner: 0 }], { by: 0, via: 'place', cause: null }, ev);
    });
    s = r.state;
    expect(s.players[3]!.alive).toBe(true);
    expect(counts(s.players[3]!.area).forgery).toBe(2);
    r = exec(s, (t) => {
      push(t, { s: 'emit', trig: mkTrig('turnEnd', { seat: 3 }) });
    });
    s = r.state;
    expect(counts(s.players[3]!.area).forgery).toBe(0);
    expect(s.players[3]!.turnFlags).not.toContain('forgeryImmune');
    expect(s.discard).toEqual(expect.arrayContaining([f1, f2]));
    expect(r.events.filter((e) => e.t === 'burn' && e.seat === 3)).toHaveLength(2);
  });

  it('沒有發動時第 3 張偽報照常出局；可在他人回合的回應點發動', () => {
    const c = picker('classic');
    const f1 = forge(c);
    const f2 = forge(c);
    const f3 = forge(c);
    const hand = c(filler);
    let s = start({ ruleset: 'classic', n: 4, chars: [null, null, null, 'c24'], first: 3, hands: [[f3], [], [], [hand]], areas: [[], [], [], [{ card: f1 }, { card: f2 }]] });
    s = exec(s, (t, ev) => {
      placeIntel(t, 3, [{ card: f3, from: 'hand', owner: 0 }], { by: 0, via: 'place', cause: null }, ev);
    }).state;
    expect(s.players[3]!.alive).toBe(false);

    // 他人回合：對手出牌後的回應點可以發動（anyTime）
    const w = start({ ruleset: 'classic', n: 4, chars: [null, null, null, 'c24'], first: 0, hands: [[hand], [], [], [c(filler)]] });
    const resupply = w.players[0]!.hand[0]!;
    const after = act(w, 0, { t: 'play', card: resupply });
    expect(after.decision).toMatchObject({ k: 'window' });
    expect(hasSkill(after, 3, 'c24.k3')).toBe(true);
  });
});

describe('c19 固定規則：情報區達 6 張輸掉遊戲（只在經典）', () => {
  it('經典 → out=lost、不算出局；輕快沒有這條規則', () => {
    const mk = (ruleset: 'brisk' | 'classic') => {
      const p = picker(ruleset);
      const area = [
        { card: p(single('tide')) },
        { card: p(single('tide')) },
        { card: p(single('amber')) },
        { card: p(single('amber')) },
        { card: p(single('forgery')) },
        { card: p(single('forgery')) },
      ];
      return start({ ruleset, n: 4, chars: ['c19', null, null, null], factions: ['drifter', 'tide', 'amber', 'tide'], areas: [area, [], [], []] });
    };
    const classic = exec(mk('classic'), (t, ev) => runCheck(t, null, null, ev)).state;
    expect(classic.players[0]!.alive).toBe(false);
    expect(classic.players[0]!.out).toBe('lost');
    expect(classic.elims).toEqual([]);

    const brisk = exec(mk('brisk'), (t, ev) => runCheck(t, null, null, ev)).state;
    expect(brisk.players[0]!.alive).toBe(true);
    expect(brisk.players[0]!.out).toBeNull();
  });
});
