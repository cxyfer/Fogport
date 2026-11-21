import { SKILLS, characterDef, skillsOf } from '@fogport/content';
import { SPECTATOR, rngFromInt, seatViewer } from '@platform/game-sdk';
import type { Viewer } from '@platform/game-sdk';
import { seedBytes } from '@platform/game-sdk/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { emit, mkTrig } from './events';
import { assertNoLeak, effect, exec, filler, findLeaks, offerAll, passAll, picker, respond, single, start, withCardImpls, withSkillImpls } from './fixtures/kit';
import { fogport } from './module';
import { placeIntel } from './prim/place';
import { swapIdentityOnElim } from './prim/identity';
import type { CardImpl, FxCtx, SkillImpl } from './registry';
import type { FCmd, FEvent, FState } from './types';
import { push } from './util';
import { view } from './view';

// 隱藏資訊回歸測試（審查 B1–B4、B8、B9；原本的重現腳本 leak1／leak2／leak3／fuzzleak2）。
// 每個情境都同時驗證：修正後沒有洩漏，而且把修正「改壞」時偵測工具（findLeaks）抓得到。

let restore: () => void = () => {};
afterEach(() => restore());

const asker = (effectId: SkillImpl['effect'], label: string, extra: Partial<SkillImpl> = {}): SkillImpl => ({
  effect: effectId,
  todo: false,
  args: () => [{}],
  resolve(ctx: FxCtx) {
    if (ctx.phase === 0) ctx.ask(ctx.act.by, { q: 'seats', options: [0, 1, 2, 3], pickMin: 1, pickMax: 1, label }, 1);
  },
  ...extra,
});

/** 把流程原樣放進 view（沒有 B1 的遮蔽）：用來證明偵測工具抓得到 */
const rawFlow: typeof fogport = { ...fogport, view: (s, v) => ({ ...view(s, v), flow: structuredClone(s.flow) }) };
/** 把結算堆疊原樣放進 view（沒有 B4 的遮蔽） */
const rawStack: typeof fogport = { ...fogport, view: (s, v) => ({ ...view(s, v), stack: structuredClone(s.stack) }) };

