import { CHARACTERS, characterDef, missionOf, type RulesetKey } from '@fogport/content';
import { describe, expect, it } from 'vitest';
import { exec, picker } from '../fixtures/kit';
import type { FState } from '../types';
import { push } from '../util';
import { missionClaimReason } from './index';
import { base, factionClaimer, meet } from './testkit';

// 每個人物在每個規則組的機密任務各有一個 fixture 判定測試（內容 25 人；c21 經典沒有任務）。
// 一般任務把狀態佈置成成立後用 missionClaimReason 判定；genderWins／winDenied 走輸贏管線。

const check = (s: FState): FState => exec(s, (t) => push(t, { s: 'check', by: null, cause: null })).state;

const CASES = CHARACTERS.flatMap((c) =>
  (['brisk', 'classic'] as const).flatMap((ruleset) => {
    const def = missionOf(c, ruleset);
    return def ? [{ ruleset, def }] : [];
  }),
);

describe('每個機密任務的 fixture 判定', () => {
  it('內容共有 49 個非 null 任務（25 輕快＋24 經典；c21 經典沒有）', () => {
    expect(CASES).toHaveLength(49);
    expect(missionOf(characterDef('c21'), 'classic')).toBeNull();
  });

  for (const { ruleset, def } of CASES) {
    it(`${def.id}（${def.spec.type}）`, () => {
      const char = def.id.split('.')[0]!;
      if (def.spec.type === 'genderWins') {
        // 依任務要求的性別挑一位宣告組織勝利的座位（1 號女性、3 號男性）
        const claimant = def.spec.gender === 'female' ? 1 : 3;
        const { s: played } = factionClaimer(ruleset as RulesetKey, [char, null, null, null], claimant);
        const state = check(played);
        expect(state.end!.winners).toContain(0);
        expect(missionClaimReason(base(ruleset as RulesetKey, [char, null, null, null]), 0)).toBeNull();
        return;
      }
      if (def.spec.type === 'winDenied') {
        const { s: played } = factionClaimer(ruleset as RulesetKey, [char, null, null, null], 1);
        const state = check(played);
        expect(state.end).toMatchObject({ reason: 'drifter', winners: [0] });
        expect(missionClaimReason(base(ruleset as RulesetKey, [char, null, null, null]), 0)).toBeNull();
        return;
      }
      const pick = picker(ruleset as RulesetKey);
      const s = base(ruleset as RulesetKey, [char, null, null, null]);
      meet(s, 0, def.spec, pick);
      expect(missionClaimReason(s, 0)).toBe(def.spec.type === 'borrowed' ? 'extra' : 'drifter');
      // 同一個人物、沒有佈置的預設局面不成立
      expect(missionClaimReason(base(ruleset as RulesetKey, [char, null, null, null]), 0)).toBeNull();
    });
  }
});
