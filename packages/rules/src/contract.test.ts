import {
  SDK_VERSION,
  SPECTATOR,
  achievementProblems,
  resumeLevelOf,
  resumeProblems,
  rulesetProblems,
  seatViewer,
  statProblems,
  stateHash,
  type SeatInit,
} from '@platform/game-sdk';
import { seedBytes } from '@platform/game-sdk/testing';
import { describe, expect, it } from 'vitest';
import { buildOutcome } from './check';
import { and, picker, single, start } from './fixtures/kit';
import { ACHIEVEMENTS, PLAYER_FIELDS, QUICK_PHRASES, STAT_KEYS, fogport } from './index';

describe('SDK v6 契約檢查', () => {
  it('宣告格式版本、玩家欄位、統計鍵、成就、續玩層級、快捷短語與規則組皆合法', () => {
    expect(SDK_VERSION).toBe(6);
    expect(fogport.id).toBe('fogport');
    expect(fogport.playerFields).toEqual(PLAYER_FIELDS);
    expect(fogport.statKeys).toEqual(STAT_KEYS);
    expect(fogport.achievements).toEqual(ACHIEVEMENTS);
    expect(fogport.achievements).toHaveLength(5);
    expect(fogport.quickPhrases).toEqual(QUICK_PHRASES);
    expect(achievementProblems(fogport.achievements, fogport.statKeys)).toEqual([]);
    expect(resumeLevelOf(fogport)).toBe('suspend');
    expect(resumeProblems(fogport.resume)).toEqual([]);
    for (const r of fogport.rulesets) {
      expect(rulesetProblems(r)).toEqual([]);
    }
  });

  it('setup 讀取 SeatInit.attributes.gender，過濾未知值並保持確定性（SDK-01a、SDK-06a）', () => {
    const seats: SeatInit[] = [
      { attributes: { gender: 'male' } },
      { attributes: { gender: 'female' } },
      { attributes: {} },
      { attributes: { gender: 'other' } },
    ];
    const altSeats: SeatInit[] = [
      { attributes: { gender: 'female' } },
      { attributes: { gender: 'male' } },
      { attributes: {} },
      { attributes: {} },
    ];
    const seed = seedBytes(42);

    for (const r of fogport.rulesets) {
      const a = fogport.setup(r.id, {}, 4, seed, seats);
      const b = fogport.setup(r.id, {}, 4, seed, seats);
      const omitted = fogport.setup(r.id, {}, 4, seed);
      const alt = fogport.setup(r.id, {}, 4, seed, altSeats);

      expect(a.players.map((p) => p.gender)).toEqual(['male', 'female', null, null]);
      expect(fogport.view(a, SPECTATOR).players.map((p) => p.gender)).toEqual(['male', 'female', null, null]);
      expect(fogport.view(a, seatViewer(0)).players.map((p) => p.gender)).toEqual(['male', 'female', null, null]);
      expect(omitted.players.map((p) => p.gender)).toEqual([null, null, null, null]);

      // 同 seed、同 seats 必得相同狀態；僅改性別快照不應影響亂數序列與發牌
      expect(stateHash(a)).toBe(stateHash(b));
      expect(alt.players.map((p) => p.gender)).toEqual(['female', 'male', null, null]);
      expect(alt.rng).toEqual(a.rng);
      expect(alt.deck).toEqual(a.deck);
      expect(alt.players.map((p) => p.identity)).toEqual(a.players.map((p) => p.identity));
      expect(alt.players.map((p) => p.hand)).toEqual(a.players.map((p) => p.hand));
    }
  });

  it('終局 outcome.stats 只含已宣告的統計鍵且通過 statProblems（SDK-07、SDK-07a）', () => {
    for (const ruleset of ['brisk', 'classic'] as const) {
      const rulesetId = `fogport/${ruleset}@1`;
      let s = fogport.setup(rulesetId, {}, 4, seedBytes(ruleset === 'brisk' ? 7 : 13), [
        { attributes: { gender: 'male' } },
        { attributes: { gender: 'female' } },
        { attributes: {} },
        { attributes: { gender: 'male' } },
      ]);
      for (let step = 0; step < 5000 && !fogport.outcome(s); step++) {
        const p = fogport.pending(s)[0]!;
        const r = fogport.apply(s, p.seat, fogport.onTimeout(s, p));
        expect(r.ok).toBe(true);
        if (!r.ok) break;
        s = r.state;
      }
      const outcome = fogport.outcome(s);
      expect(outcome).not.toBeNull();
      expect(outcome!.stats).toBeDefined();
      for (const seatStats of Object.values(outcome!.stats!)) {
        expect(Object.keys(seatStats).sort()).toEqual(['character', 'faction']);
        expect(statProblems(fogport.statKeys, seatStats)).toEqual([]);
      }
    }

    // 即使座位沒有人物（character 為 null），stats.character 仍為空字串並通過 statProblems
    const pick = picker('brisk');
    const s = start({
      ruleset: 'brisk',
      n: 3,
      factions: ['tide', 'amber', 'drifter'],
      chars: [null, 'c01', null],
      areas: [[{ card: pick(and(single('tide'))) }], [], []],
    });
    const outcome = buildOutcome(s, [0], 'faction');
    expect(outcome.stats?.[0]).toEqual({ faction: 'tide', character: '' });
    expect(outcome.stats?.[1]).toEqual({ faction: 'amber', character: 'c01' });
    expect(outcome.stats?.[2]).toEqual({ faction: 'drifter', character: '' });
    for (const seatStats of Object.values(outcome.stats!)) {
      expect(statProblems(fogport.statKeys, seatStats)).toEqual([]);
    }
  });
});
