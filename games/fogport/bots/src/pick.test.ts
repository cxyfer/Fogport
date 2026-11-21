import { fogport } from '@fogport/rules';
import { rngFromInt, seatViewer } from '@platform/game-sdk';
import { seedBytes } from '@platform/game-sdk/testing';
import { describe, expect, it } from 'vitest';
import { drifterPickScore, orgPickScore, orgWantsFaceUp } from './eval';
import { normal } from './normal';

const decide = (s: ReturnType<typeof fogport.setup>, seat: number, seed = 1) => {
  const v = fogport.view(s, seatViewer(seat));
  return normal.decide({ view: v, seat, legal: fogport.legal(v, seat), budgetMs: 0, rng: rngFromInt(seed) });
};

describe('選角評分', () => {
  it('組織成員依技能價值選角，蓋或開符合技能需求', () => {
    const s = fogport.setup('fogport/brisk@1', {}, 5, seedBytes(3));
    s.players[0]!.identity = { token: 'i0', faction: 'tide' };
    s.players[0]!.options = ['c18', 'c02', 'c03'];
    const v = fogport.view(s, seatViewer(0));
    const legal = fogport.legal(v, 0);
    const picks = legal.filter((c) => c.t === 'pick');
    expect(picks.length).toBeGreaterThan(0);
    for (let seed = 1; seed <= 6; seed++) {
      const cmd = decide(s, 0, seed);
      expect(cmd.t).toBe('pick');
      if (cmd.t === 'pick') {
        expect(cmd.faceUp).toBe(orgWantsFaceUp(cmd.character, 'brisk'));
        expect(drifterPickScore(v, cmd.character)).toBeGreaterThan(0);
      }
    }
    expect(orgPickScore('c02', 'brisk')).toBeGreaterThan(orgPickScore('c07', 'brisk'));
  });

  it('只看自己的候選：他人的候選與身分換掉，view 與選角都不變', () => {
    const a = fogport.setup('fogport/classic@1', {}, 5, seedBytes(8));
    const b = fogport.setup('fogport/classic@1', {}, 5, seedBytes(8));
    a.players[0]!.identity = b.players[0]!.identity = { token: 'i0', faction: 'amber' };
    b.players[1]!.options = a.players[1]!.options.slice().reverse();
    b.players[2]!.identity = { token: 'x', faction: 'drifter' };
    const va = fogport.view(a, seatViewer(0));
    const vb = fogport.view(b, seatViewer(0));
    expect(vb).toEqual(va);
    const la = fogport.legal(va, 0);
    expect(normal.decide({ view: va, seat: 0, legal: la, budgetMs: 0, rng: rngFromInt(2) })).toEqual(
      normal.decide({ view: vb, seat: 0, legal: la, budgetMs: 0, rng: rngFromInt(2) }),
    );
  });

  it('游離者選角看自己的任務：情報類任務優先於手牌 10 張', () => {
    const s = fogport.setup('fogport/classic@1', {}, 6, seedBytes(2));
    s.players[0]!.identity = { token: 'i0', faction: 'drifter' };
    s.players[0]!.options = ['c18', 'c02'];
    const v = fogport.view(s, seatViewer(0));
    const cmd = decide(s, 0, 4);
    expect(cmd).toMatchObject({ t: 'pick', character: 'c02' });
    expect(drifterPickScore(v, 'c02')).toBeGreaterThan(drifterPickScore(v, 'c18'));
  });
});