describe('B1／B2／B3：蓋著人物的技能 id 不從流程或失效事件洩漏', () => {
  /** 輕快：座位 1（c06）與 3（c12）都蓋著，他人收下真情報時同時發動；座位 1 先結算並詢問 */
  function twoHiddenOffer() {
    restore = withSkillImpls({
      forgeryOnRealAccept: asker('forgeryOnRealAccept', 'x1'),
      // 只讀公開資訊的 when：座位 1 翻開後就不成立，所以座位 3 的 trigRun 會在宣告前失效
      plantDiscardForgery: asker('plantDiscardForgery', 'x3', { when: (v) => !v.players[1]!.faceUp }),
    });
    const pick = picker('brisk');
    const tide = pick(single('tide'));
    // 收下的真情報已在座位 2 的情報區（這裡只模擬收下之後的觸發）
    const s0 = start({ ruleset: 'brisk', n: 4, chars: [null, 'c06', null, 'c12'], faceUp: [false, false, false, false], hands: [[pick(filler)], [pick(filler)], [pick(filler)], []], areas: [[], [], [{ card: tide }]] });
    const r = exec(s0, (t) => {
      push(t, { s: 'main', after: false });
      emit(t, mkTrig('received', { seat: 2, card: tide, cards: [tide], sender: 0, origin: 0, by: 0, via: 'xmit', cls: ['tide'] }));
    });
    expect(r.state.decision).toMatchObject({ k: 'offer', seats: [1, 3] });
    expect(fogport.legal(view(r.state, seatViewer(3)), 3)).toContainEqual({ t: 'skill', skill: 'c12.b2' });
    const events: FEvent[] = [];
    const s = offerAll(r.state, [[1, { t: 'skill', skill: 'c06.b2' }], [3, { t: 'skill', skill: 'c12.b2' }]], events);
    return { s, events };
  }

  it('offer 關閉後排隊中的 trigRun：他人的 view 不含技能 id，也看不到蓋著座位排了 trigRun', () => {
    const { s, events } = twoHiddenOffer();
    expect(s.decision).toMatchObject({ k: 'choose', seat: 1 });
    expect(s.players[3]).toMatchObject({ faceUp: false, charPublic: false });
    for (const v of [seatViewer(0), seatViewer(1), seatViewer(2), SPECTATOR]) {
      const j = JSON.stringify(view(s, v));
      expect(j).not.toContain('"c12.b2"');
      expect(view(s, v).flow.some((st) => st.s === 'trigRun' && st.seat === 3)).toBe(false);
    }
    // 本人看得到自己的 trigRun
    expect(view(s, seatViewer(3)).flow).toContainEqual(expect.objectContaining({ s: 'trigRun', seat: 3, skill: 'c12.b2' }));
    expect(fogport.hiddenFacts(s)).toContainEqual({ id: 'skill:3:c12.b2', token: 'c12.b2', visibleTo: [3] });
    assertNoLeak(s, events);
    // 偵測能力：流程不遮蔽時，SDK 的 view 檢查抓得到
    expect(findLeaks(s, [], rawFlow).map((l) => l.factId)).toContain('skill:3:c12.b2');
  });

  it('宣告前失效的 trigRun：fizzle 事件不帶技能 id；改壞時偵測得到', () => {
    const { s } = twoHiddenOffer();
    const r = fogport.apply(s, 1, { t: 'choose', pick: [0] });
    if (!r.ok) throw new Error(r.code);
    expect(r.state.players[3]).toMatchObject({ faceUp: false, charPublic: false });
    const fz = r.events.filter((e) => e.t === 'fizzle');
    expect(fz).toEqual([{ t: 'fizzle', item: null, skill: null, reason: 'cond' }]);
    assertNoLeak(r.state, r.events);
    const leaky: FEvent[] = [{ t: 'fizzle', item: null, skill: 'c12.b2', reason: 'cond' }];
    expect(findLeaks(r.state, leaky).map((l) => l.factId)).toContain('skill:3:c12.b2');
  });

  it('B9：蓋著座位的 offer 指令也檢查 when——注定失效的技能不列出', () => {
    restore = withSkillImpls({ plantDiscardForgery: asker('plantDiscardForgery', 'x', { when: () => false }) });
    const pick = picker('brisk');
    const tide = pick(single('tide'));
    const s0 = start({ ruleset: 'brisk', n: 4, chars: [null, null, null, 'c12'], faceUp: [false, false, false, false], areas: [[], [], [{ card: tide }]] });
    const { state } = exec(s0, (t) => {
      push(t, { s: 'main', after: false });
      emit(t, mkTrig('received', { seat: 2, card: tide, cards: [tide], sender: 0, origin: 0, by: 0, via: 'xmit', cls: ['tide'] }));
    });
    // 蓋著的座位依公開條件一律被詢問（不洩漏），但沒有可發動的技能
    expect(state.decision).toMatchObject({ k: 'offer', seats: [3] });
    expect(fogport.legal(view(state, seatViewer(3)), 3)).toEqual([{ t: 'pass' }]);
  });
});

