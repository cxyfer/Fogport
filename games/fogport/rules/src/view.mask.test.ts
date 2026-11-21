import { OMNISCIENT, SPECTATOR, seatViewer } from '@platform/game-sdk';
import { afterEach, describe, expect, it } from 'vitest';
import { emit, mkTrig } from './events';
import { fogport } from './module';
import { assertNoLeak, effect, exec, filler, picker, single, start, withCardImpls, withSkillImpls } from './fixtures/kit';
import { drawCountFor } from './mods';
import type { Act, Step } from './types';
import { handCountOf, push } from './util';
import { maskTrig, sanitizeStep, view, viewFor } from './view';

// 第四、五輪審查的回歸測試：viewFor 的公開視角（手牌內容不給、張數公開）、ModHooks 的遮蔽 view、
// 蓋著座位自己的 character、when／relation 的 trig 遮蔽、排隊指令的支付手牌、面朝下牌的功能種類公開、
// decision.then 的單一入口（N2-a／N2-b／N2-c、B4 的殘留、r4 D'、第五輪 1–3）。

let restore: () => void = () => {};
afterEach(() => restore());

describe('viewFor：手牌張數公開、內容一律不給（N2-a、第五輪 1）', () => {
  it('viewFor 給所有座位 handCount；自己的 hand 也是空（when／relation 只看公開資訊）', () => {
    const p = picker('classic');
    const s = start({ ruleset: 'classic', n: 4, hands: [[p(filler), p(filler)], [p(filler)], [p(filler)], [p(filler)]] });
    for (const seat of [0, 1, null] as const) {
      const v = viewFor(s, seat);
      expect(v.players.map((q) => q.handCount), `seat ${seat}`).toEqual(s.players.map((q) => q.hand.length));
      expect(v.players.every((q) => q.hand?.length === 0), `seat ${seat}`).toBe(true);
      for (const x of [0, 1, 2, 3]) expect(handCountOf(v, x)).toBe(s.players[x]!.hand.length);
    }
  });

  it('蓋著座位的 relation 讀 handCountOf：引擎與 legal 看到同一個張數', () => {
    restore = withSkillImpls({
      flipDrawWhenTargeted: { effect: 'flipDrawWhenTargeted', todo: false, args: () => [{}], resolve: () => {}, relation: (v, seat) => handCountOf(v, seat) === 1 },
    });
    const p = picker('classic');
    const fills = Array.from({ length: 5 }, () => p(filler));
    const mk = (handCount: number) =>
      start({ ruleset: 'classic', n: 4, chars: [null, null, 'c01', null], hands: [[fills[0]!], [fills[1]!], fills.slice(2, 2 + handCount), [fills[4]!]] });
    const run = (s: ReturnType<typeof mk>) =>
      exec(s, (t) => {
        push(t, { s: 'main', after: false });
        emit(t, mkTrig('targeted', { seat: 2, by: 1 }));
      });
    // c01 在經典是蓋著的人物：窗口座位只依公開資訊（手牌張數）決定
    const one = run(mk(1));
    const two = run(mk(2));
    expect(one.state.decision?.k).toBe('offer');
    expect(one.state.decision && 'seats' in one.state.decision ? one.state.decision.seats : []).toEqual([2]);
    expect(two.state.decision?.k).toBe('main');
  });
});

describe('ModHooks：引擎端拿到的是擁有者視角的 ViewLike，不是 FState（N2-b）', () => {
  it('drawCount 讀他人蓋著的人物在引擎與 legal 都看不到；翻開的人仍可讀', () => {
    restore = withSkillImpls({
      lockDrawGive: { effect: 'lockDrawGive', todo: false, mods: { drawCount: (m, _drawer, base) => (m.s.players[2]?.character === 'c11' ? 9 : base) } },
    });
    // c16（經典翻開）在座位 0 持有修飾器；座位 2 的人物蓋著時 hook 讀到 null
    for (const ch of ['c05', 'c11']) {
      const s = start({ ruleset: 'classic', n: 4, chars: ['c16', null, ch, null], first: 1 });
      const engine = drawCountFor(s, 1, 1);
      const legal = drawCountFor(view(s, seatViewer(1)), 1, 1);
      expect(engine, ch).toBe(legal);
      expect(engine, ch).toBe(ch === 'c11' ? 9 : 1);
    }
  });
});

