import { fogport } from '@fogport/rules';
import { rngFromInt, seatViewer } from '@platform/game-sdk';
import { seedBytes } from '@platform/game-sdk/testing';
import { describe, expect, it } from 'vitest';
import { orgPickScore } from './eval';
import { normal } from './index';

describe('選角評分', () => {
  it('依技能價值評分，不再隨機：輕快選抽牌類並依技能決定蓋或開', () => {
    const s = fogport.setup('fogport/brisk@1', {}, 5, seedBytes(3));
    s.players[0]!.identity = { token: 'i0', faction: 'tide' };
    s.players[0]!.options = ['h15', 'h02', 'h09']; // broadcast／giveDraw（翻開才能用）／discardVoid
    const v = fogport.view(s, seatViewer(0));
    for (let seed = 1; seed <= 6; seed++) {
      const cmd = normal.decide({ view: v, seat: 0, legal: fogport.legal(v, 0), budgetMs: 0, rng: rngFromInt(seed) });
      expect(cmd).toEqual({ t: 'pick', character: 'h02', faceUp: true });
    }
    expect(orgPickScore('h02')).toBeGreaterThan(orgPickScore('h15'));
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

  it('游離者選角不再高估經典 open3：與 mixed 同場時選 mixed', () => {
    const s = fogport.setup('fogport/classic@1', {}, 6, seedBytes(2));
    s.players[0]!.identity = { token: 'i0', faction: 'drifter' };
    s.players[0]!.options = ['h01', 'h03']; // open3／mixed
    const v = fogport.view(s, seatViewer(0));
    const cmd = normal.decide({ view: v, seat: 0, legal: fogport.legal(v, 0), budgetMs: 0, rng: rngFromInt(4) });
    expect(cmd).toMatchObject({ t: 'pick', character: 'h03' });
  });
});
