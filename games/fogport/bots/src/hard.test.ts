import { DECKS } from '@fogport/content';
import { fogport } from '@fogport/rules';
import { describe, expect, it } from 'vitest';
import { seedBytes } from '@platform/game-sdk/testing';
import { evaluate } from './hard';

describe('高級電腦的局面評估', () => {
  it('組織成員的評估會把其他游離者的任務進度算成威脅', () => {
    const mk = (n: number) => {
      const s = fogport.setup('fogport/classic@1', {}, 5, seedBytes(6));
      const f = ['tide', 'drifter', 'amber', 'tide', 'amber'] as const;
      for (let i = 0; i < 5; i++) {
        s.players[i]!.identity = { token: `i${i}`, faction: f[i]! };
        s.players[i]!.character = i === 1 ? 'h14' : 'h16';
      }
      const cs = DECKS.classic.filter((c) => c.intel.mode === 'courier');
      s.players[1]!.area = cs.slice(0, n).map((c, i) => ({ card: c.token, mode: 'courier' as const, origin: 2 + i, sender: 2 + i }));
      return s;
    };
    expect(evaluate(mk(2), 0)).toBeLessThan(evaluate(mk(0), 0));
    // 對游離者自己：另一名游離者領先時，自己的評估也會下降
    const two = mk(0);
    two.players[2]!.identity.faction = 'drifter';
    two.players[2]!.character = 'h14';
    const lead = mk(0);
    lead.players[2]!.identity.faction = 'drifter';
    lead.players[2]!.character = 'h14';
    const cs = DECKS.classic.filter((c) => c.intel.mode === 'courier');
    lead.players[2]!.area = cs.slice(0, 2).map((c, i) => ({ card: c.token, mode: 'courier' as const, origin: 3, sender: 3 + i }));
    expect(evaluate(lead, 1)).toBeLessThan(evaluate(two, 1));
  });
});