describe('B4：面朝下使用的牌（hiddenPlay）只有 knownBy 知道是哪張', () => {
  const probe: Partial<CardImpl> = {
    args: (v, seat) => v.players.filter((p) => p.alive && p.seat !== seat).map((p) => ({ targets: [p.seat] })),
    valid: () => true,
    hiddenPlay: (a) => [a.by, ...a.targets],
    resolve: (ctx) => ctx.exileCard(),
  };

  function played() {
    restore = withCardImpls({ probe });
    const pick = picker('brisk');
    const token = pick(effect('probe'));
    const v = pick(effect('void'));
    const s0 = start({ ruleset: 'brisk', n: 4, hands: [[token, pick(filler)], [pick(filler)], [v], [pick(filler)]] });
    const r = fogport.apply(s0, 0, { t: 'play', card: token, targets: [1] });
    if (!r.ok) throw new Error(r.code);
    return { s: r.state, events: r.events, token, v };
  }

  it('play 事件、view.stack、flow 與 cardUsed 的 trig 對其他 viewer 遮蔽；使用者與目標看得到', () => {
    const { s, events, token } = played();
    for (const v of [seatViewer(2), seatViewer(3), SPECTATOR]) {
      expect(events.map((e) => fogport.redact(e, v)).find((e) => e?.t === 'play')).toMatchObject({ card: null, knownBy: [0, 1] });
      expect(view(s, v).stack.map((i) => i.card)).toEqual([null]);
      expect(JSON.stringify(view(s, v))).not.toContain(`"${token}"`);
    }
    for (const seat of [0, 1]) expect(view(s, seatViewer(seat)).stack.map((i) => i.card)).toEqual([token]);
    expect(fogport.hiddenFacts(s)).toContainEqual({ id: `stack:${s.stack[0]!.id}`, token, visibleTo: [0, 1] });
    assertNoLeak(s, events);
    expect(findLeaks(s, [], rawStack).map((l) => l.factId)).toContain(`stack:${s.stack[0]!.id}`);
  });

  it('結算後移出遊戲，只有 knownBy 看得到；被作廢也不進公開的棄牌堆', () => {
    const { s, token, v } = played();
    const events: FEvent[] = [];
    const done = passAll(s, events);
    expect(done.exile).toEqual([{ card: token, knownBy: [0, 1] }]);
    expect(view(done, seatViewer(2)).exile).toEqual([null]);
    assertNoLeak(done, events);

    const ev2: FEvent[] = [];
    const voided = passAll(respond(s, [[2, { t: 'play', card: v }]], ev2), ev2);
    expect(voided.discard).not.toContain(token);
    expect(voided.exile).toContainEqual({ card: token, knownBy: [0, 1] });
    assertNoLeak(voided, ev2);
  });
});

describe('B8：出局身分的遮蔽與換身分', () => {
  it('出局不公開身分時，view.elims 的陣營也不公開（本人看得到）', () => {
    restore = withSkillImpls({ probeShield: { effect: 'probeShield', todo: false, mods: { hideIdentityOnElim: (m, seat) => seat === m.owner } } });
    const pick = picker('brisk');
    const third = pick(single('forgery'));
    const s0 = start({
      ruleset: 'brisk',
      n: 4,
      chars: [null, null, 'c01', null],
      factions: ['tide', 'amber', 'drifter', 'amber'],
      hands: [[], [third]],
      areas: [[], [], [{ card: pick(single('forgery')) }, { card: pick(single('forgery')) }]],
    });
    const { state, events } = exec(s0, (t, ev) => {
      push(t, { s: 'main', after: false });
      placeIntel(t, 2, [{ card: third, from: 'hand', owner: 1 }], { by: 1, via: 'direct', cause: null }, ev);
    });
    expect(state.players[2]).toMatchObject({ alive: false, idRevealed: false });
    expect(state.elims[0]!.faction).toBe('drifter');
    for (const v of [seatViewer(0), seatViewer(1), seatViewer(3), SPECTATOR]) expect(view(state, v).elims[0]!.faction).toBeNull();
    expect(view(state, seatViewer(2)).elims[0]!.faction).toBe('drifter');
    assertNoLeak(state, events);
  });

  it('出局管線中換身分：出局紀錄是出局者原本的陣營且不外洩；被移出的牌沒有人看得到', () => {
    restore = withSkillImpls({ succeedIdentity: { effect: 'succeedIdentity', todo: false, args: () => [{}], on: ['elimPreReveal'], resolve: (ctx) => void swapIdentityOnElim(ctx.s, ctx.act.by, ctx.trig!.seat!, ctx.ev) } });
    const pick = picker('classic');
    const f = pick(single('forgery'));
    const s0 = start({
      ruleset: 'classic',
      n: 5,
      chars: [null, 'c21', null, null, null],
      factions: ['tide', 'amber', 'tide', 'amber', 'drifter'],
      hands: [[f]],
      areas: [[], [], [{ card: pick(single('forgery')) }, { card: pick(single('forgery')) }]],
    });
    const takerOld = s0.players[1]!.identity;
    const deadOld = s0.players[2]!.identity;
    const r = exec(s0, (t, ev) => {
      push(t, { s: 'main', after: false });
      placeIntel(t, 2, [{ card: f, from: 'hand', owner: 0 }], { by: 0, via: 'place', cause: null }, ev);
    });
    const events: FEvent[] = [...r.events];
    const s = offerAll(r.state, [[1, { t: 'skill', skill: 'c21.k2' }]], events);
    expect(s.players[2]).toMatchObject({ alive: false, idRevealed: false, idTakenBy: 1 });
    expect(s.players[1]!.identity).toEqual(deadOld);
    expect(s.elims).toMatchObject([{ seat: 2, faction: 'tide' }]);
    expect(view(s, seatViewer(1)).elims[0]!.faction).toBe('tide');
    expect(view(s, seatViewer(2)).elims[0]!.faction).toBe('tide');
    for (const v of [seatViewer(0), seatViewer(3), seatViewer(4), SPECTATOR]) {
      expect(view(s, v).elims[0]!.faction).toBeNull();
      expect(view(s, v).players[2]!.identity).toBeNull();
    }
    for (let seat = 0; seat < 5; seat++) expect(JSON.stringify(view(s, seatViewer(seat)))).not.toContain(`"${takerOld.token}"`);
    assertNoLeak(s, events);
  });
});