describe('蓋著座位自己的 character 不給 relation／when（N2-c）', () => {
  it('relation 讀自己的 character 時，c01 與 c04 的公開局面與決策完全相同', () => {
    restore = withSkillImpls({
      flipDrawWhenTargeted: { effect: 'flipDrawWhenTargeted', todo: false, args: () => [{}], resolve: () => {}, relation: (v, owner) => v.players[owner]?.character === 'c01' },
    });
    const p = picker('classic');
    const hands = [[p(filler)], [p(filler)], [p(filler)], [p(filler)]];
    const mk = (ch: string) => {
      const s = start({ ruleset: 'classic', n: 4, chars: [ch, null, null, null], hands, first: 0 });
      return exec(s, (t) => {
        push(t, { s: 'main', after: false });
        emit(t, mkTrig('targeted', { seat: 0, by: 1 }));
      });
    };
    const a = mk('c01');
    const b = mk('c04');
    expect(a.state.decision?.k).toBe('main');
    expect(b.state.decision?.k).toBe('main');
    expect(JSON.stringify(view(a.state, SPECTATOR))).toBe(JSON.stringify(view(b.state, SPECTATOR)));
  });
});

describe('when／relation 的 trig 依座位遮蔽（B4 的殘留）', () => {
  it('maskTrig：knownBy 外的人拿不到 card／cards／extra 的 token 與 item；全知不遮', () => {
    const p = picker('brisk');
    const token = p(single('tide'));
    const other = p(single('tide'));
    const t = mkTrig('received', {
      seat: 2,
      card: token,
      cards: [token],
      item: 7,
      extra: { note: token, keep: other, order: 1, list: [token, other, 2], nested: { deep: token, ok: other } },
      knownBy: [0],
    });
    const masked = maskTrig(t, { seat: 2 });
    expect(masked.card).toBeNull();
    expect(masked.cards).toEqual([]);
    expect(masked.item).toBeNull();
    expect(masked.extra).toEqual({ note: null, keep: other, order: 1, list: [null, other, 2], nested: { deep: null, ok: other } });
    expect(maskTrig(t, { seat: 0 }).card).toBe(token);
    expect(maskTrig(t, { seat: 2, full: true }).card).toBe(token);
    // 沒有 knownBy（公開使用）時原樣回傳
    const open = mkTrig('turnEnd', { seat: 0 });
    expect(maskTrig(open, { seat: 2 })).toBe(open);
  });

  it('trig 參照的牌從公開區移入手牌後，依 state 遮蔽（bots 600 局回報）', () => {
    const pick = picker('brisk');
    const card = pick(filler);
    const s = start({ ruleset: 'brisk', n: 4, hands: [[], [], [], [card]] });
    const t = mkTrig('gained', { seat: 3, card, cards: [card] });
    // 牌目前在座位 3 的手牌（私人）：其他人與觀戰者都看不到
    expect(maskTrig(t, { seat: 0, s }).card).toBeNull();
    expect(maskTrig(t, { seat: null, s }).card).toBeNull();
    // 當事人自己看得到
    expect(maskTrig(t, { seat: 3, s }).card).toBe(card);
    // 牌在公開的棄牌堆時看得到
    s.discard.push(card);
    expect(maskTrig(t, { seat: 0, s }).card).toBe(card);
  });

  it('when 讀 trig.card：面朝下使用時只有 knownBy 中的人會開窗', () => {
    const p = picker('classic');
    const token = p(single('tide'));
    restore = withSkillImpls({
      lockDrawGive: { effect: 'lockDrawGive', todo: false, args: () => [{}], resolve: () => {}, on: ['turnEnd'], optional: true, when: (_v, _seat, t) => t?.card === token },
    });
    const hands = [[p(filler)], [p(filler)], [p(filler)], [p(filler)]];
    const mk = (knownBy: number[]) => {
      const s = start({ ruleset: 'classic', n: 4, chars: [null, 'c16', null, null], hands });
      return exec(s, (t) => {
        push(t, { s: 'main', after: false });
        emit(t, mkTrig('turnEnd', { seat: 0, card: token, knownBy }));
      });
    };
    // 座位 1 是 c16（經典翻開）：trig 不在他的 knownBy 時 when 讀到 null，不開窗
    expect(mk([0]).state.decision?.k).not.toBe('offer');
    // 他在 knownBy 時看得到，可選技能照常出現在窗口
    const seen = mk([1]);
    expect(seen.state.decision?.k).toBe('offer');
    expect(seen.state.decision && 'seats' in seen.state.decision ? seen.state.decision.seats : []).toContain(1);
  });
});

