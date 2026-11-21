import { describe, expect, it } from 'vitest';
import { execDraw } from '../flow/turn';
import { exec, picker, start } from '../fixtures/kit';
import { drawAltChosen, hasTurnFlag, setTurnFlag, skipDrawPhase } from './phase';

// 原語 5：回合階段鉤子（階段本身在 flow/turn.ts；這裡測階段內的旗標操作與抽牌階段）

describe('回合階段', () => {
  it('旗標：只加一次；skipDraw 使本回合抽牌階段不抽牌', () => {
    const pick = picker('brisk');
    const s = start({ ruleset: 'brisk', n: 4, deckTop: [pick(), pick()] });
    const { state } = exec(s, (t, ev) => {
      setTurnFlag(t, 0, 'x');
      setTurnFlag(t, 0, 'x');
      expect(t.players[0]!.turnFlags.filter((f) => f === 'x')).toHaveLength(1);
      expect(hasTurnFlag(t.players[0]!, 'x')).toBe(true);
      const n = t.players[0]!.hand.length;
      skipDrawPhase(t, 0);
      execDraw(t, ev);
      expect(t.players[0]!.hand.length).toBe(n);
    });
    expect(state.players[0]!.turnFlags).toContain('skipDraw');
  });

  it('drawAltChosen：讀出本回合選的替代方式；選標準方式就是 null', () => {
    expect(drawAltChosen({ turnFlags: [] })).toBeNull();
    expect(drawAltChosen({ turnFlags: ['drawAlt:std'] })).toBeNull();
    expect(drawAltChosen({ turnFlags: ['drawAlt:four'] })).toBe('four');
  });

  it('回合開始事件：turnStart → 抽牌 → afterDraw 的順序由核心排定', () => {
    const s = start({ ruleset: 'brisk', n: 4 });
    const { state } = exec(s, (t) => {
      t.flow = [{ s: 'turn-start' }];
    });
    expect(state.turn).toBe(2);
  });
});
