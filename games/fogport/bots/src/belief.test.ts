import { DECKS, type CardDef } from '@fogport/content';
import { fogport } from '@fogport/rules';
import { seatViewer } from '@platform/game-sdk';
import { seedBytes } from '@platform/game-sdk/testing';
import { describe, expect, it } from 'vitest';
import { beliefs } from './belief';

const only = (c: CardDef, cls: string, mode: string) =>
  c.intel.classes.length === 1 && c.intel.classes[0] === cls && c.intel.mode === mode;

describe('游離者機率（公開資訊）', () => {
  const tideOpen = DECKS.classic.filter((c) => only(c, 'tide', 'open'));
  const area = (n: number) => tideOpen.slice(0, n).map((c) => ({ card: c.token, mode: 'open' as const, origin: 2, sender: 2 }));

  const drifterProb = (char: string, withArea: boolean) => {
    const s = fogport.setup('fogport/classic@1', {}, 6, seedBytes(5));
    s.players[0]!.identity = { token: 'i0', faction: 'amber' };
    for (let i = 0; i < 6; i++) {
      s.players[i]!.character = i === 3 ? char : 'h16';
      s.players[i]!.charPublic = true;
      s.players[i]!.faceUp = true;
    }
    if (withArea) s.players[3]!.area = area(2);
    return beliefs(fogport.view(s, seatViewer(0)), 0)[3]!.drifter;
  };

  it('情報區朝公開人物的任務收斂時機率上升，但幅度有上限，隊友（已知身分）不受影響', () => {
    const base = drifterProb('h01', false);
    const fit = drifterProb('h01', true); // open3 差一張
    const noFit = drifterProb('h04', true); // outlast：兩張明傳沒有意義
    expect(fit).toBeGreaterThan(noFit);
    expect(fit / base).toBeLessThan(Math.exp(0.9) * 1.6);

    const s = fogport.setup('fogport/classic@1', {}, 6, seedBytes(5));
    s.players[0]!.identity = { token: 'i0', faction: 'amber' };
    s.players[3]!.identity = { token: 'i3', faction: 'amber' };
    s.players[3]!.idKnownBy = [0];
    s.players[3]!.character = 'h01';
    s.players[3]!.charPublic = true;
    s.players[3]!.area = area(2);
    expect(beliefs(fogport.view(s, seatViewer(0)), 0)[3]).toEqual({ tide: 0, amber: 1, drifter: 0 });
  });
});
