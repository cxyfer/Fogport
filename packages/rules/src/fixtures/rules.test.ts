import { cardDef } from '@fogport/content';
import { OMNISCIENT, SPECTATOR, seatViewer } from '@platform/game-sdk';
import { describe, expect, it } from 'vitest';
import { fogport } from '../module';
import type { FCmd, FEvent, FState } from '../types';
import { view } from '../view';
import { and, act, assertNoLeak, collect, effect, eventsOf, filler, hasLegal, legalFor, passAll, picker, respond, sealedCw, single, start } from './kit';

// 規則測試：R-XMIT／R-VIS／R-RESP／R-WIN／R-ELIM／R-TURN／R-CHAR。
// 所有座位預設沒有人物（kit 的測試接縫），避免技能干擾；牌效果只用本核心實作的 void／lock／burn／cancelRecv／skip。

function clone(s: FState, f: (s: FState) => void): FState {
  const t = structuredClone(s);
  f(t);
  return t;
}

/** 把某人的手牌全部移到棄牌堆（維持牌的守恆） */
function emptyHand(s: FState, seat: number): FState {
  return clone(s, (t) => {
    for (const c of t.players[seat]!.hand) {
      delete t.known[c];
      t.discard.push(c);
    }
    t.players[seat]!.hand = [];
  });
}

function kill(s: FState, seat: number): FState {
  return clone(s, (t) => {
    const p = t.players[seat]!;
    p.alive = false;
    p.out = 'eliminated';
    p.idRevealed = true;
    for (const c of p.hand) {
      delete t.known[c];
      t.discard.push(c);
    }
    p.hand = [];
  });
}

describe('R-XMIT 傳遞', () => {
  it('R-XMIT-02/04/05：暗傳從下一位依方向詢問，全部拒收後繞回傳出者，必須收下並面朝上放進情報區', () => {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    let s = start({ ruleset: 'brisk', n: 4, hands: [[x]], deckTop: [pick(filler), pick(filler)] });
    expect(s.decision).toEqual({ k: 'main', seat: 0, after: false });
    s = act(s, 0, { t: 'end' });
    // 輕快：選牌之前先開 preXmit 回應點（K1），全員略過後才選牌
    expect(s.decision).toMatchObject({ k: 'window', point: 'preXmit', actor: 0 });
    s = passAll(s);
    expect(s.decision?.k).toBe('transmit');
    s = passAll(act(s, 0, { t: 'transmit', card: x, dir: 'cw' }));
    for (const seat of [1, 2, 3]) {
      expect(s.decision).toMatchObject({ k: 'receive', seat, canReject: true });
      s = act(s, seat, { t: 'reject' });
    }
    // 繞回傳出者：輕快先開「傳回」窗口，再宣告收下並開接收窗口
    expect(s.decision).toMatchObject({ k: 'window', point: 'back' });
    s = passAll(s);
    expect(s.players[0]!.area).toMatchObject([{ card: x, mode: 'sealed', origin: 0, sender: 0, via: 'xmit' }]);
    expect(s.decision).toEqual({ k: 'main', seat: 1, after: false });
  });

  it('R-XMIT-02：逆位的暗傳先到上一位', () => {
    const pick = picker('brisk');
    const x = pick((c) => c.intel.mode === 'sealed' && c.intel.dir === 'ccw' && !c.intel.markers.includes('redirect'));
    let s = start({ ruleset: 'brisk', n: 4, hands: [[x]], deckTop: [pick(filler), pick(filler)] });
    s = passAll(act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'ccw' }));
    expect(s.decision).toMatchObject({ k: 'receive', seat: 3, canReject: true });
  });

  it('R-XMIT-03：專遞交給指定的人；拒收時退回傳出者，傳出者必須收下', () => {
    const pick = picker('brisk');
    const x = pick((c) => c.intel.mode === 'courier');
    let s = start({ ruleset: 'brisk', n: 4, hands: [[x]], deckTop: [pick(filler), pick(filler)] });
    expect(hasLegal(s, 0, { t: 'end' })).toBe(true);
    s = act(s, 0, { t: 'end' });
    expect(hasLegal(s, 0, { t: 'transmit', card: x, target: 0 })).toBe(false);
    s = passAll(act(s, 0, { t: 'transmit', card: x, target: 2 }));
    expect(s.decision).toMatchObject({ k: 'receive', seat: 2, canReject: true });
    s = passAll(act(s, 2, { t: 'reject' }));
    expect(s.players[0]!.area.map((e) => [e.card, e.mode])).toEqual([[x, 'courier']]);
  });

  it('R-XMIT-06：已出局的玩家不是候選者', () => {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    let s = start({ ruleset: 'brisk', n: 4, hands: [[x]], deckTop: [pick(filler), pick(filler)] });
    s = kill(s, 1);
    s = passAll(act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' }));
    expect(s.decision).toMatchObject({ k: 'receive', seat: 2, canReject: true });
  });
});

