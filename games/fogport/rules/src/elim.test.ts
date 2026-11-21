import { describe, expect, it } from 'vitest';
import { exec, filler, isForgery, offerAll, picker, single, start, withSkillImpls } from './fixtures/kit';
import { forceEliminate, runCheck } from './check';
import { missionClaimReason } from './missions';
import { burnFromArea } from './prim/burn';
import { markRescued } from './prim/rescue';
import type { FEvent } from './types';
import { push } from './util';

// 出局管線的強制出局、救援紀錄與「先判勝利」（B12）。技能以 mock 實作驗證管線行為。

const forgeries = (pick: ReturnType<typeof picker>, n: number) => Array.from({ length: n }, () => ({ card: pick(single('forgery')) }));

describe('強制出局（c09.b2「否則出局」）', () => {
  it('不看偽報張數：直接進出局管線，出局紀錄的 by 是 null', () => {
    const s = start({ ruleset: 'brisk', n: 4 });
    const { state, events } = exec(s, (t) => forceEliminate(t, [2]));
    expect(state.players[2]!.alive).toBe(false);
    expect(state.players[2]!.out).toBe('eliminated');
    expect(state.elims).toMatchObject([{ seat: 2, by: null, order: 1, rescued: false }]);
    expect(events).toContainEqual(expect.objectContaining({ t: 'eliminated', seat: 2, by: null, order: 1 }));
  });

  it('與自然出局同一批時共用 order，並依座位順序寫入（不看傳入順序）', () => {
    const pick = picker('brisk');
    const s = start({ ruleset: 'brisk', n: 4, areas: [[], [], forgeries(pick, 3)] });
    const { state } = exec(s, (t) => forceEliminate(t, [3, 1]));
    expect(state.elims.map((e) => [e.seat, e.order, e.by])).toEqual([
      [1, 1, null],
      [2, 1, null],
      [3, 1, null],
    ]);
    expect(state.elims).toHaveLength(3);
    // 只有強制出局時也照座位順序
    const s2 = start({ ruleset: 'brisk', n: 4 });
    const { state: t2 } = exec(s2, (t) => forceEliminate(t, [2, 1]));
    expect(t2.elims.map((e) => e.seat)).toEqual([1, 2]);
  });
});

