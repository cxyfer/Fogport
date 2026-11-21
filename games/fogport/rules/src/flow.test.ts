import { seatViewer } from '@platform/game-sdk';
import { describe, expect, it } from 'vitest';
import { act, and, assertNoLeak, effect, exec, filler, hasLegal, offerAll, passAll, picker, respond, sealedCw, single, start, withSkillImpls } from './fixtures/kit';
import { forceEliminate } from './check';
import { burnFromArea } from './prim/burn';
import { loseGame } from './prim/lose';
import type { FEvent, FState } from './types';
import { push } from './util';
import { view } from './view';

// 流程正確性的回歸測試（審查 A1–A6、A9、A11、B11）。技能以 mock 實作驗證核心的時機與管線。

const noop = (effect: string) => ({ effect, todo: false, args: () => [{}], resolve: () => {} }) as never;
const forgeries = (pick: ReturnType<typeof picker>, n: number) => Array.from({ length: n }, () => ({ card: pick(single('forgery')) }));

describe('A1 出局管線不重入', () => {
  it('救援焚毀推入的判定延後到管線結束：另一位同批出局者保留原本的 by，且不會被重複詢問', () => {
    const pick = picker('classic');
    const areas = [[], forgeries(pick, 3), forgeries(pick, 3)];
    const restore = withSkillImpls({
      rescueFemale: {
        effect: 'rescueFemale',
        todo: false,
        args: () => [{}],
        resolve(ctx) {
          const victim = ctx.trig!.seat!;
          burnFromArea(ctx.s, victim, ctx.s.players[victim]!.area[0]!.card, ctx.act.by, ctx.ev, true);
        },
      },
    });
    try {
      const s = start({ ruleset: 'classic', n: 4, chars: [null, null, null, 'c14'], areas });
      let t = exec(s, (x) => push(x, { s: 'check', by: 0, cause: null })).state;
      expect(t.decision).toMatchObject({ k: 'offer', trig: { id: 'beforeElim', seat: 1 }, seats: [3] });
      const ev: FEvent[] = [];
      t = offerAll(t, [[3, { t: 'skill', skill: 'c14.k2' }]], ev);
      // 救了 1 號；2 號還沒出局（焚毀推入的判定被延後），輪到詢問 2 號
      expect(t.players[2]!.alive).toBe(true);
      expect(t.decision).toMatchObject({ k: 'offer', trig: { id: 'beforeElim', seat: 2 } });
      t = offerAll(t, [], ev);
      expect(t.players[1]!.alive).toBe(true);
      expect(t.players[2]!.alive).toBe(false);
      expect(t.elims).toMatchObject([{ seat: 2, by: 0, order: 1 }]);
      expect(t.elims).toHaveLength(1);
      // 2 號只被詢問一次
      const offers = ev.filter((e) => e.t === 'offer');
      expect(offers.length).toBe(1);
    } finally {
      restore();
    }
  });
});

describe('A2 cardUsed 在回應與結算之前', () => {
  it('使用牌之後先開 cardUsed 的詢問，再開回應窗口；巢狀回應時每張牌的 cardUsed 都排在它自己的回應窗口之前', () => {
    const restore = withSkillImpls({ drawTwoReturnOne: noop('drawTwoReturnOne'), coverOnVoidPeek: noop('coverOnVoidPeek') });
    try {
      const pick = picker('classic');
      const lock = pick(effect('lock'));
      const v = pick(effect('void'));
      let s = start({ ruleset: 'classic', n: 4, chars: ['c21', null, null, 'c08'], hands: [[lock], [v]] });
      s = structuredClone(s);
      s.players[3]!.faceUp = true;
      s.players[3]!.charPublic = true;
      s = act(s, 0, { t: 'play', card: lock, targets: [2] });
      // 第一個決策是 lock 的 cardUsed（c21.k1），堆疊上已有 lock，還沒有回應窗口
      expect(s.decision).toMatchObject({ k: 'offer', trig: { id: 'cardUsed', action: 'lock' }, seats: [0] });
      expect(s.stack.map((i) => i.effect)).toEqual(['lock']);
      expect(s.turnLocks).toEqual([]);
      s = offerAll(s, []);
      expect(s.decision).toMatchObject({ k: 'window', point: 'card' });
      // 1 號以作廢回應：作廢的 cardUsed（c08.k2）先於回應作廢的窗口
      const d = s.decision as Extract<FState['decision'], { k: 'window' }>;
      for (const seat of d.seats) if (seat !== 1) s = act(s, seat, { t: 'pass' });
      s = act(s, 1, { t: 'play', card: v });
      expect(s.decision).toMatchObject({ k: 'offer', trig: { id: 'cardUsed', action: 'void' }, seats: [3] });
      expect(s.stack.map((i) => i.effect)).toEqual(['lock', 'void']);
      s = offerAll(s, []);
      expect(s.decision).toMatchObject({ k: 'window', point: 'card' });
      s = passAll(s);
      // 作廢結算，lock 失效
      expect(s.turnLocks).toEqual([]);
      expect(s.stack).toEqual([]);
    } finally {
      restore();
    }
  });
});

