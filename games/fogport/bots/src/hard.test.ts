import { DECKS, type CardDef } from '@fogport/content';
import { fogport, type AreaEntry, type FState } from '@fogport/rules';
import { canonical, rngFromInt, seatViewer } from '@platform/game-sdk';
import { seedBytes } from '@platform/game-sdk/testing';
import { describe, expect, it } from 'vitest';
import { evaluate, hard } from './hard';

const hasClass = (c: CardDef, cls: string) => (c.intel.classes as string[]).includes(cls);

const amber = DECKS.classic.filter((c) => hasClass(c, 'amber')).map((c) => c.token);

const area = (cards: string[], sender = 2): AreaEntry[] =>
  cards.map((card, i) => ({ card, mode: 'open', origin: sender, sender, via: 'xmit', cause: null, turn: 1 + i }));

function base(): FState {
  const s = fogport.setup('fogport/classic@1', {}, 5, seedBytes(6));
  for (let i = 0; i < 5; i++) {
    s.players[i]!.identity = { token: `i${i}`, faction: i === 0 ? 'tide' : i === 2 ? 'amber' : i === 4 ? 'tide' : 'amber' };
    s.players[i]!.character = 'c07';
    s.players[i]!.faceUp = true;
    s.players[i]!.charPublic = true;
    s.players[i]!.area = [];
  }
  return s;
}

describe('高級電腦的局面評估', () => {
  it('敵方組織湊到自己的情報時，我方評估下降', () => {
    const zero = base();
    const two = base();
    two.players[2]!.area = area(amber.slice(0, 2));
    expect(evaluate(two, 0)).toBeLessThan(evaluate(zero, 0));
  });

  it('游離者自己的任務進度會提高評估，且會考慮其他游離者', () => {
    const zero = base();
    const two = base();
    for (const s of [zero, two]) {
      s.players[0]!.identity = { token: 'i0', faction: 'drifter' };
      s.players[0]!.character = 'c02';
      s.players[0]!.charPublic = true;
    }
    two.players[0]!.area = area(amber.slice(0, 2), 0);
    expect(evaluate(two, 0)).toBeGreaterThan(evaluate(zero, 0));

    const rival = base();
    rival.players[0]!.identity = { token: 'i0', faction: 'drifter' };
    rival.players[0]!.character = 'c02';
    rival.players[0]!.charPublic = true;
    rival.players[3]!.identity = { token: 'i3', faction: 'drifter' };
    rival.players[3]!.character = 'c02';
    rival.players[3]!.charPublic = true;
    rival.players[3]!.area = area(amber.slice(0, 2), 3);
    expect(evaluate(rival, 0)).toBeLessThan(evaluate(zero, 0));
  });

  it('高級策略在任何決策都回傳合法指令', () => {
    const s = fogport.setup('fogport/brisk@1', {}, 3, seedBytes(9));
    const v = fogport.view(s, seatViewer(0));
    const legal = fogport.legal(v, 0);
    const cmd = hard.decide({ view: v, seat: 0, legal, budgetMs: 5, rng: rngFromInt(3) });
    expect(legal.some((c) => canonical(c) === canonical(cmd))).toBe(true);
  });
});