describe('隨機對局：所有觸發技與蓋著可用的主動技都換成會詢問的存根（fuzzleak2）', () => {
  it('每一步都沒有洩漏（含技能 id 的嚴格事件檢查）', { timeout: 300_000 }, () => {
    const stub = (e: SkillImpl['effect']): SkillImpl => ({
      effect: e,
      todo: false,
      args: () => [{}],
      resolve(ctx) {
        if (ctx.phase === 0) ctx.ask(ctx.act.by, { q: 'option', options: ['a', 'b'], label: 'stub' }, 1);
      },
    });
    const impls: Partial<Record<SkillImpl['effect'], SkillImpl>> = {};
    for (const d of SKILLS) if (d.kind === 'trigger' || (d.kind === 'active' && d.requires === 'covered')) impls[d.effect] ??= stub(d.effect);
    restore = withSkillImpls(impls);
    const rng = rngFromInt(7);
    let offers = 0;
    let hiddenSteps = 0;
    for (let g = 0; g < 6; g++) {
      const brisk = g % 2 === 1;
      const n = 4 + (g % 4);
      let s: FState = fogport.setup(brisk ? 'fogport/brisk@1' : 'fogport/classic@1', {}, n, seedBytes(1000 + g));
      // 讓前幾個座位拿到有蓋著可用技能的人物，並選擇蓋著
      const want = brisk ? ['c06', 'c12', 'c05', 'c24'] : ['c01', 'c02', 'c05', 'c03'];
      const rest = s.players.flatMap((p) => p.options).filter((c) => !want.includes(c));
      const per = s.players[0]!.options.length;
      s.players.forEach((p, i) => (p.options = i < want.length ? [want[i]!, ...rest.splice(0, per - 1)] : rest.splice(0, per)));
      for (let i = 0; i < 700 && !s.end; i++) {
        const pend = fogport.pending(s);
        if (!pend.length) break;
        const p = pend[rng.int(pend.length)]!;
        const legal = fogport.legal(view(s, seatViewer(p.seat)), p.seat);
        const cmd: FCmd =
          s.decision?.k === 'pick'
            ? (legal.find((c) => c.t === 'pick' && c.character === s.players[p.seat]!.options[0] && !c.faceUp) ?? legal[0]!)
            : legal[rng.int(legal.length)]!;
        const r = fogport.apply(s, p.seat, cmd);
        if (!r.ok) throw new Error(`game ${g} step ${i}: ${r.code}`);
        s = r.state;
        if (s.decision?.k === 'offer') offers++;
        if (s.players.some((q) => q.character && !q.charPublic)) hiddenSteps++;
        const leaks = findLeaks(s, r.events);
        if (leaks.length) throw new Error(`game ${g} step ${i}: ${JSON.stringify(leaks.slice(0, 3))}`);
      }
    }
    expect(offers).toBeGreaterThan(20);
    expect(hiddenSteps).toBeGreaterThan(300);
  });
});