describe('救援紀錄（B12）', () => {
  it('markRescued：同一回合同一座位只記一次，送出公開的 rescued 事件', () => {
    const s = start({ ruleset: 'classic', n: 4 });
    const ev: FEvent[] = [];
    expect(markRescued(s, 1, 0, ev)).toBe(true);
    expect(markRescued(s, 1, 2, ev)).toBe(false);
    expect(s.rescues).toEqual([{ seat: 1, by: 0, turn: 1 }]);
    expect(ev).toEqual([{ t: 'rescued', seat: 1, by: 0 }]);
  });

  it('管線中焚毀偽報讓座位脫離出局條件：自動記下救援（by＝null），出局流程不再問他', () => {
    const pick = picker('classic');
    const restore = withSkillImpls({
      rescueFemale: {
        effect: 'rescueFemale',
        todo: false,
        args: () => [{}],
        resolve(ctx) {
          // 不呼叫 markRescued：由管線自動補記
          const victim = ctx.trig!.seat!;
          burnFromArea(ctx.s, victim, ctx.s.players[victim]!.area[0]!.card, ctx.act.by, ctx.ev, true);
        },
      },
    });
    try {
      const s = start({ ruleset: 'classic', n: 4, chars: [null, null, null, 'c14'], areas: [[], forgeries(pick, 3)] });
      let t = exec(s, (x) => push(x, { s: 'check', by: 0, cause: null })).state;
      expect(t.decision).toMatchObject({ k: 'offer', trig: { id: 'beforeElim', seat: 1 }, seats: [3] });
      const ev: FEvent[] = [];
      t = offerAll(t, [[3, { t: 'skill', skill: 'c14.k2' }]], ev);
      expect(t.players[1]!.alive).toBe(true);
      expect(t.elims).toEqual([]);
      expect(t.rescues).toEqual([{ seat: 1, by: null, turn: 1 }]);
      expect(ev).toContainEqual({ t: 'rescued', seat: 1, by: null });
    } finally {
      restore();
    }
  });

  it('技能自己記下救援者時不重複：markRescued 帶 by，管線沿用', () => {
    const pick = picker('classic');
    const restore = withSkillImpls({
      rescueFemale: {
        effect: 'rescueFemale',
        todo: false,
        args: () => [{}],
        resolve(ctx) {
          const victim = ctx.trig!.seat!;
          markRescued(ctx.s, victim, ctx.act.by, ctx.ev);
          burnFromArea(ctx.s, victim, ctx.s.players[victim]!.area[0]!.card, ctx.act.by, ctx.ev, true);
        },
      },
    });
    try {
      const s = start({ ruleset: 'classic', n: 4, chars: [null, null, null, 'c14'], areas: [[], forgeries(pick, 3)] });
      let t = exec(s, (x) => push(x, { s: 'check', by: 0, cause: null })).state;
      t = offerAll(t, [[3, { t: 'skill', skill: 'c14.k2' }]]);
      expect(t.rescues).toEqual([{ seat: 1, by: 3, turn: 1 }]);
    } finally {
      restore();
    }
  });

  it('被救援過的人之後出局：出局紀錄的 rescued 為 true；rescueInvalidates 的任務不成立', () => {
    // 座位 0：c19（經典任務＝最先出局或一方全滅；被救援則不成立），游離者
    const s = start({ ruleset: 'classic', n: 4, chars: ['c19'], factions: ['drifter', 'tide', 'amber', 'tide'] });
    const rescued = structuredClone(s);
    rescued.rescues.push({ seat: 0, by: 2, turn: 1 });
    // 沒有被救援：座位 0 最先出局 → 任務成立
    const plain = exec(s, (t) => forceEliminate(t, [0])).state;
    expect(plain.elims).toMatchObject([{ seat: 0, order: 1, rescued: false }]);
    expect(missionClaimReason(plain, 0)).toBe('drifter');
    // 被救援過：任務不成立，出局紀錄標記 rescued
    const after = exec(rescued, (t) => forceEliminate(t, [0])).state;
    expect(after.elims).toMatchObject([{ seat: 0, order: 1, rescued: true }]);
    expect(missionClaimReason(after, 0)).toBeNull();
  });
});

describe('中止回合仍送 turnEnd（B12）', () => {
  it('行動者出局而中止回合時，其他座位的回合結束觸發照常詢問', () => {
    // c19 的經典修飾技（k1）以 impl.on 掛上 turnEnd
    const restore = withSkillImpls({ bothGenders: { effect: 'bothGenders', todo: false, on: ['turnEnd'], optional: true, resolve: () => {} } });
    try {
      const s = start({ ruleset: 'classic', n: 4, chars: [null, 'c19'] });
      const { state } = exec(s, (t) => forceEliminate(t, [0]));
      expect(state.players[0]!.alive).toBe(false);
      expect(state.decision).toMatchObject({ k: 'offer', trig: { id: 'turnEnd', seat: 0 }, seats: [1] });
      expect(state.active).toBe(0); // 還沒有換人：turnEnd 先結算，之後才 next-turn
    } finally {
      restore();
    }
  });
});

