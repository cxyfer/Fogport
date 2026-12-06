import { SPECTATOR, canonical, seatViewer } from '@platform/game-sdk';
import { afterEach, describe, expect, it } from 'vitest';
import { act, eventsOf, exec, offerAll, start, withSkillImpls } from './fixtures/kit';
import { mkTrig } from './events';
import { push } from './util';
import { fogport } from './module';
import { SKILL_IMPLS } from './skills/index';
import type { SkillImpl } from './registry';
import type { FState } from './types';
import { view } from './view';

// 事件匯流排與 offer 詢問窗口（ENGINE_DESIGN §1.3、§1.4、§7.3）。
// 用 withSkillImpls 暫時替換技能實作，驗證核心的訂閱、排序與窗口，不依賴批次實作。

let restore: () => void = () => {};
afterEach(() => restore());

const log: string[] = [];
const logger = (effect: SkillImpl['effect'], extra: Partial<SkillImpl> = {}): SkillImpl => ({
  effect,
  todo: false,
  args: () => [{}],
  resolve: (ctx) => void log.push(`${ctx.act.skill}@${ctx.act.by}`),
  ...extra,
});
const orig = (effect: SkillImpl['effect']) => SKILL_IMPLS[effect]!;

describe('emit：同時觸發的結算順序（A4：回合玩家的下一位起、回合玩家最後）', () => {
  it('強制觸發直接依座位順序結算，不開 offer', () => {
    log.length = 0;
    restore = withSkillImpls({ rivalForgeryDraw: logger('rivalForgeryDraw'), employerBond: logger('employerBond'), secretMission: logger('secretMission') });
    const chars = ['c14', 'c20', 'c21', null];
    const a = start({ ruleset: 'brisk', n: 4, chars, faceUp: [true, true, true, false] });
    expect(a.decision?.k).toBe('main');
    // gameStart：回合玩家 0 → 順序是 1、2、3、0
    expect(log).toEqual(['c20.b1@1', 'c21.b2@2', 'c14.b1@0']);
    log.length = 0;
    start({ ruleset: 'brisk', n: 4, chars, faceUp: [true, true, true, false], first: 2 });
    // 回合玩家 2 → 順序是 3、0、1、2
    expect(log).toEqual(['c14.b1@0', 'c20.b1@1', 'c21.b2@2']);
  });

  it('可選與強制觸發在 offer 關閉時合併，依座位順序一起結算；不發動就只剩強制的', () => {
    log.length = 0;
    restore = withSkillImpls({
      tacticalDraw: logger('tacticalDraw'),
      employerBond: logger('employerBond', { on: ['turnStart'] }),
    });
    const s0 = start({ ruleset: 'brisk', n: 4, chars: ['c24', 'c20', null, null], faceUp: [false, true, false, false] });
    // 座位 0（蓋著）在自己的回合開始時被詢問；座位 1 的強制觸發不需要詢問
    expect(s0.decision).toMatchObject({ k: 'offer', seats: [0], trig: { id: 'turnStart' } });
    expect(log).toEqual([]);
    const s1 = offerAll(s0, [[0, { t: 'skill', skill: 'c24.b2' }]]);
    expect(log).toEqual(['c20.b1@1', 'c24.b2@0']);
    expect(s1.players[0]!.faceUp).toBe(true); // 蓋著的人物發動後翻開，公開
    log.length = 0;
    offerAll(s0, []);
    expect(log).toEqual(['c20.b1@1']);
  });

  it('offer 窗口：提交只有本人看得到；全員提交或略過後才結算；pending 對外是 respond', () => {
    log.length = 0;
    restore = withSkillImpls({
      drawOnGain: { ...orig('drawOnGain'), on: ['turnStart'], resolve: (ctx) => void log.push(`${ctx.act.skill}@${ctx.act.by}`) },
      refillWhenEmpty: { ...orig('refillWhenEmpty'), on: ['turnStart'], valid: () => true, resolve: (ctx) => void log.push(`${ctx.act.skill}@${ctx.act.by}`) },
    });
    let s = start({ ruleset: 'classic', n: 4, chars: [null, 'c12', 'c24', null] });
    expect(s.decision).toMatchObject({ k: 'offer', seats: [1, 2] });
    expect(fogport.pending(s)).toEqual([
      { seat: 1, kind: 'respond', window: 'response', windowId: expect.any(String), timeoutClass: 'response' },
      { seat: 2, kind: 'respond', window: 'response', windowId: expect.any(String), timeoutClass: 'response' },
    ]);
    s = act(s, 1, { t: 'skill', skill: 'c12.k2' });
    expect(view(s, seatViewer(1)).decision).toMatchObject({ k: 'offer', mine: { t: 'skill', skill: 'c12.k2' } });
    expect(view(s, seatViewer(2)).decision).toMatchObject({ k: 'offer', mine: null });
    expect(view(s, SPECTATOR).decision).toMatchObject({ mine: null });
    expect(fogport.pending(s).map((p) => p.seat)).toEqual([2]);
    expect(log).toEqual([]);
    s = act(s, 2, { t: 'pass' });
    expect(log).toEqual(['c12.k2@1']);
    expect(eventsOf(s).map((e) => e.t)).toContain('offer-closed');
  });
});