describe('A3 手牌變動後的勝利判定', () => {
  it('游離者的手牌任務在抽牌後的安全邊界判定（不會停在出牌階段）', () => {
    const p = picker('brisk');
    const hand = Array.from({ length: 8 }, () => p());
    const s = start({ ruleset: 'brisk', n: 4, chars: ['c18'], factions: ['drifter', 'amber', 'tide', 'amber'], hands: [hand], deckTop: [p(), p()] });
    expect(s.players[0]!.hand).toHaveLength(10);
    expect(s.end).toMatchObject({ reason: 'drifter', winners: [0] });
  });

  it('沒有手牌任務的局不受影響（不會額外判定）', () => {
    const p = picker('brisk');
    const s = start({ ruleset: 'brisk', n: 4, hands: [Array.from({ length: 8 }, () => p())], deckTop: [p(), p()] });
    expect(s.end).toBeNull();
    expect(s.decision?.k).toBe('main');
  });
});

describe('A4 游離者優先', () => {
  it('游離者的宣告使非游離者的額外任務宣告也失效', () => {
    const p = picker('brisk');
    const a = Array.from({ length: 3 }, () => ({ card: p(single('tide')) }));
    const b = Array.from({ length: 6 }, (_, i) => ({ card: p(single(i < 3 ? 'tide' : 'amber')) }));
    const s = start({ ruleset: 'brisk', n: 4, factions: ['amber', 'drifter', 'amber', 'amber'], areas: [a, b], extraMission: ['c04'] });
    const { state, events } = exec(s, (x) => push(x, { s: 'check', by: null, cause: null }));
    expect(state.end?.winners).toEqual([1]);
    expect(events.filter((e) => e.t === 'win-claim')).toEqual(
      expect.arrayContaining([expect.objectContaining({ seat: 0, reason: 'extra', voidedBy: 1 }), expect.objectContaining({ seat: 1, voidedBy: null })]),
    );
  });
});

