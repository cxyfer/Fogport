import { DECKS, type CardDef } from '@fogport/content';
import { fogport, type AreaEntry, type FView } from '@fogport/rules';
import { seatViewer } from '@platform/game-sdk';
import { seedBytes } from '@platform/game-sdk/testing';
import { describe, expect, it } from 'vitest';
import { beliefs } from './belief';
import { drifterThreat, eliminationLoss, threatScale } from './threat';

const hasClass = (c: CardDef, cls: string) => (c.intel.classes as string[]).includes(cls);

const area = (cards: string[], sender = 2): AreaEntry[] =>
  cards.map((card, i) => ({ card, mode: 'sealed', origin: sender, sender, via: 'xmit', cause: null, turn: 1 + i }));

const amber = DECKS.classic.filter((c) => hasClass(c, 'amber')).map((c) => c.token);

function state(areaN: number, mates: 'many' | 'solo' = 'many'): { v: FView; b: ReturnType<typeof beliefs> } {
  const s = fogport.setup('fogport/classic@1', {}, 5, seedBytes(21));
  s.turn = 3;
  s.active = 2;
  s.players[0]!.identity = { token: 'i0', faction: 'tide' };
  s.players[0]!.character = 'c07';
  s.players[0]!.charPublic = true;
  s.players[1]!.identity = { token: 'i1', faction: 'drifter' };
  s.players[1]!.character = 'c02';
  s.players[1]!.charPublic = true;
  s.players[2]!.identity = { token: 'i2', faction: mates === 'many' ? 'tide' : 'amber' };
  s.players[3]!.identity = { token: 'i3', faction: 'amber' };
  s.players[4]!.identity = { token: 'i4', faction: 'tide' };
  for (const p of s.players) p.idRevealed = true;
  s.players[1]!.area = area(amber.slice(0, areaN), 2);
  const v = fogport.view(s, seatViewer(0));
  return { v, b: beliefs(v, 0) };
}

describe('組織成員對游離者的反制', () => {
  it('游離者的任務越接近達成，阻止該情報的價值越高', () => {
    const a = state(0);
    const b = state(2);
    const ta = drifterThreat(a.v, a.b, 0, ['amber'], 1);
    const tb = drifterThreat(b.v, b.b, 0, ['amber'], 1);
    expect(tb).toBeGreaterThan(ta);
    expect(tb).toBeGreaterThan(0);
  });

  it('游離者已有 2 張偽報時，再給真情報比給第 3 張偽報更危險', () => {
    const s = fogport.setup('fogport/classic@1', {}, 5, seedBytes(22));
    s.players[0]!.identity = { token: 'i0', faction: 'tide' };
    s.players[1]!.identity = { token: 'i1', faction: 'drifter' };
    s.players[1]!.character = 'c02';
    s.players[1]!.charPublic = true;
    s.players[1]!.area = area(amber.slice(0, 2), 2);
    const v = fogport.view(s, seatViewer(0));
    const b = beliefs(v, 0);
    expect(drifterThreat(v, b, 0, ['forgery'], 1)).toBeLessThan(drifterThreat(v, b, 0, ['amber'], 1));
  });

  it('自己出局的損失與隊友數有關；單兵時最重', () => {
    const many = state(0, 'many');
    const solo = state(0, 'solo');
    expect(eliminationLoss(solo.v, solo.b, 0)).toBeGreaterThan(0);
    expect(threatScale(solo.v, solo.b, 0)).toBeGreaterThan(threatScale(many.v, many.b, 0));
  });
});