describe('R-VIS 資訊可見性（RULES §10）', () => {
  it('暗傳只有傳出者看得到；明傳所有人看得到', () => {
    const pick = picker('brisk');
    const sealed = pick(and(sealedCw, single('tide')));
    const open = pick((c) => c.intel.mode === 'open' && !c.intel.markers.includes('redirect'));
    let s = start({ ruleset: 'brisk', n: 4, hands: [[sealed, open]], deckTop: [pick(filler), pick(filler)] });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: sealed, dir: 'cw' });
    expect(view(s, seatViewer(0)).xmit?.card).toBe(sealed);
    expect(view(s, seatViewer(1)).xmit?.card).toBeNull();
    expect(view(s, SPECTATOR).xmit?.card).toBeNull();
    expect(view(s, OMNISCIENT).xmit?.card).toBe(sealed);
    const ev = eventsOf(s).find((e) => e.t === 'transmit')!;
    expect(fogport.redact(ev, seatViewer(1))).toMatchObject({ card: null });
    assertNoLeak(s, eventsOf(s));

    let o = start({ ruleset: 'brisk', n: 4, hands: [[sealed, open]], deckTop: [pick(filler), pick(filler)] });
    o = act(act(o, 0, { t: 'end' }), 0, { t: 'transmit', card: open, dir: cardDef(open).intel.dir });
    expect(view(o, seatViewer(2)).xmit?.card).toBe(open);
    expect(view(o, SPECTATOR).xmit?.card).toBe(open);
  });

  it('手牌與身分：他人只看得到張數；蓋著的人物看不到', () => {
    const s = start({ ruleset: 'brisk', n: 4, chars: ['c05', 'c06', 'c07', 'c08'], hands: [['c000', 'c001']], deckTop: ['c002', 'c003'] });
    const v1 = view(s, seatViewer(1));
    expect(v1.players[0]!.handCount).toBe(4);
    expect(v1.players[0]!.hand).toEqual([]);
    expect(v1.players[0]!.identity).toBeNull();
    expect(v1.players[0]!.character).toBeNull();
    expect(v1.players[1]!.identity).not.toBeNull();
    expect(view(s, seatViewer(0)).players[0]!.hand).toHaveLength(4);
    assertNoLeak(s);
  });

  it('額外任務：只有本人與全知看得到；hiddenFacts 登記為 extra-mission', () => {
    const s = start({ ruleset: 'brisk', n: 4, extraMission: [null, 'c09', null, null] });
    expect(view(s, seatViewer(1)).players[1]!.extraMission).toBe('c09');
    expect(view(s, OMNISCIENT).players[1]!.extraMission).toBe('c09');
    for (const seat of [0, 2, 3]) expect(view(s, seatViewer(seat)).players[1]!.extraMission).toBeNull();
    expect(view(s, SPECTATOR).players[1]!.extraMission).toBeNull();
    expect(fogport.hiddenFacts(s)).toContainEqual({ id: 'extra-mission:1', token: 'c09', visibleTo: [1] });
    assertNoLeak(s);
  });

  it('性別、仇敵／雇主：公開，所有 viewer 都看得到', () => {
    const s = start({
      ruleset: 'brisk',
      n: 4,
      genders: ['male', null, 'female', null],
      bonds: [null, { kind: 'nemesis', seat: 2 }, null, null],
    });
    for (const viewer of [seatViewer(0), seatViewer(3), SPECTATOR]) {
      const v = view(s, viewer);
      expect(v.players.map((p) => p.gender)).toEqual(['male', null, 'female', null]);
      expect(v.players[1]!.bond).toEqual({ kind: 'nemesis', seat: 2 });
    }
  });

  it('移出遊戲的牌：只有 knownBy 的座位看得到 token；檢視中的牌只有檢視者看得到', () => {
    const pick = picker('brisk');
    const a = pick(filler);
    const b = pick(filler);
    const s = clone(start({ ruleset: 'brisk', n: 4, deckTop: [pick(filler), pick(filler)] }), (t) => {
      t.exile.push({ card: a, knownBy: [1, 2] });
      t.deck = t.deck.filter((c) => c !== a && c !== b);
      t.looks.push({ seat: 3, zone: 'deck', owner: null, cards: [b] });
      t.known[b] = [3];
    });
    expect(view(s, seatViewer(1)).exile).toEqual([a]);
    expect(view(s, seatViewer(0)).exile).toEqual([null]);
    expect(view(s, SPECTATOR).exile).toEqual([null]);
    expect(view(s, seatViewer(3)).looks).toEqual([{ seat: 3, zone: 'deck', owner: null, cards: [b] }]);
    expect(view(s, seatViewer(0)).looks).toEqual([]);
    assertNoLeak(s);
    expect(fogport.hiddenFacts(s)).toEqual(
      expect.arrayContaining([
        { id: 'exile:0', token: a, visibleTo: [1, 2] },
        { id: `look:3:${b}`, token: b, visibleTo: [3] },
      ]),
    );
  });

  it('誰在回應窗口提交或略過：只有自己知道', () => {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    let s = start({ ruleset: 'brisk', n: 4, hands: [[x]], deckTop: [pick(filler), pick(filler)] });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = act(s, 2, { t: 'pass' });
    const d1 = view(s, seatViewer(1)).decision;
    const d2 = view(s, seatViewer(2)).decision;
    expect(d1).toMatchObject({ k: 'window', mine: null, seats: [0, 1, 2, 3] });
    expect(d2).toMatchObject({ k: 'window', mine: { t: 'pass' }, seats: [0, 1, 2, 3] });
    expect(eventsOf(s)).toEqual([]);
  });
});

