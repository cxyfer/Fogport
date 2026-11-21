import { describe, expect, it } from 'vitest';
import type { SimResult, SimSeat } from './sim';
import {
  drifterWinBreakdown,
  fairShare,
  missionStats,
  missionStatsByN,
  renderMissionStats,
  renderSeatRates,
  seatRates,
} from './stats';

function seat(i: number, faction: string, win: boolean, over: Partial<SimSeat> = {}): SimSeat {
  return {
    seat: i,
    faction,
    level: 'normal',
    win,
    eliminated: false,
    character: 'h01',
    mission: 'c02.brisk',
    missionMet: false,
    trueWinMet: false,
    ...over,
  };
}

function game(seats: SimSeat[], over: Partial<SimResult> = {}): SimResult {
  return {
    rulesetId: 'fogport/brisk@1',
    seatCount: seats.length,
    seed: 1,
    steps: 10,
    turns: 5,
    reason: 'faction',
    seats,
    failures: [],
    ms: 1,
    ...over,
  };
}

describe('模擬統計', () => {
  it('公平基準：兩個組織都在場為 1/(d+2)；抽池只剩一個組織時依實際分配計', () => {
    expect(fairShare(game([seat(0, 'tide', true), seat(1, 'amber', false), seat(2, 'drifter', false)]))).toBeCloseTo(1 / 3);
    expect(
      fairShare(game([seat(0, 'tide', true), seat(1, 'amber', false), seat(2, 'tide', true), seat(3, 'drifter', false), seat(4, 'drifter', false)])),
    ).toBeCloseTo(1 / 4);
    // 輕快 3 人抽池：只有青潮會＋兩名游離者＝3 個勝負單位
    expect(fairShare(game([seat(0, 'tide', true), seat(1, 'drifter', false), seat(2, 'drifter', false)]))).toBeCloseTo(1 / 3);
  });

  it('每座勝率：組織全隊獲勝每座都算勝，游離者各自計，倍率為游離／組織', () => {
    const rs = [
      game([seat(0, 'tide', true), seat(1, 'amber', false), seat(2, 'drifter', false)]),
      game([seat(0, 'tide', false), seat(1, 'amber', false), seat(2, 'drifter', true)]),
      game([seat(0, 'tide', false), seat(1, 'amber', true), seat(2, 'drifter', false)]),
      game([seat(0, 'tide', false), seat(1, 'amber', false), seat(2, 'drifter', true)]),
    ];
    const [row] = seatRates(rs);
    expect(row).toMatchObject({ n: 3, games: 4, orgSeats: 8, orgWins: 2, driftSeats: 4, driftWins: 2 });
    expect(row!.orgRate).toBeCloseTo(0.25);
    expect(row!.driftRate).toBeCloseTo(0.5);
    expect(row!.ratio).toBeCloseTo(2);
    expect(row!.orgFair).toBeCloseTo(1 / 3);
    expect(row!.driftFair).toBeCloseTo(1 / 3);
  });

  it('每座勝率可依等級過濾，沒有樣本時不除以零', () => {
    const rs = [game([seat(0, 'tide', true, { level: 'easy' }), seat(1, 'amber', false), seat(2, 'drifter', false, { level: 'easy' })])];
    const [row] = seatRates(rs, (s) => s.level === 'normal');
    expect(row).toMatchObject({ orgSeats: 1, orgWins: 0, driftSeats: 0, driftRate: null, ratio: null });
    expect(renderSeatRates('t', seatRates(rs, (s) => s.level === 'normal')).join('\n')).toContain('—');
  });

  it('機密任務統計只看游離者座位，並標出 true6 同時達成', () => {
    const rs = [
      game([seat(0, 'tide', false), seat(1, 'drifter', true, { mission: 'c02.brisk', missionMet: true, trueWinMet: true })]),
      game([seat(0, 'tide', false), seat(1, 'drifter', false, { mission: 'c02.brisk' })]),
      game([seat(0, 'tide', true, { mission: 'c13.brisk' }), seat(1, 'drifter', false, { mission: 'c13.brisk' })]),
    ];
    const rows = missionStats(rs);
    expect(rows.find((r) => r.mission === 'c02.brisk')).toMatchObject({ picks: 2, wins: 1, trueWin: 1 });
    expect(rows.find((r) => r.mission === 'c13.brisk')).toMatchObject({ picks: 1, wins: 0 });
    const byN = missionStatsByN(rs);
    expect([...byN.keys()]).toEqual([2]);
    const text = renderMissionStats('x', rows, byN).join('\n');
    expect(text).toContain('c02.brisk');
    expect(text).toContain('極端偏高');
  });

  it('游離者勝局來源：任務、僅 true6、兩者、其他', () => {
    const rs = [
      game([seat(0, 'drifter', true, { missionMet: true })]),
      game([seat(0, 'drifter', true, { trueWinMet: true })]),
      game([seat(0, 'drifter', true, { missionMet: true, trueWinMet: true })]),
      game([seat(0, 'drifter', true)], { reason: 'last' }),
      game([seat(0, 'tide', true)]),
    ];
    expect(drifterWinBreakdown(rs)).toEqual({ games: 4, seats: 4, mission: 1, trueOnly: 1, both: 1, other: 1 });
  });
});
