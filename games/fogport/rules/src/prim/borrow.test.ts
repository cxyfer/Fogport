import { describe, expect, it } from 'vitest';
import { exec, filler, picker, start } from '../fixtures/kit';
import { skillsOf } from '../skillstate';
import { borrowable, borrowSkill, returnBorrowed } from './borrow';

// 原語 9：技能暫借

const ids = (s: Parameters<typeof skillsOf>[0], seat: number) => skillsOf(s, seat).map((r) => r.def.id);

describe('技能暫借', () => {
  it('輕快：只有固定人物的技能（沒有隱／顯切換）才能被借；借用期間出借者失去該技能', () => {
    const pick = picker('brisk');
    const s = start({ ruleset: 'brisk', n: 4, chars: ['c05', 'c07', 'c03', null], faceUp: [true, true, true, false], deckTop: [pick(filler), pick(filler)] });
    expect(borrowable(s, 1, 'c07.b1')).toBe(true);
    expect(borrowable(s, 2, 'c03.b1')).toBe(false); // 狀態技能
    const { state, events } = exec(s, (t, ev) => {
      expect(borrowSkill(t, 0, 1, 'c07.b1', ev)).toBe(true);
      expect(borrowSkill(t, 0, 1, 'c07.b2', ev)).toBe(false); // 一次只能借一個
    });
    expect(events).toContainEqual({ t: 'borrow', seat: 0, from: 1, skill: 'c07.b1' });
    expect(ids(state, 0)).toContain('c07.b1');
    expect(ids(state, 1)).not.toContain('c07.b1');
    expect(ids(state, 1)).toContain('c07.b2');
  });

  it('回合結束歸還；借用期間出借者出局也一樣', () => {
    const pick = picker('brisk');
    const s = start({ ruleset: 'brisk', n: 4, chars: ['c05', 'c07', null, null], faceUp: [true, true, false, false], deckTop: [pick(filler), pick(filler), pick(filler), pick(filler)] });
    const { state } = exec(s, (t, ev) => {
      borrowSkill(t, 0, 1, 'c07.b1', ev);
      t.players[1]!.alive = false;
      t.players[1]!.out = 'eliminated';
      returnBorrowed(t);
    });
    expect(state.players[0]!.borrowed).toBeNull();
    expect(state.players[1]!.lent).toBeNull();
  });

  it('經由 next-turn 步驟自動歸還', () => {
    const pick = picker('classic');
    const s = start({ ruleset: 'classic', n: 4, chars: ['c05', 'c07', null, null], deckTop: [pick(filler), pick(filler), pick(filler), pick(filler)] });
    const { state } = exec(s, (t, ev) => {
      expect(borrowSkill(t, 0, 1, 'c07.k1', ev)).toBe(true);
      t.flow.push({ s: 'next-turn' });
    });
    expect(state.players[0]!.borrowed).toBeNull();
    expect(state.active).toBe(1);
  });
});