describe('R-RESP 回應與結算堆疊', () => {
  it('§5.1：同時提交時，從行動者下一位依方向取最先輪到的人；其他人的牌退回手中、不公開', () => {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const b2 = pick(effect('burn'));
    const b3 = pick(effect('burn'));
    const fa = pick(and(single('forgery')));
    const fb = pick(and(single('forgery')));
    let s = start({
      ruleset: 'brisk',
      n: 4,
      hands: [[x], [], [b2], [b3]],
      areas: [[{ card: fb }], [{ card: fa }]],
      deckTop: [pick(filler), pick(filler)],
    });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    const events: FEvent[] = [];
    s = act(s, 3, { t: 'play', card: b3, targets: [0], ref: fb });
    s = act(s, 2, { t: 'play', card: b2, targets: [1], ref: fa });
    s = act(s, 1, { t: 'pass' });
    s = act(s, 0, { t: 'pass' });
    events.push(...eventsOf(s));
    expect(events.find((e) => e.t === 'window-closed')).toMatchObject({ responder: 2 });
    expect(s.stack.map((i) => i.card)).toEqual([b2]);
    expect(s.players[3]!.hand).toEqual([b3]);
    expect(JSON.stringify(events)).not.toContain(b3);
    // 新窗口讓所有人回應堆疊最上層；全部略過後結算焚毀
    expect(s.decision).toMatchObject({ k: 'window', actor: 2 });
    s = passAll(s);
    expect(s.players[1]!.area).toEqual([]);
    expect(s.players[0]!.area.map((e) => e.card)).toEqual([fb]);
    expect(s.decision).toMatchObject({ k: 'receive', seat: 1, canReject: true });
  });

  it('R-RESP-01/02：後進先出；作廢的目標是最上層，作廢可以被作廢', () => {
    const pick = picker('brisk');
    const f = pick(single('forgery'));
    const burn = pick(effect('burn'));
    const v0 = pick(effect('void'));
    const v1 = pick(effect('void'));
    let s = start({
      ruleset: 'brisk',
      n: 4,
      hands: [[burn, v0], [v1]],
      areas: [[], [{ card: f }]],
      deckTop: [pick(filler), pick(filler)],
    });
    s = act(s, 0, { t: 'play', card: burn, targets: [1], ref: f });
    s = respond(s, [[1, { t: 'play', card: v1 }]]);
    s = respond(s, [[0, { t: 'play', card: v0 }]]);
    expect(s.stack.map((i) => i.card)).toEqual([burn, v1, v0]);
    s = passAll(s);
    expect(s.players[1]!.area).toEqual([]);
    expect(s.discard).toEqual(expect.arrayContaining([f, burn, v0, v1]));
    expect(s.decision).toEqual({ k: 'main', seat: 0, after: false });

    // 沒有反作廢時，焚毀被作廢，情報留著
    let t = start({
      ruleset: 'brisk',
      n: 4,
      hands: [[burn], [v1]],
      areas: [[], [{ card: f }]],
      deckTop: [pick(filler), pick(filler)],
    });
    t = act(t, 0, { t: 'play', card: burn, targets: [1], ref: f });
    t = passAll(respond(t, [[1, { t: 'play', card: v1 }]]));
    expect(t.players[1]!.area.map((e) => e.card)).toEqual([f]);
  });

  it('R-RESP-02：在傳遞回應點打出的牌也能被作廢；經典的作廢只能回應他人的牌', () => {
    for (const ruleset of ['brisk', 'classic'] as const) {
      const pick = picker(ruleset);
      const x = pick(and(sealedCw, single('tide')));
      const lock = pick(effect('lock'));
      const v0 = pick(effect('void'));
      const v1 = pick(effect('void'));
      let s = start({ ruleset, n: 4, hands: [[x, lock, v0], [v1]], deckTop: [pick(filler), pick(filler)] });
      s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
      s = respond(s, [[0, { t: 'play', card: lock, targets: [1] }]]);
      // 自己的鎖定放上堆疊後：輕快可以自己作廢；經典不行（只能回應他人）
      expect(hasLegal(s, 0, { t: 'play', card: v0 })).toBe(ruleset === 'brisk');
      expect(hasLegal(s, 1, { t: 'play', card: v1 })).toBe(true);
      s = respond(s, [[1, { t: 'play', card: v1 }]]);
      s = passAll(s);
      // 鎖定被作廢：座位 1 不是必須收下
      expect(s.decision).toMatchObject({ k: 'receive', seat: 1, canReject: true });
    }
  });

  it('R-RESP-03：經典「必須收下」壓過「略過」，不論結算順序', () => {
    for (const order of ['skip-first', 'lock-first'] as const) {
      const pick = picker('classic');
      const x = pick(and(sealedCw, single('tide')));
      const skip = pick(effect('skip'));
      const lock = pick(effect('lock'));
      let s = start({ ruleset: 'classic', n: 4, hands: [[x, lock], [skip]], deckTop: [pick(filler), pick(filler)] });
      s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
      const skipPlay: [number, FCmd] = [1, { t: 'play', card: skip, targets: [1] }];
      const lockPlay: [number, FCmd] = [0, { t: 'play', card: lock, targets: [1] }];
      s = respond(s, [order === 'skip-first' ? skipPlay : lockPlay]);
      s = respond(s, [order === 'skip-first' ? lockPlay : skipPlay]);
      s = passAll(s);
      expect(s.decision).toMatchObject({ k: 'receive', seat: 1, canReject: false });
    }
  });

  it('R-RESP-05：輕快在傳遞過程中只有回應點①②（拒收繞回時另有傳回）；經典另有「抵達」', () => {
    for (const ruleset of ['brisk', 'classic'] as const) {
      const pick = picker(ruleset);
      const x = pick(and(sealedCw, single('tide')));
      let s = start({ ruleset, n: 4, hands: [[x]], deckTop: [pick(filler), pick(filler)] });
      const points: string[] = [];
      s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
      const evs: FEvent[] = [...eventsOf(s)];
      s = passAll(s, evs);
      s = act(s, 1, { t: 'accept' });
      evs.push(...eventsOf(s));
      s = passAll(s, evs);
      for (const e of evs) if (e.t === 'window') points.push(e.point);
      expect(points).toEqual(ruleset === 'brisk' ? ['xmit', 'recv'] : ['xmit', 'arrive', 'recv']);
    }
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    let s = start({ ruleset: 'brisk', n: 3, hands: [[x]], deckTop: [pick(filler), pick(filler)] });
    s = passAll(act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' }));
    s = act(s, 1, { t: 'reject' });
    s = act(s, 2, { t: 'reject' });
    expect(s.decision).toMatchObject({ k: 'window', point: 'back' });
  });

  it('退件：使自願的收下無效，情報繼續傳；不能用在必須收下的情況，也不能自己退自己', () => {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const ret = pick(effect('cancelRecv'));
    const ret1 = pick(effect('cancelRecv'));
    let s = start({ ruleset: 'brisk', n: 4, hands: [[x], [ret1], [], [ret]], deckTop: [pick(filler), pick(filler)] });
    s = passAll(act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' }));
    s = act(s, 1, { t: 'accept' });
    expect(hasLegal(s, 3, { t: 'play', card: ret })).toBe(true);
    expect(hasLegal(s, 1, { t: 'play', card: ret1 })).toBe(false);
    s = passAll(respond(s, [[3, { t: 'play', card: ret }]]));
    expect(s.players[1]!.area).toEqual([]);
    expect(s.players[1]!.rejectsThisTurn).toBe(0);
    expect(s.decision).toMatchObject({ k: 'receive', seat: 2, canReject: true });

    // 繞回傳出者的收下是強制的，退件不能用
    let t = start({ ruleset: 'brisk', n: 3, hands: [[x], [ret1], []], deckTop: [pick(filler), pick(filler)] });
    t = passAll(act(act(t, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' }));
    t = act(act(t, 1, { t: 'reject' }), 2, { t: 'reject' });
    t = respond(t, []); // 傳回窗口全部略過，接著是傳出者被迫收下的接收窗口
    expect(t.decision).toMatchObject({ k: 'window', point: 'recv' });
    expect(hasLegal(t, 1, { t: 'play', card: ret1 })).toBe(false);
  });
});

describe('R-WIN 勝負', () => {
  it('R-WIN-02/03：複合情報同時計入兩類；全隊獲勝，已出局的隊友也算', () => {
    const pick = picker('brisk');
    const k = pick((c) => c.intel.classes.length === 2 && c.intel.mode !== 'courier' && (c.intel.dir === 'cw' || c.intel.markers.includes('redirect')));
    let s = start({
      ruleset: 'brisk',
      n: 4,
      hands: [[k]],
      areas: [[], [{ card: pick(single('amber')) }, { card: pick(single('amber')) }]],
      deckTop: [pick(filler), pick(filler)],
    });
    s = kill(s, 3);
    s = passAll(act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: k, dir: 'cw' }));
    s = passAll(act(s, 1, { t: 'accept' }));
    expect(s.end?.reason).toBe('faction');
    expect(s.end?.winners).toEqual([1, 3]);
    expect(fogport.outcome(s)!.seats.map((x) => x.result)).toEqual(['loss', 'win', 'loss', 'win']);
    expect(fogport.pending(s)).toEqual([]);
  });

  it('R-WIN-04：同時達成勝利與出局——輕快勝利優先，經典先判出局', () => {
    for (const ruleset of ['brisk', 'classic'] as const) {
      const pick = picker(ruleset);
      const f = pick(and(sealedCw, single('forgery')));
      let s = start({
        ruleset,
        n: 4,
        factions: ['tide', 'drifter', 'tide', 'amber'],
        chars: [null, 'c17', null, null],
        hands: [[f]],
        areas: [
          [],
          [
            { card: pick(single('tide')) },
            { card: pick(single('amber')) },
            { card: pick(single('tide')) },
            { card: pick(single('forgery')) },
            { card: pick(single('forgery')) },
          ],
        ],
        deckTop: [pick(filler), pick(filler)],
      });
      s = passAll(act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: f, dir: 'cw' }));
      s = passAll(act(s, 1, { t: 'accept' }));
      if (ruleset === 'brisk') {
        expect(s.end).toMatchObject({ reason: 'drifter', winners: [1] });
      } else {
        expect(s.end).toBeNull();
        expect(s.players[1]!.out).toBe('eliminated');
        // 經典：傳遞後還可以再出牌
        expect(s.decision).toEqual({ k: 'main', seat: 0, after: true });
      }
    }
  });

  it('R-WIN-05：輕快的游離者另可用 6 張真情報獲勝', () => {
    const pick = picker('brisk');
    const t = pick(and(sealedCw, single('tide')));
    const area = [single('tide'), single('tide'), single('tide'), single('amber'), single('amber')].map((p) => ({ card: pick(p) }));
    let s = start({
      ruleset: 'brisk',
      n: 4,
      factions: ['tide', 'drifter', 'tide', 'amber'],
      hands: [[t]],
      areas: [[], area],
      deckTop: [pick(filler), pick(filler)],
    });
    s = passAll(act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: t, dir: 'cw' }));
    s = passAll(act(s, 1, { t: 'accept' }));
    expect(s.end).toMatchObject({ reason: 'drifter', winners: [1] });
    expect(fogport.outcome(s)!.seats.find((x) => x.seat === 1)!.team).toBe('drifter:1');
  });

  it('R-WIN-07：輕快只剩一人存活時，該玩家單獨獲勝', () => {
    const pick = picker('brisk');
    const f = pick(and(sealedCw, single('forgery')));
    let s = start({
      ruleset: 'brisk',
      n: 3,
      hands: [[f]],
      areas: [[], [], [{ card: pick(single('forgery')) }, { card: pick(single('forgery')) }]],
      deckTop: [pick(filler), pick(filler)],
    });
    s = kill(s, 1);
    s = passAll(act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: f, dir: 'cw' }));
    s = passAll(act(s, 2, { t: 'accept' }));
    expect(s.end).toMatchObject({ reason: 'last', winners: [0] });
  });
});