describe('offer 不可區分性（核心）：蓋著的座位被詢問，與他是不是有該觸發無關', () => {
  it('把蓋著座位的人物換成沒有該觸發的人物，其他 viewer 的 view、pending 與事件完全相同', () => {
    restore = withSkillImpls({ tacticalDraw: logger('tacticalDraw') });
    log.length = 0;
    const mk = (c: string) => start({ ruleset: 'brisk', n: 4, chars: [c, null, null, null], faceUp: [false, false, false, false] });
    const a = mk('c24'); // 擁有蓋著時可用、回合開始的主動技能
    const b = mk('c03'); // 沒有任何對應的觸發
    for (const s of [a, b]) expect(s.decision).toMatchObject({ k: 'offer', seats: [0] });
    const viewers = [seatViewer(1), seatViewer(2), seatViewer(3), SPECTATOR];
    for (const v of viewers) expect(canonical(view(a, v))).toBe(canonical(view(b, v)));
    expect(canonical(fogport.pending(a))).toBe(canonical(fogport.pending(b)));
    for (const seat of [1, 2, 3]) expect(fogport.legal(view(a, seatViewer(seat)), seat)).toEqual(fogport.legal(view(b, seatViewer(seat)), seat));
    // 本人的 legal 不同：只有 c24 能發動
    expect(fogport.legal(view(a, seatViewer(0)), 0)).toContainEqual({ t: 'skill', skill: 'c24.b2' });
    expect(fogport.legal(view(b, seatViewer(0)), 0)).toEqual([{ t: 'pass' }]);
    // 本人略過之後，事件經過 redact 也相同
    const next = (s: FState) => {
      const r = fogport.apply(s, 0, { t: 'pass' });
      if (!r.ok) throw new Error(r.code);
      return r;
    };
    const ra = next(a);
    const rb = next(b);
    for (const v of viewers) {
      expect(canonical(ra.events.map((e) => fogport.redact(e, v)))).toBe(canonical(rb.events.map((e) => fogport.redact(e, v))));
      expect(canonical(view(ra.state, v))).toBe(canonical(view(rb.state, v)));
    }
  });

  it('翻開的座位被詢問是公開事實（他只列在自己真的有可用技能時）', () => {
    restore = withSkillImpls({ tacticalDraw: logger('tacticalDraw') });
    const open = start({ ruleset: 'brisk', n: 4, chars: ['c24', null, null, null], faceUp: [true, false, false, false], hands: [['c000'], ['c001'], ['c002'], ['c003']] });
    // c24.b2 是「蓋著時可用」的技能：翻開時不可用，所以不會被詢問
    expect(open.decision?.k).toBe('main');
  });
});

describe('技能結算前的重新檢查', () => {
  it('trigRun 開始結算時重新檢查擁有者與技能狀態：不符合就 fizzle，不執行效果也不記次數', () => {
    log.length = 0;
    restore = withSkillImpls({ drawOnGain: { ...orig('drawOnGain'), resolve: (ctx) => void log.push(`${ctx.act.skill}`) } });
    const s0 = start({ ruleset: 'classic', n: 4, chars: [null, 'c12', null, null], hands: [['c100'], ['c101'], ['c102'], ['c103']] });
    const trig = mkTrig('gained', { seat: 1, card: 'c104', cards: ['c104'] });
    trig.seq = 99;
    const run = (f: (t: FState) => void) =>
      exec(s0, (t) => {
        f(t);
        push(t, { s: 'trigRun', seat: 1, skill: 'c12.k2', trig, cmd: { t: 'skill', skill: 'c12.k2' } });
      });
    const ok = run(() => {});
    expect(log).toEqual(['c12.k2']);
    expect(ok.events).toContainEqual({ t: 'trigger', seat: 1, skill: 'c12.k2', trig: 'gained' });
    log.length = 0;
    const covered = run((t) => void (t.players[1]!.faceUp = false));
    expect(log).toEqual([]);
    expect(covered.events).toContainEqual({ t: 'fizzle', item: null, skill: 'c12.k2', reason: 'cond' });
    const dead = run((t) => void (t.players[1]!.alive = false));
    expect(log).toEqual([]);
    expect(dead.events.some((e) => e.t === 'fizzle')).toBe(true);
  });
});