describe('單一遮蔽入口：流程與 decision.then 都經過 sanitizeStep／maskTrig（r4 D\'）', () => {
  /** 一份直接放進流程的合成步驟：隱藏使用的牌、蓋著人物的技能、trigRun／emit／offer 的 trig */
  function synthetic() {
    const p = picker('brisk');
    const token = p(single('tide'));
    const trig = mkTrig('received', { seat: 2, card: token, cards: [token], item: 7, extra: { note: token, order: 1 }, knownBy: [0] });
    const hiddenPlay = { by: 0, src: 'card', effect: 'probe', card: token, as: null, from: 'hand', skill: null, targets: [1], ref: null, cards: [], data: {}, knownBy: [0] } as Act;
    const hiddenSkill: Act = { by: 1, src: 'skill', effect: 'snipeOneIntel', card: null, as: null, from: null, skill: 'c03.b2', targets: [], ref: null, cards: [], data: {} };
    const fx = (impl: string, act: Act): Step => ({ s: 'fx', impl, act, phase: 0, data: null, answer: null, itemId: null, trig: null });
    const steps: Step[] = [fx('card:probe', hiddenPlay), fx('skill:snipeOneIntel', hiddenSkill), { s: 'trigRun', seat: 1, skill: 'c03.b2', trig, cmd: null }, { s: 'emit', trig }, { s: 'offer', trig }];
    const s = start({ ruleset: 'brisk', n: 4, chars: [null, 'c03', null, null], faceUp: [false, false, false, false], hands: [[p(filler)], [p(filler)], [p(filler)], [p(filler)]] });
    const t = structuredClone(s);
    // 合成牌不在牌庫裡（否則牌庫的隱藏事實會和堆疊上的同一張牌衝突）
    t.deck = t.deck.filter((c) => c !== token);
    push(t, ...steps);
    t.stack = [{ id: 9, by: 0, src: 'card', effect: 'probe', card: token, as: null, from: 'hand', skill: null, targets: [1], ref: null, cards: [], data: {}, refItem: null, xmitId: null, voided: false, unvoidable: false, knownBy: [0] }];
    t.decision = { k: 'choose', seat: 0, q: { q: 'option', options: ['a', 'b'], label: 'x' }, then: steps[1]! };
    return { t, token };
  }

  it('其他座位看不到 token 與技能 id；牌的功能種類公開，knownBy 中的人看得到那張牌', () => {
    const { t, token } = synthetic();
    for (const seat of [1, 2, 3]) {
      const js = JSON.stringify(view(t, seatViewer(seat)));
      expect(js, `seat ${seat}`).not.toContain(token);
    }
    for (const seat of [2, 3]) {
      const js = JSON.stringify(view(t, seatViewer(seat)));
      expect(js, `seat ${seat}`).not.toContain('c03.b2');
      expect(js, `seat ${seat}`).not.toContain('snipeOneIntel');
    }
    // 座位 0 知道那張面朝下的牌，但不知道蓋著的人物
    const viewer0 = JSON.stringify(view(t, seatViewer(0)));
    expect(viewer0).toContain(token);
    expect(viewer0).not.toContain('c03.b2');
    expect(viewer0).not.toContain('snipeOneIntel');
    // §11.3：面朝下只遮實體 token；功能種類（effect 與 impl）是公開的，其他人才能用品種相符的牌回應
    for (const seat of [1, 2, 3]) expect(JSON.stringify(view(t, seatViewer(seat))), `seat ${seat}`).toContain('card:probe');
    assertNoLeak(t);
  });

  it('全知者不做任何遮蔽（含 decision.then、stack、offer 的 trig）', () => {
    const { t, token } = synthetic();
    const js = JSON.stringify(view(t, OMNISCIENT));
    expect(js).toContain(token);
    expect(js).toContain('c03.b2');
    expect(js).toContain('snipeOneIntel');
    expect(js).toContain('card:probe');
  });

  it('sanitizeStep 對同一份步驟是冪等的（sampleWorld 沿用遮蔽後步驟）', () => {
    const { t } = synthetic();
    const m = { s: t, seat: 2, full: false };
    for (const st of t.flow) {
      const once = sanitizeStep(structuredClone(st), m);
      expect(sanitizeStep(structuredClone(once), m)).toEqual(once);
    }
  });
});