describe('A5 接收者離場', () => {
  it('已宣告收下的人在接收回應點輸掉遊戲：不能收下，情報繼續傳給下一位', () => {
    const p = picker('classic');
    const x = p(and(sealedCw, single('tide')));
    let s = start({ ruleset: 'classic', n: 4, hands: [[x]], deckTop: [p(filler), p(filler)] });
    s = passAll(act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' }));
    s = act(s, 1, { t: 'accept' });
    expect(s.decision).toMatchObject({ k: 'window', point: 'recv' });
    const { state, events } = exec(s, (t, ev) => void loseGame(t, 1, ev));
    expect(state.players[1]!.out).toBe('lost');
    expect(state.players[1]!.area).toEqual([]);
    expect(events.some((e) => e.t === 'received')).toBe(false);
    // 繼續傳到 2 號（經典：抵達窗口）
    expect(state.xmit).toMatchObject({ card: x, candidate: 2 });
  });

  it('候選者在抵達窗口中離場：不會被問收不收，直接往下傳', () => {
    const p = picker('classic');
    const x = p(and(sealedCw, single('tide')));
    let s = start({ ruleset: 'classic', n: 4, hands: [[x]], deckTop: [p(filler), p(filler)] });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = passAll(s);
    expect(s.decision).toMatchObject({ k: 'receive', seat: 1 });
    // 在抵達窗口（決定之前）離場
    const t = structuredClone(s);
    t.decision = null;
    t.flow.push({ s: 'decide', seat: 1 });
    const { state } = exec(t, (u, ev) => void loseGame(u, 1, ev));
    expect(state.xmit?.candidate).toBe(2);
  });
});

describe('A6 不可回應的牌保留 item', () => {
  it('作廢被修飾成不可回應時仍能作廢最上層的牌（ctx.item 的 refItem 保留）', () => {
    const restore = withSkillImpls({ drawThree: { effect: 'drawThree', todo: false, mods: { unrespondable: (m, a) => a.by === m.owner } } });
    try {
      const p = picker('classic');
      const lock = p(effect('lock'));
      const v = p(effect('void'));
      let s = start({ ruleset: 'classic', n: 4, chars: [null, 'c25'], hands: [[lock], [v]] });
      s = act(s, 0, { t: 'play', card: lock, targets: [2] });
      const ev: FEvent[] = [];
      s = respond(s, [[1, { t: 'play', card: v }]], ev);
      s = passAll(s, ev);
      expect(s.turnLocks).toEqual([]);
      expect(ev.some((e) => e.t === 'fizzle')).toBe(false);
      expect(ev).toContainEqual({ t: 'resolve', item: expect.any(Number), voided: true });
    } finally {
      restore();
    }
  });
});

describe('A9 輸掉遊戲的順序', () => {
  it('行動者輸掉遊戲：清理後判定，並中止本回合（不會停在已輸掉者的出牌階段）', () => {
    const p = picker('classic');
    const area = Array.from({ length: 6 }, () => ({ card: p(single('tide')) }));
    const s = start({ ruleset: 'classic', n: 4, chars: ['c19'], factions: ['amber', 'tide', 'amber', 'tide'], areas: [area] });
    const t = exec(s, (x) => push(x, { s: 'check', by: null, cause: null })).state;
    expect(t.players[0]!.out).toBe('lost');
    expect(t.players[0]!.hand).toEqual([]);
    expect(t.active).not.toBe(0);
    expect(t.decision).not.toMatchObject({ seat: 0 });
  });

  it('輸掉遊戲後只剩一人：先清理（棄手牌）再判最後存活者', () => {
    const p = picker('classic');
    const s = start({ ruleset: 'classic', n: 4, hands: [[], [p(filler)]] });
    const { state } = exec(s, (x, ev) => {
      x.players[2]!.alive = false;
      x.players[3]!.alive = false;
      loseGame(x, 1, ev);
    });
    expect(state.end?.reason).toBe('last');
    expect(state.players[1]!.hand).toEqual([]);
  });
});

describe('A11 完整的宣告', () => {
  it('同隊兩人同時集滿 3 張：兩人各宣告一次', () => {
    const p = picker('brisk');
    const tide3 = () => Array.from({ length: 3 }, () => ({ card: p(single('tide')) }));
    const s = start({ ruleset: 'brisk', n: 4, factions: ['tide', 'amber', 'tide', 'amber'], areas: [tide3(), [], tide3()] });
    const { state, events } = exec(s, (x) => push(x, { s: 'check', by: null, cause: null }));
    expect(events.filter((e) => e.t === 'win-claim').map((e) => (e as { seat: number }).seat)).toEqual([0, 2]);
    expect(state.end).toMatchObject({ reason: 'faction', winners: [0, 2] });
  });

  it('最後存活者也走輸贏管線（送出宣告事件，結束原因是 last）', () => {
    const s = start({ ruleset: 'classic', n: 4 });
    const { state, events } = exec(s, (x) => {
      for (const i of [1, 2, 3]) x.players[i]!.alive = false;
      push(x, { s: 'check', by: null, cause: null });
    });
    expect(events).toContainEqual({ t: 'win-claim', seat: 0, reason: 'last', voidedBy: null });
    expect(state.end).toMatchObject({ reason: 'last', winners: [0] });
  });
});

describe('回合結束只結算一次（B12 的殘留）', () => {
  it('行動者在 turnEnd 觸發中出局：其他座位的回合結束觸發照常執行，且不重送 turnEnd', () => {
    let other = 0;
    const restore = withSkillImpls({
      // c15 的經典修飾技（k2）：以 on 掛上 turnEnd，結算時讓自己出局
      heroicOrder: { effect: 'heroicOrder', todo: false, on: ['turnEnd'], resolve: (ctx) => forceEliminate(ctx.s, [ctx.act.by]) },
      // c19 的經典修飾技（k1）：可選的 turnEnd 掛鉤
      bothGenders: { effect: 'bothGenders', todo: false, on: ['turnEnd'], optional: true, resolve: () => void other++ },
    });
    try {
      const s = start({ ruleset: 'classic', n: 4, chars: ['c15', 'c19'] });
      const first = exec(s, (x) => push(x, { s: 'turn-end' }));
      expect(first.state.decision).toMatchObject({ k: 'offer', trig: { id: 'turnEnd' }, seats: [1] });
      const ev: FEvent[] = [...first.events];
      const t = offerAll(first.state, [[1, { t: 'skill', skill: 'c19.k1' }]], ev);
      expect(t.players[0]!.alive).toBe(false);
      expect(other).toBe(1);
      // turnEnd 只送一次
      expect(ev.filter((e) => e.t === 'offer' && (e as { trig: string }).trig === 'turnEnd')).toHaveLength(1);
      expect(t.decision).toMatchObject({ k: 'main', seat: 1 });
    } finally {
      restore();
    }
  });
});

describe('B11 時間點編號', () => {
  it('不可回應的回應結算後重開窗口沿用同一個時間點；放上堆疊的回應開新的時間點', () => {
    const restore = withSkillImpls({ drawThree: { effect: 'drawThree', todo: false, mods: { unrespondable: (m, a) => a.by === m.owner } } });
    try {
      const p = picker('classic');
      const lock = p(effect('lock'));
      const v1 = p(effect('void'));
      const v2 = p(effect('void'));
      // 1 號（c25）的牌不可回應；2 號的作廢正常放上堆疊
      const s0 = start({ ruleset: 'classic', n: 4, chars: [null, 'c25'], hands: [[lock], [v1], [v2]] });
      const s = act(s0, 0, { t: 'play', card: lock, targets: [3] });
      const seq = (x: FState) => (x.decision as { seq: number }).seq;
      const first = seq(s);
      expect(s.point?.seq).toBe(first);
      // 1 號的作廢不可回應：直接結算後重開的窗口是同一個時間點
      const fromDirect = (() => {
        const t = structuredClone(s);
        const d = t.decision as Extract<FState['decision'], { k: 'window' }>;
        let u = t;
        for (const seat of d.seats) if (seat !== 1) u = act(u, seat, { t: 'pass' });
        return act(u, 1, { t: 'play', card: v1 });
      })();
      expect(fromDirect.decision).toMatchObject({ k: 'window', seq: first });
      const fromStacked = (() => {
        const t = structuredClone(s);
        const d = t.decision as Extract<FState['decision'], { k: 'window' }>;
        let u = t;
        for (const seat of d.seats) if (seat !== 2) u = act(u, seat, { t: 'pass' });
        return act(u, 2, { t: 'play', card: v2 });
      })();
      expect(fromStacked.decision?.k).toBe('window');
      expect(seq(fromStacked)).not.toBe(first);
    } finally {
      restore();
    }
  });

  it('legal：同一時間點已用過的 perPoint 技能不列出；換一個時間點就可以再用', () => {
    const restore = withSkillImpls({ assassinForgery: noop('assassinForgery') });
    try {
      const p = picker('brisk');
      const x = p(and(sealedCw, single('tide')));
      let s = start({ ruleset: 'brisk', n: 4, chars: [null, 'c20'], hands: [[x]], deckTop: [p(filler), p(filler)] });
      // c20.b1 的開局雇主選擇
      if (s.decision?.k === 'setup') s = act(s, s.decision.seat, { t: 'choose', pick: [0] });
      s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
      expect(s.decision?.k).toBe('window');
      const w = s.decision as Extract<FState['decision'], { k: 'window' }>;
      expect(hasLegal(s, 1, { t: 'skill', skill: 'c20.b2' })).toBe(true);
      const used = structuredClone(s);
      used.players[1]!.pointUses.push({ skill: 'c20.b2', seq: w.seq });
      expect(hasLegal(used, 1, { t: 'skill', skill: 'c20.b2' })).toBe(false);
      const other = structuredClone(used);
      (other.decision as { seq: number }).seq = w.seq + 100;
      expect(hasLegal(other, 1, { t: 'skill', skill: 'c20.b2' })).toBe(true);
      // 時間點編號是公開資訊
      expect(view(s, seatViewer(2)).decision).toMatchObject({ k: 'window', seq: w.seq });
      assertNoLeak(s);
    } finally {
      restore();
    }
  });
});
