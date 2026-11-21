import { CHARACTERS } from '@fogport/content';
import { OMNISCIENT, seatViewer } from '@platform/game-sdk';
import { describe, expect, it } from 'vitest';
import { fogport } from '../module';
import { assertNoLeak, exec, picker, single, start } from '../fixtures/kit';
import { view } from '../view';
import { bondSetup, drawExtraMission, guessIdentity, revealIdentity, swapIdentityOnElim, viewIdentity } from './identity';
import { placeIntel } from './place';

// 原語 8：身分操作

const base = () => start({ ruleset: 'brisk', n: 4, factions: ['tide', 'amber', 'tide', 'amber'] });

describe('身分操作', () => {
  it('bondSetup：寫入公開的仇敵／雇主；不能指定自己或已出局者', () => {
    const s = structuredClone(base());
    s.players[3]!.alive = false;
    exec(s, (t, ev) => {
      expect(bondSetup(t, 0, 'nemesis', 2, ev)).toBe(true);
      expect(t.players[0]!.bond).toEqual({ kind: 'nemesis', seat: 2 });
      expect(bondSetup(t, 0, 'employer', 0, ev)).toBe(false);
      expect(bondSetup(t, 1, 'employer', 3, ev)).toBe(false);
      expect(ev).toContainEqual({ t: 'bond', seat: 0, kind: 'nemesis', of: 2 });
    });
  });

  it('viewIdentity：只有檢視者知道；idKnownBy 是公開事實但身分本身不洩漏', () => {
    const { state, events } = exec(base(), (t, ev) => viewIdentity(t, 0, 1, ev));
    expect(state.players[1]!.idKnownBy).toEqual([0]);
    expect(view(state, seatViewer(0)).players[1]!.identity).toEqual(state.players[1]!.identity);
    expect(view(state, seatViewer(2)).players[1]!.identity).toBeNull();
    expect(view(state, seatViewer(2)).players[1]!.idKnownBy).toEqual([0]);
    expect(fogport.redact(events[0]!, seatViewer(2))).toMatchObject({ identity: null });
    expect(fogport.hiddenFacts(state)).toContainEqual({ id: 'id:1', token: state.players[1]!.identity.token, visibleTo: [0, 1] });
    assertNoLeak(state, events);
  });

  it('guessIdentity：宣言陣營並檢視，結果公開；revealIdentity 只能翻開一次（once）', () => {
    const s = base();
    const f = s.players[1]!.identity.faction;
    exec(s, (t, ev) => {
      expect(guessIdentity(t, 0, 1, f, ev)).toBe(true);
      expect(guessIdentity(t, 0, 1, f === 'tide' ? 'amber' : 'tide', ev)).toBe(false);
      expect(ev.filter((e) => e.t === 'id-guess')).toMatchObject([{ correct: true }, { correct: false }]);
      expect(revealIdentity(t, 2, ev, true)).toBe(true);
      expect(revealIdentity(t, 2, ev, true)).toBe(false);
      expect(revealIdentity(t, 2, ev)).toBe(true);
      expect(view(t, seatViewer(3)).players[2]!.identity).not.toBeNull();
    });
  });

  it('swapIdentityOnElim：取得者拿到出局者的身分牌，自己的牌移出遊戲（沒有人看得到）；出局者仍記著自己原本的牌', () => {
    const s = base();
    const [a, d] = [s.players[0]!.identity, s.players[1]!.identity];
    const { state } = exec(s, (t, ev) => void expect(swapIdentityOnElim(t, 0, 1, ev)).toBe(true));
    expect(state.players[0]!.identity).toEqual(d);
    expect(state.players[0]!.origIdentity).toEqual(a);
    // 出局者的 identity 仍是原本那張（與取得者共用 token）；知道它的人：本人、取得者
    expect(state.players[1]!.identity).toEqual(d);
    expect(state.players[1]!.idTakenBy).toBe(0);
    expect(state.players[0]!.idKnownBy).toEqual([1]);
    expect(state.players[1]!.idKnownBy).toEqual([0]);
    // 被移出的牌（取得者原本的）不在任何 view；hiddenFacts 只列一次共用的牌
    for (const v of [seatViewer(0), seatViewer(1), seatViewer(2), seatViewer(3)]) expect(JSON.stringify(view(state, v))).not.toContain(`"${a.token}"`);
    const facts = fogport.hiddenFacts(state);
    expect(facts).toContainEqual({ id: 'id-removed:0', token: a.token, visibleTo: [] });
    expect(facts.filter((f) => f.token === d.token)).toEqual([{ id: 'id:0', token: d.token, visibleTo: [0, 1] }]);
    assertNoLeak(state);
  });

  it('換過身分的人出局時，身分不公開；出局紀錄的陣營是他原本的陣營，只有知道的人看得到', () => {
    const pick = picker('brisk');
    const f = pick(single('forgery'));
    const s0 = start({ ruleset: 'brisk', n: 4, factions: ['tide', 'amber', 'tide', 'amber'], hands: [[f]], areas: [[], [{ card: pick(single('forgery')) }, { card: pick(single('forgery')) }]] });
    const { state, events } = exec(s0, (t, ev) => {
      swapIdentityOnElim(t, 2, 1, ev);
      placeIntel(t, 1, [{ card: f, from: 'hand', owner: 0 }], { by: 0, via: 'direct', cause: null }, ev);
    });
    expect(state.players[1]!.alive).toBe(false);
    expect(state.players[1]!.idRevealed).toBe(false);
    expect(events.find((e) => e.t === 'eliminated')).toMatchObject({ seat: 1, identity: null });
    expect(state.elims).toMatchObject([{ seat: 1, faction: 'amber' }]);
    expect(view(state, seatViewer(1)).elims[0]!.faction).toBe('amber');
    expect(view(state, seatViewer(2)).elims[0]!.faction).toBe('amber');
    expect(view(state, seatViewer(0)).elims[0]!.faction).toBeNull();
    expect(view(state, seatViewer(3)).elims[0]!.faction).toBeNull();
    assertNoLeak(state, events);
  });

  it('drawExtraMission：從沒有發給任何人的人物中抽，排除名單內的；抽不到就沒有；結果確定（由 rng 決定）', () => {
    const s = base();
    const dealt = new Set(s.players.flatMap((p) => p.options));
    const a = exec(s, (t) => void drawExtraMission(t, 0, ['c20', 'c14', 'c06']));
    const m = a.state.players[0]!.extraMission!;
    expect(dealt.has(m)).toBe(false);
    expect(['c20', 'c14', 'c06']).not.toContain(m);
    expect(exec(s, (t) => void drawExtraMission(t, 0, ['c20', 'c14', 'c06'])).state.players[0]!.extraMission).toBe(m);
    const none = exec(s, (t) => void drawExtraMission(t, 0, CHARACTERS.map((c) => c.id)));
    expect(none.state.players[0]!.extraMission).toBeNull();
    // 額外任務只有本人看得到
    expect(view(a.state, seatViewer(0)).players[0]!.extraMission).toBe(m);
    expect(view(a.state, seatViewer(1)).players[0]!.extraMission).toBeNull();
    expect(view(a.state, OMNISCIENT).players[0]!.extraMission).toBe(m);
    assertNoLeak(a.state);
  });
});