describe('第五輪：私有手牌與排隊指令不外洩', () => {
  it('when 讀自己的手牌：私有手牌不同也不影響公開決策（第五輪 1）', () => {
    const p = picker('classic');
    const a = p(filler);
    const b = p(filler);
    const fixed = [p(filler), p(filler), p(filler)];
    restore = withSkillImpls({
      lockDrawGive: { effect: 'lockDrawGive', todo: false, args: () => [{}], resolve: () => {}, on: ['turnEnd'], optional: true, when: (v, seat) => v.players[seat]!.hand?.includes(a) ?? false },
    });
    const mk = (own: string) => {
      const s = start({ ruleset: 'classic', n: 4, chars: ['c16', null, null, null], hands: [[own], [fixed[0]!], [fixed[1]!], [fixed[2]!]] });
      return exec(s, (t) => {
        push(t, { s: 'main', after: false });
        emit(t, mkTrig('turnEnd', { seat: 0 }));
      });
    };
    // 手牌張數相同、內容不同：A 的 when 在修正前會成立（開窗），B 不會
    const worldA = mk(a);
    const worldB = mk(b);
    expect(worldA.state.decision?.k).toBe('main');
    expect(worldB.state.decision?.k).toBe('main');
    expect(JSON.stringify(view(worldA.state, SPECTATOR))).toBe(JSON.stringify(view(worldB.state, SPECTATOR)));
  });

  it('排隊中的 trigRun 指令（含支付手牌）只給 owner（第五輪 2）', () => {
    const p = picker('classic');
    const paid = p(filler);
    const s = start({ ruleset: 'classic', n: 4, chars: [null, 'c16', null, null], hands: [[p(filler)], [paid], [p(filler)], [p(filler)]] });
    const t = structuredClone(s);
    const trig = mkTrig('turnEnd', { seat: 1 });
    push(t, { s: 'trigRun', seat: 1, skill: 'c16.k2', trig, cmd: { t: 'skill', skill: 'c16.k2', cards: [paid] } });
    expect(JSON.stringify(view(t, seatViewer(0))), 'seat 0').not.toContain(paid);
    expect(JSON.stringify(view(t, seatViewer(2))), 'seat 2').not.toContain(paid);
    expect(JSON.stringify(view(t, seatViewer(1))), 'owner').toContain(paid);
    expect(JSON.stringify(view(t, OMNISCIENT)), 'omniscient').toContain(paid);
    assertNoLeak(t);
  });

  it('隱藏探口風指定 1 號時，持有挑撥的 2 號可以用它回應（第五輪 3）', () => {
    const cards = withCardImpls({
      probe: {
        effect: 'probe',
        todo: false,
        bindsXmit: false,
        hiddenPlay: (a) => [...a.targets],
        args: (v, seat) => v.players.filter((q) => q.alive && q.seat !== seat).map((q) => ({ targets: [q.seat] })),
        valid: () => true,
        resolve: () => {},
      },
      // 挑撥在 Phase 2a 還是存根；這裡補一個最小實作，驗證 legal 依 effect 找到回應牌
      divert: { effect: 'divert', todo: false, bindsXmit: false, args: () => [{}], valid: () => true, resolve: () => {} },
    });
    restore = () => cards();
    const p = picker('brisk');
    const probe = p(effect('probe'));
    const divert = p(effect('divert'));
    const s = start({ ruleset: 'brisk', n: 4, hands: [[probe], [p(filler)], [divert], [p(filler)]] });
    const r = fogport.apply(s, 0, { t: 'play', card: probe, targets: [1] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // 回應者看得到牌種（probe）但看不到是哪一張，仍可打出 response 相符的挑撥
    expect(view(r.state, seatViewer(2)).stack.at(-1)).toMatchObject({ effect: 'probe', card: null });
    const legal2 = fogport.legal(view(r.state, seatViewer(2)), 2);
    expect(legal2.some((c) => c.t === 'play' && c.card === divert)).toBe(true);
    // 被指定與出牌的人看得到那張牌
    expect(view(r.state, seatViewer(1)).stack.at(-1)).toMatchObject({ effect: 'probe', card: probe });
    assertNoLeak(r.state, r.events);
  });
});