describe('先判勝利、最後才判出局（c15.k2，B12）', () => {
  it('同批出局者帶 winBeforeElim 且有宣告時，先走輸贏管線（沒有出局紀錄）', () => {
    const pick = picker('classic');
    const restore = withSkillImpls({ heroicOrder: { effect: 'heroicOrder', todo: false, mods: { winBeforeElim: () => true } } });
    try {
      const area = [...Array.from({ length: 3 }, () => ({ card: pick(single('tide')) })), ...forgeries(pick, 3)];
      const s = start({ ruleset: 'classic', n: 4, chars: ['c15'], factions: ['tide', 'tide', 'amber', 'amber'], areas: [area] });
      const { state } = exec(s, (t) => push(t, { s: 'check', by: null, cause: null }));
      expect(state.end).toMatchObject({ reason: 'faction', winners: [0, 1] });
      expect(state.elims).toEqual([]);
      // 對照：沒有這個掛鉤時先判出局
      const control = withSkillImpls({ heroicOrder: { effect: 'heroicOrder', todo: false } });
      try {
        const s2 = start({ ruleset: 'classic', n: 4, chars: ['c15'], factions: ['tide', 'tide', 'amber', 'amber'], areas: [area] });
        const { state: c } = exec(s2, (t) => push(t, { s: 'check', by: null, cause: null }));
        expect(c.elims).toMatchObject([{ seat: 0 }]);
        // 先出局：宣告者已死、隊伍沒有其他達成者，對局繼續
        expect(c.end).toBeNull();
      } finally {
        control();
      }
    } finally {
      restore();
    }
  });
});

describe('巢狀出局：中止回合時保留外層清理（D-RULE-07）', () => {
  it('出局觸發又讓行動者出局：外層已出局座位的手牌與情報區仍被清掉', () => {
    // 座位 1（c16，翻開）出局時強制讓行動者（座位 0）出局：巢狀管線先跑，abort-turn 不能把外層的 cleanup 丟掉
    const restore = withSkillImpls({
      lockOutOfTurn: {
        effect: 'lockOutOfTurn',
        todo: false,
        on: ['eliminated'],
        relation: () => true,
        args: () => [{}],
        resolve(ctx) {
          if (ctx.phase === 0) forceEliminate(ctx.s, [0]);
        },
      },
    });
    try {
      const pick = picker('classic');
      const hand1 = pick(filler);
      const area1 = pick(single('tide'));
      const hand0 = pick(filler);
      const s = start({ ruleset: 'classic', n: 4, chars: [null, 'c16', null, null], hands: [[hand0], [hand1], [], []], areas: [[], [{ card: area1 }], [], []] });
      const { state } = exec(s, (t) => forceEliminate(t, [1]));
      expect(state.players[1]!.alive).toBe(false);
      expect(state.players[0]!.alive).toBe(false);
      // 外層（座位 1）的 cleanup 沒有被巢狀 abort-turn 蓋掉
      expect(state.players[1]!.hand).toEqual([]);
      expect(state.players[1]!.area).toEqual([]);
      expect(state.discard).toEqual(expect.arrayContaining([hand1, area1]));
      // 內層（行動者）的 cleanup 照常
      expect(state.players[0]!.hand).toEqual([]);
      expect(state.discard).toContain(hand0);
    } finally {
      restore();
    }
  });
});

