import { characterDef } from '@fogport/content';
import { describe, expect, it } from 'vitest';
import { fogport } from '../module';
import { act, and, exec, filler, passAll, picker, sealedCw, single, start } from '../fixtures/kit';
import { loseGame } from './lose';

// 原語 12：輸掉遊戲

describe('輸掉遊戲', () => {
  it('不是出局：不寫 ElimRecord、不觸發出局事件；公開身分與人物；棄手牌', () => {
    const s = start({ ruleset: 'classic', n: 4, chars: [null, 'c19', null, null] });
    const { state, events } = exec(s, (t, ev) => void loseGame(t, 1, ev));
    expect(state.players[1]).toMatchObject({ alive: false, out: 'lost', idRevealed: true, charPublic: true, hand: [] });
    expect(state.elims).toEqual([]);
    expect(events.some((e) => e.t === 'eliminated')).toBe(false);
    expect(events).toContainEqual({ t: 'lost', seat: 1, identity: state.players[1]!.identity, character: 'c19' });
  });

  it('本人一律判輸，即使隊伍贏了；之後只剩一人存活照常判最後存活者', () => {
    const pick = picker('brisk');
    const area = [single('tide'), single('tide'), single('tide')].map((p) => ({ card: pick(p) }));
    const s = start({ ruleset: 'brisk', n: 4, factions: ['tide', 'amber', 'tide', 'amber'], areas: [area] });
    const { state } = exec(s, (t, ev) => void loseGame(t, 2, ev));
    // 座位 0 已有 3 張青報；座位 2 輸掉遊戲但屬於同隊：宣告勝利時只有座位 0 獲勝
    const done = exec(state, (t) => void t.flow.push({ s: 'check', by: null, cause: null }));
    expect(done.state.end).toMatchObject({ reason: 'faction' });
    expect(done.state.end!.winners).toEqual([0]);
    expect(fogport.outcome(done.state)!.seats.map((x) => x.result)).toEqual(['win', 'loss', 'loss', 'loss']);
  });

  it('經典 c19：情報區達上限張數時輸掉遊戲，不觸發出局', () => {
    const n = characterDef('c19').loseAtIntel!;
    const pick = picker('classic');
    const x = pick(and(sealedCw, single('tide')));
    const area = Array.from({ length: n - 1 }, () => ({ card: pick(single('tide')) }));
    let s = start({ ruleset: 'classic', n: 4, chars: [null, 'c19', null, null], hands: [[x]], areas: [[], area], deckTop: [pick(filler), pick(filler)] });
    s = passAll(act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' }));
    s = passAll(act(s, 1, { t: 'accept' }));
    expect(s.players[1]).toMatchObject({ out: 'lost', alive: false });
    expect(s.elims).toEqual([]);
    expect(s.end).toBeNull();
  });
});