describe('R-ELIM 出局與被淘汰', () => {
  it('R-ELIM-01/04：偽報達 3 張即出局、公開身分；記錄責任歸屬；經典棄掉情報區，輕快保留', () => {
    for (const ruleset of ['brisk', 'classic'] as const) {
      const pick = picker(ruleset);
      const f = pick(and(sealedCw, single('forgery')));
      const keep = pick(filler);
      let s = start({
        ruleset,
        n: 5,
        hands: [[f], [keep]],
        areas: [[], [{ card: pick(single('forgery')) }, { card: pick(single('forgery')) }]],
        deckTop: [pick(filler), pick(filler)],
      });
      s = passAll(act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: f, dir: 'cw' }));
      const { state, events } = collect(s, [[1, { t: 'accept' }]]);
      s = passAll(state, events);
      expect(events.find((e) => e.t === 'eliminated')).toMatchObject({ seat: 1, by: 0, order: 1 });
      expect(s.elims).toMatchObject([{ seat: 1, order: 1, by: 0, cause: { kind: 'intel', seat: 0 }, hadTrue: 0, rescued: false }]);
      expect(s.players[1]!.hand).toEqual([]);
      expect(s.discard).toContain(keep);
      expect(view(s, seatViewer(2)).players[1]!.identity).not.toBeNull();
      expect(s.players[1]!.area.length).toBe(ruleset === 'brisk' ? 3 : 0);
    }
  });

  it('R-ELIM-03：經典無牌可傳就被淘汰，不算出局；輕快改從牌堆頂取一張傳出', () => {
    const pc = picker('classic');
    let c = start({ ruleset: 'classic', n: 4, deckTop: [pc(filler), pc(filler)] });
    c = emptyHand(c, 0);
    const { state, events } = collect(c, [[0, { t: 'end' }]]);
    expect(state.players[0]!.out).toBe('knocked-out');
    expect(events.some((e) => e.t === 'eliminated')).toBe(false);
    expect(state.elims).toEqual([]);
    expect(state.decision).toEqual({ k: 'main', seat: 1, after: false });

    const pb = picker('brisk');
    const top = pb(filler);
    let b = start({ ruleset: 'brisk', n: 4, deckTop: [pb(filler), pb(filler), top] });
    b = passAll(act(emptyHand(b, 0), 0, { t: 'end' }));
    expect(b.decision).toEqual({ k: 'transmit', seat: 0 });
    expect(b.players[0]!.hand).toEqual([top]);
  });
});

