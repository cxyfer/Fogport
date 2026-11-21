import { describe, expect, it } from 'vitest';
import { exec, start } from '../fixtures/kit';
import { addFlag, isForcedAccept, isSkipped } from './classic';

// 原語 16：經典專有（壓制關係）。急件（must）與封鎖（skip）的合併規則（D-RULE-13、R-RESP-03/04）

function withXmit(ruleset: 'brisk' | 'classic') {
  const s = structuredClone(start({ ruleset, n: 4 }));
  s.xmit = {
    id: 1, sender: 0, origin: 0, card: s.deck[0]!, mode: 'sealed', dir: 'cw', target: null, faceUp: false, candidate: null, pos: 0,
    delivered: false, returned: false, must: [], skip: [], forcedBy: [], declared: null, diverted: null, resumeAt: null, immune: [], nth: 1,
  };
  return s;
}

describe('壓制關係', () => {
  it('經典：必須收下壓過略過，不論結算順序', () => {
    for (const order of [['skip', 'must'], ['must', 'skip']] as const) {
      const { state } = exec(withXmit('classic'), (t, ev) => {
        for (const f of order) addFlag(t, t.xmit!, 1, f, ev);
      });
      expect(isForcedAccept(state.xmit!, 1)).toBe(true);
      expect(isSkipped(state, state.xmit!, 1)).toBe(false);
      expect(state.xmit!.must).toEqual([1]);
    }
  });

  it('輕快：沒有壓制關係，後結算的覆蓋先結算的', () => {
    const a = exec(withXmit('brisk'), (t, ev) => {
      addFlag(t, t.xmit!, 1, 'must', ev);
      addFlag(t, t.xmit!, 1, 'skip', ev);
    }).state;
    expect(a.xmit!.skip).toEqual([1]);
    expect(a.xmit!.must).toEqual([]);
    expect(isSkipped(a, a.xmit!, 1)).toBe(true);
    const b = exec(withXmit('brisk'), (t, ev) => {
      addFlag(t, t.xmit!, 1, 'skip', ev);
      addFlag(t, t.xmit!, 1, 'must', ev);
    }).state;
    expect(b.xmit!.must).toEqual([1]);
    expect(isSkipped(b, b.xmit!, 1)).toBe(false);
  });

  it('過手視為被急件指定：不能拒收', () => {
    const s = withXmit('classic');
    s.xmit!.forcedBy.push({ seat: 2, by: 1, why: 'consign' });
    expect(isForcedAccept(s.xmit!, 2)).toBe(true);
    expect(isForcedAccept(s.xmit!, 3)).toBe(false);
  });
});
