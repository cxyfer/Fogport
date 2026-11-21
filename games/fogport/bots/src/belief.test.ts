import { DECKS, type CardDef } from '@fogport/content';
import { fogport, type AreaEntry } from '@fogport/rules';
import { seatViewer } from '@platform/game-sdk';
import { seedBytes } from '@platform/game-sdk/testing';
import { describe, expect, it } from 'vitest';
import { beliefs } from './belief';

const hasClass = (c: CardDef, cls: string) => c.intel.classes.includes(cls as never);

const area = (cards: string[]): AreaEntry[] =>
  cards.map((card, i) => ({
    card,
    mode: 'open',
    origin: 2,
    sender: 2,
    via: 'xmit',
    cause: null,
    turn: 1 + i,
  }));

const amber = DECKS.classic.filter((c) => hasClass(c, 'amber')).slice(0, 3).map((c) => c.token);

describe('陣營機率（公開資訊）', () => {
  it('知道身分的座位是單一結果，隊友不受情報區影響', () => {
    const s = fogport.setup('fogport/classic@1', {}, 6, seedBytes(5));
    s.players[0]!.identity = { token: 'i0', faction: 'amber' };
    s.players[3]!.identity = { token: 'i3', faction: 'amber' };
    s.players[3]!.idKnownBy = [0];
    s.players[3]!.character = 'c02';
    s.players[3]!.charPublic = true;
    s.players[3]!.area = area(amber.slice(0, 2));
    expect(beliefs(fogport.view(s, seatViewer(0)), 0)[3]).toEqual({ tide: 0, amber: 1, drifter: 0 });
  });

  it('情報區朝公開人物的任務收斂時，游離者機率上升但幅度有上限', () => {
    const mk = (character: string, withArea: boolean) => {
      const s = fogport.setup('fogport/classic@1', {}, 6, seedBytes(5));
      s.players[0]!.identity = { token: 'i0', faction: 'amber' };
      for (let i = 0; i < 6; i++) {
        s.players[i]!.character = i === 3 ? character : 'c07';
        s.players[i]!.charPublic = true;
        s.players[i]!.faceUp = true;
      }
      if (withArea) s.players[3]!.area = area(amber.slice(0, 2));
      return beliefs(fogport.view(s, seatViewer(0)), 0)[3]!.drifter;
    };
    const base = mk('c02', false);
    const fit = mk('c02', true);
    const noFit = mk('c07', true);
    expect(fit).toBeGreaterThan(noFit);
    expect(fit / base).toBeLessThan(Math.exp(0.9) * 1.6);
  });
});
