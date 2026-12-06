import { describe, expect, it } from 'vitest';
import { act, and, effect, exec, filler, passAll, picker, sealedCw, single, start } from '../fixtures/kit';
import { restartXmit, returnToSender } from './back';

// 原語 7：傳回傳出者（returnToSender、restartXmit）

function atXmitWindow() {
  const pick = picker('brisk');
  const x = pick(and(sealedCw, single('tide')));
  const lock = pick(effect('lock'));
  let s = start({ ruleset: 'brisk', n: 4, hands: [[x, lock]], deckTop: [pick(filler), pick(filler)] });
  s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
  return { s, x, lock };
}

describe('傳回傳出者', () => {
  it('returnToSender：直接送回傳出者，開傳回窗口，之後傳出者必須收下', () => {
    const { s, x } = atXmitWindow();
    let t = exec(s, (st) => {
      st.flow = st.flow.filter((f) => f.s !== 'move');
      expect(returnToSender(st)).toBe(true);
    }).state;
    expect(t.decision).toMatchObject({ k: 'window', point: 'back' });
    t = passAll(t);
    expect(t.players[0]!.area.map((e) => e.card)).toEqual([x]);
  });

  it('restartXmit：Xmit.id 遞增，舊傳遞的待辦步驟作廢，只留一個 move；換單後再次繞回的傳回窗口不再強制收下舊的傳遞', () => {
    const { s } = atXmitWindow();
    const oldId = s.xmit!.id;
    const { state } = exec(s, (t, ev) => {
      t.flow.push({ s: 'back', stage: 1, xmitId: oldId }, { s: 'commit', stage: 0 });
      expect(restartXmit(t, ev)).toBe(true);
      expect(t.xmit!.id).toBe(oldId + 1);
      expect(t.flow.filter((f) => ['back', 'commit', 'arrive', 'decide', 'receive'].includes(f.s))).toEqual([]);
      expect(t.flow.filter((f) => f.s === 'move')).toHaveLength(1);
    });
    expect(state.decision).toMatchObject({ k: 'receive', seat: 1, canReject: true });
  });

  it('沒有傳遞時 restartXmit 回傳 false', () => {
    const s = start({ ruleset: 'brisk', n: 4 });
    exec(s, (t, ev) => expect(restartXmit(t, ev)).toBe(false));
  });
});