// 保證這個測試檔引用的人物資料仍有蓋著可用的技能（資料改了要回頭看情境是否仍有意義）
it('情境前提：c06.b2、c12.b2 是蓋著可用的觸發技', () => {
  const ids = skillsOf(characterDef('c06'), 'brisk').concat(skillsOf(characterDef('c12'), 'brisk')).filter((d) => d.requires === 'covered').map((d) => d.id);
  expect(ids).toEqual(expect.arrayContaining(['c06.b2', 'c12.b2']));
});


describe('面朝下使用的牌被作廢：cardVoided 的 trig 不洩漏 token', () => {
  it('offer 的 decision.trig、流程與 view 都對不知道的人遮蔽（知道的人仍看得到）', () => {
    const r1 = withCardImpls({
      probe: {
        todo: false,
        hiddenPlay: (a) => [...a.targets],
        args: (v, seat) => v.players.filter((p) => p.alive && p.seat !== seat).map((p) => ({ targets: [p.seat] })),
        valid: () => true,
        resolve: () => {},
      },
    });
    const r2 = withSkillImpls({ drawSixReturnTwo: { effect: 'drawSixReturnTwo', todo: false, args: () => [{}], resolve: () => {} } });
    restore = () => {
      r1();
      r2();
    };
    const pick = picker('classic');
    const token = pick(effect('probe'));
    const vd = pick(effect('void'));
    const s0 = start({ ruleset: 'classic', n: 4, chars: [null, 'c05', null, null], faceUp: [false, false, false, false], first: 1, hands: [[pick(filler)], [token, pick(filler)], [vd], [pick(filler)]] });
    const played = fogport.apply(s0, 1, { t: 'play', card: token, targets: [0] });
    if (!played.ok) throw new Error(played.code);
    const ev: FEvent[] = [];
    const s1 = respond(played.state, [[2, { t: 'play', card: vd }]], ev);
    const s2 = respond(s1, [], ev);
    // 作廢結算 → cardVoided 觸發（c05.k1 的詢問）
    expect(s2.decision).toMatchObject({ k: 'offer', trig: { id: 'cardVoided' }, seats: [1] });
    for (const v of [seatViewer(2), seatViewer(3), SPECTATOR]) {
      expect(JSON.stringify(view(s2, v))).not.toContain(token);
      const d = view(s2, v).decision as { trig: { card: string | null } };
      expect(d.trig.card).toBeNull();
    }
    // 知道的人（使用者與目標）看得到
    expect((view(s2, seatViewer(1)).decision as { trig: { card: string | null } }).trig.card).toBe(token);
    expect((view(s2, seatViewer(0)).decision as { trig: { card: string | null } }).trig.card).toBe(token);
    assertNoLeak(s2, ev);
  });
});

describe('蓋著人物的掛鉤：fx 步不洩漏技能 id', () => {
  it('他人的 fx 步遮蔽 impl 與 act.skill；本人與已公開的人物不受影響', () => {
    const pick = picker('brisk');
    const s = start({ ruleset: 'brisk', n: 4, chars: ['c03'], faceUp: [false] });
    const t = structuredClone(s);
    t.flow = [
      {
        s: 'fx',
        impl: 'skill:reloadByDiscard',
        act: { by: 0, src: 'skill', effect: 'reloadByDiscard', card: null, as: null, from: null, skill: 'c03.b1', targets: [], ref: null, cards: [], data: {} },
        phase: 0,
        data: null,
        answer: null,
        itemId: null,
        trig: null,
      },
    ];
    const other = view(t, seatViewer(1)).flow[0] as { impl: string; act: { skill: string | null } };
    expect(other.impl).toBe('skill:');
    expect(other.act.skill).toBeNull();
    const mine = view(t, seatViewer(0)).flow[0] as { impl: string };
    expect(mine.impl).toBe('skill:reloadByDiscard');
    const open = structuredClone(t);
    open.players[0]!.charPublic = true;
    expect((view(open, seatViewer(1)).flow[0] as { impl: string }).impl).toBe('skill:reloadByDiscard');
  });
});