describe('R-TURN 回合流程', () => {
  it('輕快：回合結束棄到手牌上限 6', () => {
    const pick = picker('brisk');
    const x = pick((c) => c.intel.mode === 'courier');
    const hand = [x, ...Array.from({ length: 5 }, () => pick())];
    let s = start({ ruleset: 'brisk', n: 4, hands: [hand], deckTop: [pick(filler), pick(filler)] });
    expect(s.players[0]!.hand).toHaveLength(8);
    s = passAll(act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, target: 1 }));
    s = passAll(act(s, 1, { t: 'accept' }));
    expect(s.decision).toEqual({ k: 'discard', seat: 0 });
    s = act(s, 0, { t: 'discard', card: s.players[0]!.hand[0]! });
    expect(s.players[0]!.hand).toHaveLength(6);
    expect(s.decision).toEqual({ k: 'main', seat: 1, after: false });
  });

  it('經典：沒有手牌上限，起始 3 張；輕快起始 2 張', () => {
    const b = fogport.setup('fogport/brisk@1', {}, 5, new Uint8Array(32));
    const c = fogport.setup('fogport/classic@1', {}, 5, new Uint8Array(32));
    expect(b.players.map((p) => p.hand.length)).toEqual([2, 2, 2, 2, 2]);
    expect(c.players.map((p) => p.hand.length)).toEqual([3, 3, 3, 3, 3]);
    expect(b.players[0]!.options).toHaveLength(3);
    expect(c.players[0]!.options).toHaveLength(2);
  });

  it('人數範圍：輕快 3–7、經典 4–9；性別快照寫入 PState.gender', () => {
    expect(() => fogport.setup('fogport/brisk@1', {}, 8, new Uint8Array(32))).toThrow();
    expect(() => fogport.setup('fogport/classic@1', {}, 3, new Uint8Array(32))).toThrow();
    expect(() => fogport.setup('fogport/classic@1', {}, 9, new Uint8Array(32))).not.toThrow();
    const s = fogport.setup('fogport/brisk@1', {}, 3, new Uint8Array(32), [
      { attributes: { gender: 'male' } },
      { attributes: {} },
      { attributes: { gender: 'female' } },
    ]);
    expect(s.players.map((p) => p.gender)).toEqual(['male', null, 'female']);
    expect(fogport.setup('fogport/brisk@1', {}, 3, new Uint8Array(32)).players.map((p) => p.gender)).toEqual([null, null, null]);
  });
});

