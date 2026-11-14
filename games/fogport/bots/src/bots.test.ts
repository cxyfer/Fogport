import { cardDef, skillDef, type ActiveSkill } from '@fogport/content';
import { fogport } from '@fogport/rules';
import { canonical, rngFromInt, seatViewer, type BotLevel } from '@platform/game-sdk';
import { seedBytes } from '@platform/game-sdk/testing';
import { describe, expect, it } from 'vitest';
import { easy, makeHard, normal, runMatch } from './index';

describe('電腦玩家', () => {
  it('初級與中級：每個決策都在合法指令內，對局不卡死、可重播、不洩漏', { timeout: 300_000 }, () => {
    for (let i = 0; i < 24; i++) {
      const rulesetId = i % 2 ? 'fogport/classic@1' : 'fogport/brisk@1';
      const seatCount = i % 2 ? 4 + (i % 6) : 3 + (i % 5);
      const levels: BotLevel[] = Array.from({ length: seatCount }, (_, k) => ((k + i) % 2 ? 'normal' : 'easy'));
      const r = runMatch({ rulesetId, seatCount, levels, seed: 9000 + i, redactionEvery: 7, verifyReplay: true });
      expect(r.failures, `${rulesetId} ${seatCount}p seed ${r.seed}`).toEqual([]);
      expect(r.reason).not.toBeNull();
    }
  });

  it('高級：在迭代上限內回傳合法指令，且只吃 view', () => {
    const hard = makeHard({ maxIterations: 30, rolloutDepth: 30 });
    let s = fogport.setup('fogport/brisk@1', {}, 4, seedBytes(5));
    const rng = rngFromInt(5);
    let searched = 0;
    for (let step = 0; step < 400 && !s.end; step++) {
      const p = rng.pick(fogport.pending(s));
      const v = fogport.view(s, seatViewer(p.seat));
      const legal = fogport.legal(v, p.seat);
      const policy = p.seat === 0 ? hard : easy;
      const cmd = policy.decide({ view: v, seat: p.seat, legal, budgetMs: 50, rng });
      expect(legal.some((c) => canonical(c) === canonical(cmd))).toBe(true);
      if (p.seat === 0 && legal.length > 1 && ['main', 'transmit', 'receive'].includes(v.decision!.k)) searched++;
      const r = fogport.apply(s, p.seat, cmd);
      expect(r.ok).toBe(true);
      if (r.ok) s = r.state;
    }
    expect(searched).toBeGreaterThan(3);
  });

  it('中級的陣營勝率明顯高於初級（同一批對局交換座位）', { timeout: 300_000 }, () => {
    let normalWins = 0;
    let easyWins = 0;
    let normalSeats = 0;
    let easySeats = 0;
    for (let i = 0; i < 80; i++) {
      const rulesetId = i % 2 ? 'fogport/classic@1' : 'fogport/brisk@1';
      const seatCount = 5;
      for (const flip of [0, 1]) {
        const levels: BotLevel[] = Array.from({ length: seatCount }, (_, k) => ((k + flip) % 2 ? 'normal' : 'easy'));
        const r = runMatch({ rulesetId, seatCount, levels, seed: 500 + i });
        for (const seat of r.seats) {
          if (seat.faction === 'drifter') continue;
          if (seat.level === 'normal') {
            normalSeats++;
            normalWins += seat.win ? 1 : 0;
          } else {
            easySeats++;
            easyWins += seat.win ? 1 : 0;
          }
        }
      }
    }
    const nr = normalWins / normalSeats;
    const er = easyWins / easySeats;
    expect(nr).toBeGreaterThan(er);
  });

  it('中級不會對已在堆疊上的同一目標重複打出急件、封鎖類的牌', { timeout: 120_000 }, () => {
    const IDEMPOTENT = new Set(['rush', 'blockade', 'blockOther', 'skipSelf']);
    let checked = 0;
    for (let i = 0; i < 12; i++) {
      const rulesetId = i % 2 ? 'fogport/classic@1' : 'fogport/brisk@1';
      let s = fogport.setup(rulesetId, {}, 5, seedBytes(700 + i));
      const rng = rngFromInt(700 + i);
      for (let step = 0; step < 4000 && !s.end; step++) {
        const p = rng.pick(fogport.pending(s));
        const v = fogport.view(s, seatViewer(p.seat));
        const legal = fogport.legal(v, p.seat);
        const cmd = normal.decide({ view: v, seat: p.seat, legal, budgetMs: 0, rng });
        // 回應窗口是同時收集，打出的牌不會立刻進堆疊；直接拿指令的效果和「決策當下」看得到的堆疊比較
        const effect = cmd.t === 'play' ? cardDef(cmd.card).action : cmd.t === 'skill' ? (skillDef(cmd.skill) as ActiveSkill).effect : null;
        if (effect && IDEMPOTENT.has(effect)) {
          checked++;
          const target = 'target' in cmd ? (cmd.target ?? null) : null;
          const dup = v.stack.some((it) => !it.voided && it.effect === effect && it.target === target);
          expect(dup, `${rulesetId} seed ${700 + i} step ${step}: ${effect} → ${target}`).toBe(false);
        }
        const r = fogport.apply(s, p.seat, cmd);
        if (!r.ok) throw new Error(r.code);
        s = r.state;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('策略是確定的：同一個 view 與 rng 狀態得到同一個決策', () => {
    const s = fogport.setup('fogport/classic@1', {}, 6, seedBytes(3));
    const v = fogport.view(s, seatViewer(2));
    const legal = fogport.legal(v, 2);
    const a = normal.decide({ view: v, seat: 2, legal, budgetMs: 0, rng: rngFromInt(1) });
    const b = normal.decide({ view: v, seat: 2, legal, budgetMs: 0, rng: rngFromInt(1) });
    expect(a).toEqual(b);
  });
});
