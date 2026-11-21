import { fogport, type FCmd } from '@fogport/rules';
import { canonical, makeRng, rngFromInt, seatViewer, type BotLevel } from '@platform/game-sdk';
import { seedBytes } from '@platform/game-sdk/testing';
import { describe, expect, it } from 'vitest';
import { easy, makeHard, normal } from './index';
import { runMatch } from './sim';

interface DriveResult {
  kinds: Set<string>;
  illegal: string[];
  reason: string | null;
  steps: number;
}

/** 手動推進一場全電腦對局，記錄出現過的決策種類並檢查每個指令都在 legal 內 */
function drive(rulesetId: string, seatCount: number, levels: BotLevel[], seed: number): DriveResult {
  const rng = makeRng({ s: [seed, 0x9e3779b9, 0x243f6a88, seed * 7] });
  let s = fogport.setup(rulesetId, {}, seatCount, seedBytes(seed));
  const kinds = new Set<string>();
  const illegal: string[] = [];
  let steps = 0;
  while (!s.end && steps < 20_000) {
    const pend = fogport.pending(s);
    if (!pend.length) break;
    const p = rng.pick(pend);
    const v = fogport.view(s, seatViewer(p.seat));
    const legal = fogport.legal(v, p.seat);
    const d = v.decision!;
    kinds.add(d.k);
    const policy = levels[p.seat] === 'easy' ? easy : levels[p.seat] === 'normal' ? normal : makeHard({ maxIterations: 5 });
    const cmd = policy.decide({ view: v, seat: p.seat, legal, budgetMs: 2, rng });
    if (!legal.some((c) => canonical(c) === canonical(cmd))) {
      illegal.push(`step ${steps} seat ${p.seat} ${d.k}: ${canonical(cmd)}`);
      break;
    }
    const r = fogport.apply(s, p.seat, cmd);
    if (!r.ok) {
      illegal.push(`step ${steps} ${d.k}: apply ${r.code}`);
      break;
    }
    s = r.state;
    steps++;
  }
  return { kinds, illegal, reason: s.end?.reason ?? null, steps };
}

describe('電腦玩家', () => {
  it('每個決策種類都有對應決策，且所有指令都在 legal 內', { timeout: 300_000 }, () => {
    const kinds = new Set<string>();
    for (let g = 0; g < 16; g++) {
      const rulesetId = g % 2 ? 'fogport/classic@1' : 'fogport/brisk@1';
      const seatCount = g % 2 ? 4 + (g % 6) : 3 + (g % 5);
      const levels: BotLevel[] = Array.from({ length: seatCount }, (_, k) => ((k + g) % 2 ? 'normal' : 'easy'));
      const r = drive(rulesetId, seatCount, levels, 100 + g);
      expect(r.illegal, `${rulesetId} ${seatCount}p seed ${100 + g}`).toEqual([]);
      expect(r.reason).not.toBeNull();
      for (const k of r.kinds) kinds.add(k);
    }
    for (const k of ['pick', 'main', 'transmit', 'receive', 'window', 'offer', 'choose', 'setup']) {
      expect(kinds.has(k), `missing decision kind ${k}`).toBe(true);
    }
  });

  it('棄牌決策：三個等級都會從手牌挑一張', () => {
    const s = fogport.setup('fogport/brisk@1', {}, 3, seedBytes(31));
    s.players[0]!.identity = { token: 'i0', faction: 'tide' };
    s.players[0]!.hand = s.deck.splice(-3);
    s.decision = { k: 'discard', seat: 0 };
    const v = fogport.view(s, seatViewer(0));
    const legal = fogport.legal(v, 0);
    expect(legal.length).toBeGreaterThan(1);
    for (const policy of [easy, normal, makeHard({ maxIterations: 3 })]) {
      const cmd: FCmd = policy.decide({ view: v, seat: 0, legal, budgetMs: 2, rng: rngFromInt(1) });
      expect(legal.some((c) => canonical(c) === canonical(cmd))).toBe(true);
      expect(cmd.t).toBe('discard');
    }
  });

  it('初級與中級：對局能跑完、可重播、逐步檢查不洩漏', { timeout: 300_000 }, () => {
    for (let i = 0; i < 10; i++) {
      const rulesetId = i % 2 ? 'fogport/classic@1' : 'fogport/brisk@1';
      const seatCount = i % 2 ? 4 + (i % 6) : 3 + (i % 5);
      const levels: BotLevel[] = Array.from({ length: seatCount }, (_, k) => ((k + i) % 2 ? 'normal' : 'easy'));
      const r = runMatch({ rulesetId, seatCount, levels, seed: 9000 + i, redactionEvery: 7, verifyReplay: true });
      expect(r.failures, `${rulesetId} ${seatCount}p seed ${r.seed}`).toEqual([]);
      expect(r.reason).not.toBeNull();
    }
  });

  it('三個等級的行為有可測差異', { timeout: 300_000 }, () => {
    const seed = 300;
    let s = fogport.setup('fogport/brisk@1', {}, 4, seedBytes(seed));
    const hardPolicy = makeHard({ maxIterations: 24 });
    let compared = 0;
    let easyDiff = 0;
    let hardDiff = 0;
    for (let step = 0; step < 1500 && !s.end; step++) {
      const pend = fogport.pending(s);
      const p = pend[0]!;
      const v = fogport.view(s, seatViewer(p.seat));
      const legal = fogport.legal(v, p.seat);
      const easyCmd = easy.decide({ view: v, seat: p.seat, legal, budgetMs: 0, rng: rngFromInt(step) });
      const normalCmd = normal.decide({ view: v, seat: p.seat, legal, budgetMs: 0, rng: rngFromInt(step) });
      const hardCmd = hardPolicy.decide({ view: v, seat: p.seat, legal, budgetMs: 5, rng: rngFromInt(step) });
      if (legal.length > 1) {
        compared++;
        if (canonical(easyCmd) !== canonical(normalCmd)) easyDiff++;
        if (canonical(hardCmd) !== canonical(normalCmd)) hardDiff++;
      }
      const r = fogport.apply(s, p.seat, normalCmd);
      expect(r.ok).toBe(true);
      if (!r.ok) break;
      s = r.state;
    }
    expect(compared).toBeGreaterThan(20);
    expect(easyDiff).toBeGreaterThan(0);
    expect(hardDiff).toBeGreaterThan(0);
  });

  it('高級策略能參與完整對局', { timeout: 300_000 }, () => {
    const r = runMatch({
      rulesetId: 'fogport/brisk@1',
      seatCount: 3,
      levels: ['hard', 'normal', 'easy'],
      seed: 77,
      hardBudgetMs: 8,
    });
    expect(r.failures).toEqual([]);
    expect(r.reason).not.toBeNull();
  });
});