describe('R-CHAR 人物', () => {
  it('選人物：全部選完才一起公開，選擇蓋牌的除外', () => {
    let s = fogport.setup('fogport/brisk@1', {}, 3, new Uint8Array(32));
    const [a, b, c] = s.players.map((p) => p.options[0]!);
    s = act(s, 0, { t: 'pick', character: a!, faceUp: true });
    expect(view(s, seatViewer(1)).players[0]!.character).toBeNull();
    expect(fogport.redact(eventsOf(s)[0]!, seatViewer(1))).toEqual({ t: 'picked', seat: 0, character: null });
    // 固定人物只能翻開：蓋牌選項只會出現在有隱／顯切換的人物
    const covered = legalFor(s, 1).find((m) => m.t === 'pick' && !m.faceUp);
    expect(covered).toBeDefined();
    expect(legalFor(s, 1).filter((m) => m.t === 'pick' && m.character !== (covered as { character: string }).character && !m.faceUp)).toEqual([]);
    s = act(s, 1, covered!);
    s = act(s, 2, { t: 'pick', character: c!, faceUp: true });
    const v = view(s, seatViewer(1));
    expect(v.players[0]!.character).toBe(a);
    expect(v.players[2]!.character).toBe(c);
    expect(b).toBeDefined();
  });
});