describe('when／relation 只拿到公開資訊', () => {
  it('when 讀他人 character 時，offer 開不開與 legal 一致，也不因蓋著的人物而不同', () => {
    restore = withSkillImpls({
      deadlyRummage: {
        effect: 'deadlyRummage',
        todo: false,
        args: () => [{}],
        resolve: () => {},
        when: (v) => v.players[2]?.character === 'c12',
      },
    });
    const pick = picker('brisk');
    const hand = pick(filler);
    const mk = (ch: string) =>
      start({ ruleset: 'brisk', n: 4, chars: ['c21', null, ch, null], faceUp: [true, false, false, false], first: 1, hands: [[hand]] });
    const run = (s: FState) =>
      exec(s, (t) => {
        push(t, { s: 'main', after: false });
        push(t, { s: 'emit', trig: mkTrig('turnEnd', { seat: 1 }) });
      }).state;
    const a = run(mk('c12'));
    const b = run(mk('c03'));
    // 座位 0 的 c21.b2 額外任務是私有資訊，抽牌池隨所有人（含座位 2）的人物而不同；
    // 兩個合成世界不是同一場對局，比較前把它固定，才只比較座位 2 的隱藏差異
    a.players[0]!.extraMission = null;
    b.players[0]!.extraMission = null;
    // 蓋著的座位 2 在不同世界是不同人物：其他 viewer 的 view 必須相同（座位 2 自己看得到自己的）
    for (const seat of [0, 1, 3]) expect(JSON.stringify(view(a, seatViewer(seat)))).toBe(JSON.stringify(view(b, seatViewer(seat))));
    expect(JSON.stringify(view(a, SPECTATOR))).toBe(JSON.stringify(view(b, SPECTATOR)));
    // when 看到的是 null（不是真實人物）→ 兩邊都不開 offer，停在出牌階段
    expect(a.decision).toMatchObject({ k: 'main' });
    expect(b.decision).toMatchObject({ k: 'main' });
  });

  it('when 讀自己的 character 仍然有效（自己的資訊不是隱藏資訊）', () => {
    restore = withSkillImpls({
      deadlyRummage: { effect: 'deadlyRummage', todo: false, args: () => [{}], resolve: () => {}, when: (v, seat) => v.players[seat]?.character === 'c21' },
    });
    const pick = picker('brisk');
    const s = start({ ruleset: 'brisk', n: 4, chars: ['c21', null, null, null], faceUp: [true, false, false, false], first: 1, hands: [[pick(filler)]] });
    const t = exec(s, (x) => {
      push(x, { s: 'main', after: false });
      push(x, { s: 'emit', trig: mkTrig('turnEnd', { seat: 1 }) });
    }).state;
    expect(t.decision).toMatchObject({ k: 'offer', trig: { id: 'turnEnd' }, seats: [0] });
  });
});

/**
 * 蓋著人物的技能效果名：不是 hiddenFacts 的 token，卻是從 view 反推人物的線索（r4 D' 的殘留）。
 * 以識別字邊界比對，`"<effect>"`、`"skill:<effect>"`、`"card:<effect>"` 這類前綴形式都算洩漏（第五輪 5）。
 * viewFn 可注入壞掉的 view，用來驗證偵測器本身。
 */
function hiddenEffectLeaks(s: FState, viewFn: (st: FState, v: Viewer) => unknown = view): string[] {
  const leaks: string[] = [];
  const viewers: Array<{ label: string; seat: number | null; js: string }> = [{ label: 'spectator', seat: null, js: JSON.stringify(viewFn(s, SPECTATOR)) }];
  for (let i = 0; i < s.n; i++) viewers.push({ label: `seat:${i}`, seat: i, js: JSON.stringify(viewFn(s, seatViewer(i))) });
  const hit = (js: string, e: string) => new RegExp(`(^|[^A-Za-z0-9_])${e.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^A-Za-z0-9_]|$)`).test(js);
  for (const p of s.players) {
    if (!p.character || p.charPublic) continue;
    const effects = [...new Set(skillsOf(characterDef(p.character), s.ruleset).map((d) => d.effect))];
    for (const v of viewers) {
      if (v.seat === p.seat) continue;
      for (const e of effects) if (hit(v.js, e)) leaks.push(`${v.label}←skill:${p.seat}:${e}`);
    }
  }
  return leaks;
}

