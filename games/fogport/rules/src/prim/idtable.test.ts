import { DECKS } from '@fogport/content';
import { describe, expect, it } from 'vitest';
import { exec, picker, start } from '../fixtures/kit';
import { idTableAction, runIdAction } from './idtable';

// 原語 15：身分動作表

describe('身分動作表', () => {
  const probe = (key: 'brisk' | 'classic') => picker(key)((c) => c.action === 'probe');

  it('依對象的身分陣營查表；沒有身分表的牌回傳 null', () => {
    const p = probe('brisk');
    const s = start({ ruleset: 'brisk', n: 4, factions: ['tide', 'amber', 'tide', 'amber'] });
    const table = DECKS.brisk.find((c) => c.token === p)!.identityTable!.byFaction;
    expect(idTableAction(s, p, 0)).toBe(table.tide);
    expect(idTableAction(s, p, 1)).toBe(table.amber);
    const plain = picker('brisk')((c) => c.action === 'resupply');
    expect(idTableAction(s, plain, 0)).toBeNull();
  });

  it('draw2：抽 2 張並 emit probeAction；discard1：手牌為 0 什麼都不做，只剩 1 張自動棄，多張用本人選的', () => {
    const pick = picker('brisk');
    const [a, b] = [pick(), pick()];
    const s = start({ ruleset: 'brisk', n: 4, hands: [[], [], [a, b]] });
    const d = exec(s, (t, ev) => {
      const n = t.players[1]!.hand.length;
      runIdAction(t, 1, 'draw2', 0, ev);
      expect(t.players[1]!.hand.length).toBe(n + 2);
      expect(t.flow[t.flow.length - 1]).toMatchObject({ s: 'emit', trig: { id: 'probeAction', seat: 1, by: 0 } });
    });
    expect(d.state.players[1]!.hand.length).toBe(s.players[1]!.hand.length + 2);
    const e = exec(s, (t, ev) => {
      t.players[3]!.hand = [];
      runIdAction(t, 3, 'discard1', 0, ev);
      expect(ev.some((x) => x.t === 'discard')).toBe(false);
      runIdAction(t, 2, 'discard1', 0, ev, b);
    });
    expect(e.state.players[2]!.hand).toEqual([a]);
    expect(e.state.discard).toContain(b);
    const single = exec(s, (t, ev) => {
      t.players[2]!.hand = [a];
      runIdAction(t, 2, 'discard1', 0, ev);
    });
    expect(single.state.players[2]!.hand).toEqual([]);
  });
});