describe('第五輪：巢狀出局保留外層全部待辦（第五輪 4）', () => {
  it('多人同時出局、出局觸發再出局：外層其他人的出局與清理照常完成', () => {
    let turnEndHands: number[] | null = null;
    const restore = withSkillImpls({
      // 座位 1（c16，翻開）的修飾器掛鉤：第一次有人出局時，讓行動者（座位 0）也出局
      lockOutOfTurn: {
        effect: 'lockOutOfTurn',
        todo: false,
        on: ['eliminated'],
        relation: () => true,
        args: () => [{}],
        resolve(ctx) {
          if (ctx.phase === 0 && ctx.s.players[0]!.alive) forceEliminate(ctx.s, [0]);
        },
      },
      // turnEnd 時記錄大家的手牌數：清理必須先跑完
      winWithFemale: {
        effect: 'winWithFemale',
        todo: false,
        on: ['turnEnd'],
        resolve(ctx) {
          turnEndHands = ctx.s.players.map((p) => p.hand.length);
        },
      },
    });
    try {
      const pick = picker('classic');
      const f = () => pick(isForgery);
      // 手牌用不是偽報的填充牌，避免與情報區重複
      const plain = () => pick((c) => filler(c) && !isForgery(c));
      const hand0 = plain();
      const hand2 = plain();
      const hand3 = plain();
      // 座位 2、3 都集滿 3 張偽報；座位 1 的出局掛鉤再讓行動者 0 出局（巢狀管線 → abort-turn）
      const s = start({
        ruleset: 'classic',
        n: 5,
        chars: [null, 'c16', null, null, null],
        hands: [[hand0], [plain()], [hand2], [hand3], []],
        areas: [[], [], [{ card: f() }, { card: f() }, { card: f() }], [{ card: f() }, { card: f() }, { card: f() }], []],
      });
      const { state, events } = exec(s, (t, ev) => runCheck(t, null, null, ev));
      const eliminated = events.filter((e) => e.t === 'eliminated').map((e) => (e as { seat: number }).seat);
      expect(eliminated).toEqual(expect.arrayContaining([0, 2, 3]));
      expect(state.players[0]!.alive).toBe(false);
      expect(state.players[2]!.alive).toBe(false);
      expect(state.players[3]!.alive).toBe(false);
      // 外層兩個座位的清理都跑了（手牌與經典的情報區）
      for (const seat of [2, 3]) {
        expect(state.players[seat]!.hand, `seat ${seat} hand`).toEqual([]);
        expect(state.players[seat]!.area, `seat ${seat} area`).toEqual([]);
      }
      expect(state.discard).toEqual(expect.arrayContaining([hand2, hand3]));
      expect(state.players[0]!.hand).toEqual([]);
      expect(state.discard).toContain(hand0);
      // turnEnd 在清理之後：屆時 0、2、3 的手牌都已經空了
      expect(turnEndHands).not.toBeNull();
      expect(turnEndHands![0]).toBe(0);
      expect(turnEndHands![2]).toBe(0);
      expect(turnEndHands![3]).toBe(0);
    } finally {
      restore();
    }
  });

  it('外層出局已排入的訂閱者在巢狀出局中止回合後仍會執行（Sol 第 5 輪）', () => {
    const seen: Array<[string, number | null]> = [];
    const restore = withSkillImpls({
      // 座位 1（c19）的出局掛鉤：座位 2 出局時讓行動者（座位 0）也出局
      bothGenders: {
        effect: 'bothGenders',
        todo: false,
        on: ['eliminated'],
        relation: () => true,
        resolve(ctx) {
          const trigSeat = ctx.trig!.seat;
          seen.push(['killer', trigSeat]);
          if (trigSeat === 2) forceEliminate(ctx.s, [0]);
        },
      },
      // 座位 3（c16）的出局觀察者：外層與巢狀兩次都要被通知
      lockOutOfTurn: {
        effect: 'lockOutOfTurn',
        todo: false,
        on: ['eliminated'],
        relation: () => true,
        resolve(ctx) {
          seen.push(['observer', ctx.trig!.seat]);
        },
      },
    });
    try {
      const pick = picker('classic');
      const s = start({
        ruleset: 'classic',
        n: 5,
        chars: [null, 'c19', null, 'c16', null],
        hands: [[], [], [pick(filler)], [], []],
        factions: ['amber', 'tide', 'amber', 'tide', 'amber'],
      });
      const { state, events } = exec(s, (t) => forceEliminate(t, [2]));
      // 外層（座位 2）與巢狀（座位 0）的出局都成立
      expect(events.filter((e) => e.t === 'eliminated').map((e) => (e as { seat: number }).seat)).toEqual(expect.arrayContaining([0, 2]));
      // 中止回合不能把外層出局已排入的訂閱丟掉
      expect(seen).toEqual(expect.arrayContaining([['observer', 2], ['observer', 0]]));
      // 外層出局者的清理照常完成
      expect(state.players[2]!.hand).toEqual([]);
    } finally {
      restore();
    }
  });
});