describe('架構：所有帶隱藏資訊的步驟都經過同一個遮蔽入口（viewFor／sanitizeStep／maskTrig）', () => {
  it('隨機局面的每個 viewer 與 decision 都掃不到隱藏 token 與蓋著人物的技能效果名', { timeout: 300_000 }, () => {
    const stub = (e: SkillImpl['effect']): SkillImpl => ({
      effect: e,
      todo: false,
      args: () => [{}],
      resolve(ctx) {
        if (ctx.phase === 0) ctx.ask(ctx.act.by, { q: 'option', options: ['a', 'b'], label: 'stub' }, 1);
      },
    });
    const impls: Partial<Record<SkillImpl['effect'], SkillImpl>> = {};
    for (const d of SKILLS) if (d.kind === 'trigger' || (d.kind === 'active' && d.requires === 'covered')) impls[d.effect] ??= stub(d.effect);
    restore = withSkillImpls(impls);
    const rng = rngFromInt(11);
    let hiddenSteps = 0;
    for (let g = 0; g < 3; g++) {
      const brisk = g % 2 === 0;
      const n = 4 + (g % 3);
      let s: FState = fogport.setup(brisk ? 'fogport/brisk@1' : 'fogport/classic@1', {}, n, seedBytes(2000 + g));
      const want = brisk ? ['c06', 'c12', 'c05', 'c24'] : ['c01', 'c02', 'c05', 'c03'];
      const rest = s.players.flatMap((p) => p.options).filter((c) => !want.includes(c));
      const per = s.players[0]!.options.length;
      s.players.forEach((p, i) => (p.options = i < want.length ? [want[i]!, ...rest.splice(0, per - 1)] : rest.splice(0, per)));
      for (let i = 0; i < 400 && !s.end; i++) {
        const pend = fogport.pending(s);
        if (!pend.length) break;
        const p = pend[rng.int(pend.length)]!;
        const legal = fogport.legal(view(s, seatViewer(p.seat)), p.seat);
        const cmd: FCmd =
          s.decision?.k === 'pick'
            ? (legal.find((c) => c.t === 'pick' && c.character === s.players[p.seat]!.options[0] && !c.faceUp) ?? legal[0]!)
            : legal[rng.int(legal.length)]!;
        const r = fogport.apply(s, p.seat, cmd);
        if (!r.ok) throw new Error(`game ${g} step ${i}: ${r.code}`);
        s = r.state;
        if (s.players.some((q) => q.character && !q.charPublic)) hiddenSteps++;
        const leaks = [...findLeaks(s, r.events).map((x) => x.factId), ...hiddenEffectLeaks(s)];
        if (leaks.length) throw new Error(`game ${g} step ${i}: ${JSON.stringify(leaks.slice(0, 5))}`);
      }
    }
    expect(hiddenSteps).toBeGreaterThan(150);
  });
});

describe('架構測試的偵測能力（第五輪 5）', () => {
  it('impl 前綴形式（skill:<effect>）也算洩漏；正常 view 不誤報', () => {
    const pick = picker('brisk');
    const hands = [[pick(filler)], [pick(filler)], [pick(filler)], [pick(filler)]];
    const s = start({ ruleset: 'brisk', n: 4, chars: [null, 'c03', null, null], faceUp: [false, false, false, false], hands });
    expect(hiddenEffectLeaks(s)).toEqual([]);
    const leaky = (st: FState, v: Viewer) => ({ ...view(st, v), impl: 'skill:snipeOneIntel' });
    expect(hiddenEffectLeaks(s, leaky).length).toBeGreaterThan(0);
  });
});