describe('P-SEC-02 錯誤訊息不洩漏隱藏資訊', () => {
  it('打出別人手上的牌與打出牌堆裡的牌，得到相同的錯誤碼', () => {
    const pick = picker('brisk');
    const inOther = pick(filler);
    const inDeck = pick(filler);
    const s = start({ ruleset: 'brisk', n: 4, hands: [[], [inOther]], deckTop: [pick(filler), pick(filler), inDeck] });
    const a = fogport.apply(s, 0, { t: 'play', card: inOther });
    const b = fogport.apply(s, 0, { t: 'play', card: inDeck });
    expect(a).toEqual(b);
    expect(a).toMatchObject({ ok: false, code: 'illegal' });
    expect(fogport.apply(s, 1, { t: 'end' })).toMatchObject({ ok: false, code: 'not-pending' });
    expect(fogport.apply(s, 0, { t: 'end', extra: 1 } as never)).toMatchObject({ ok: false, code: 'bad-command' });
  });
});

describe('D-RULE-21 出牌階段動作上限', () => {
  it('每回合出牌階段最多 8 次動作，之後只能結束出牌', () => {
    const pick = picker('classic');
    const hand = Array.from({ length: 8 }, () => pick(effect('lock')));
    let s = start({ ruleset: 'classic', n: 9, hands: [hand], deckTop: Array.from({ length: 4 }, () => pick(filler)) });
    for (let i = 0; i < 8; i++) {
      const c = s.players[0]!.hand.find((k) => cardDef(k).action === 'lock')!;
      s = passAll(act(s, 0, { t: 'play', card: c, targets: [i + 1] }));
    }
    expect(s.plays).toBe(8);
    expect(s.turnLocks).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(legalFor(s, 0)).toEqual([{ t: 'end' }]);
  });
});

describe('legal 只含合法指令', () => {
  it('所有 legal 指令都能被 apply 接受（兩個規則組的開局與傳遞中）', () => {
    for (const ruleset of ['brisk', 'classic'] as const) {
      const pick = picker(ruleset);
      const x = pick(and(sealedCw, single('forgery')));
      let s = start({ ruleset, n: 4, hands: [[x, pick(effect('burn')), pick(effect('void'))]], deckTop: [pick(filler), pick(filler)] });
      for (let guard = 0; guard < 6 && s.decision && !s.end; guard++) {
        for (const seat of fogport.pending(s).map((p) => p.seat))
          for (const c of legalFor(s, seat)) expect(fogport.apply(s, seat, c).ok).toBe(true);
        const p = fogport.pending(s)[0]!;
        s = act(s, p.seat, fogport.onTimeout(s, p));
      }
    }
  });
});
