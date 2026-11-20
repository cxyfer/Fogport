import { cardDef, type CardDef } from '@fogport/content';
import { OMNISCIENT, SPECTATOR, seatViewer } from '@platform/game-sdk';
import { describe, expect, it } from 'vitest';
import { fogport } from '../module';
import type { FEvent, FState } from '../types';
import { view } from '../view';
import { act, collect, eventsOf, hasLegal, legalFor, passAll, picker, respond, start } from './kit';

const single = (cls: 'tide' | 'amber' | 'forgery') => (c: CardDef) =>
  c.intel.classes.length === 1 && c.intel.classes[0] === cls && !c.intel.markers.includes('encrypted');
const sealedCw = (c: CardDef) => c.intel.mode === 'sealed' && c.intel.dir === 'cw';
const and =
  (...ps: Array<(c: CardDef) => boolean>) =>
  (c: CardDef) =>
    ps.every((p) => p(c));
const action = (a: string) => (c: CardDef) => c.action === a;
/** 不會在 fixture 中被意外打出的填充牌 */
const filler = action('dispatch');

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
    p.faceUp = true;
    p.charPublic = true;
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
    expect(s.decision?.k).toBe('transmit');
    s = passAll(act(s, 0, { t: 'transmit', card: x, dir: 'cw' }));
    for (const seat of [1, 2, 3]) {
      expect(s.decision).toEqual({ k: 'receive', seat, canReject: true });
      s = act(s, seat, { t: 'reject' });
    }
    // 繞回傳出者：直接宣告收下，接著是接收宣告的回應窗口
    expect(s.decision?.k).toBe('window');
    s = passAll(s);
    expect(s.players[0]!.area).toEqual([{ card: x, mode: 'sealed', origin: 0, sender: 0 }]);
    expect(s.decision).toEqual({ k: 'main', seat: 1, after: false });
  });

  it('R-XMIT-02：逆位的暗傳先到上一位', () => {
    const pick = picker('brisk');
    const x = pick((c) => c.intel.mode === 'sealed' && c.intel.dir === 'ccw' && !c.intel.markers.includes('redirect'));
    let s = start({ ruleset: 'brisk', n: 4, hands: [[x]], deckTop: [pick(filler), pick(filler)] });
    s = passAll(act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'ccw' }));
    expect(s.decision).toEqual({ k: 'receive', seat: 3, canReject: true });
  });

  it('R-XMIT-03：專遞交給指定的人；拒收時退回傳出者，傳出者必須收下', () => {
    const pick = picker('brisk');
    const x = pick((c) => c.intel.mode === 'courier');
    let s = start({ ruleset: 'brisk', n: 4, hands: [[x]], deckTop: [pick(filler), pick(filler)] });
    expect(hasLegal(s, 0, { t: 'end' })).toBe(true);
    s = act(s, 0, { t: 'end' });
    expect(hasLegal(s, 0, { t: 'transmit', card: x, target: 0 })).toBe(false);
    s = passAll(act(s, 0, { t: 'transmit', card: x, target: 2 }));
    expect(s.decision).toEqual({ k: 'receive', seat: 2, canReject: true });
    s = passAll(act(s, 2, { t: 'reject' }));
    expect(s.players[0]!.area.map((e) => [e.card, e.mode])).toEqual([[x, 'courier']]);
  });

  it('R-XMIT-06：已出局的玩家不是候選者', () => {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    let s = start({ ruleset: 'brisk', n: 4, hands: [[x]], deckTop: [pick(filler), pick(filler)] });
    s = kill(s, 1);
    s = passAll(act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' }));
    expect(s.decision).toEqual({ k: 'receive', seat: 2, canReject: true });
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

    let o = start({ ruleset: 'brisk', n: 4, hands: [[sealed, open]], deckTop: [pick(filler), pick(filler)] });
    o = act(act(o, 0, { t: 'end' }), 0, { t: 'transmit', card: open, dir: cardDef(open).intel.dir });
    expect(view(o, seatViewer(2)).xmit?.card).toBe(open);
    expect(view(o, SPECTATOR).xmit?.card).toBe(open);
  });

  it('手牌與身分：他人只看得到張數；蓋著的人物看不到', () => {
    const s = start({ ruleset: 'brisk', n: 4, hands: [['c000', 'c001']], deckTop: ['c002', 'c003'] });
    const v1 = view(s, seatViewer(1));
    expect(v1.players[0]!.handCount).toBe(4);
    expect(v1.players[0]!.hand).toEqual([]);
    expect(v1.players[0]!.identity).toBeNull();
    expect(v1.players[0]!.character).toBeNull();
    expect(v1.players[1]!.identity).not.toBeNull();
    expect(view(s, seatViewer(0)).players[0]!.hand).toHaveLength(4);
  });

  it('任務達成旗標：人物蓋著時只有自己（與全知）看得到，公開後才對所有人可見', () => {
    // h02 的機密任務是 hand7；輕快開局人物蓋著。旗標不分陣營都會設，所以它會洩漏「蓋著的人物是 hand7」
    // 與「對局還在進行，所以不是游離者」
    const base = start({ ruleset: 'brisk', n: 4, chars: ['h01', 'h02', 'h03', 'h05'], factions: ['tide', 'amber', 'tide', 'amber'] });
    const s = clone(base, (t) => {
      t.players[1]!.missionMet = true;
    });
    expect(s.players[1]!.charPublic).toBe(false);
    expect(view(s, seatViewer(1)).players[1]!.missionMet).toBe(true);
    expect(view(s, OMNISCIENT).players[1]!.missionMet).toBe(true);
    for (const seat of [0, 2, 3]) expect(view(s, seatViewer(seat)).players[1]!.missionMet).toBe(false);
    expect(view(s, SPECTATOR).players[1]!.missionMet).toBe(false);
    // 人物公開（翻開）之後，他人也看得到
    const open = clone(s, (t) => {
      t.players[1]!.charPublic = true;
      t.players[1]!.faceUp = true;
    });
    expect(view(open, seatViewer(0)).players[1]!.missionMet).toBe(true);
    // 蓋著的人物與旗標不能讓兩個只差在「他人人物是不是 hand7」的 state 對同一位 viewer 產生不同的 view
    const other = clone(s, (t) => {
      t.players[1]!.missionMet = false;
      t.players[1]!.options = t.players[1]!.options.map((o) => (o === 'h02' ? 'h04' : o));
      t.players[1]!.character = 'h04';
    });
    expect(JSON.stringify(view(s, seatViewer(0)))).toBe(JSON.stringify(view(other, seatViewer(0))));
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
    const b2 = pick(action('blockade'));
    const b3 = pick(action('blockade'));
    let s = start({ ruleset: 'brisk', n: 4, hands: [[x], [], [b2], [b3]], deckTop: [pick(filler), pick(filler)] });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    const events: FEvent[] = [];
    s = act(s, 3, { t: 'play', card: b3, target: 1 });
    s = act(s, 2, { t: 'play', card: b2, target: 1 });
    s = act(s, 1, { t: 'pass' });
    s = act(s, 0, { t: 'pass' });
    events.push(...eventsOf(s));
    expect(events.find((e) => e.t === 'window-closed')).toMatchObject({ responder: 2 });
    expect(s.stack.map((i) => i.card)).toEqual([b2]);
    expect(s.players[3]!.hand).toEqual([b3]);
    expect(JSON.stringify(events)).not.toContain(b3);
    // 新窗口讓所有人回應堆疊最上層；全部略過後結算封鎖，座位 1 被略過
    expect(s.decision).toMatchObject({ k: 'window', actor: 2 });
    s = passAll(s);
    expect(s.decision).toEqual({ k: 'receive', seat: 2, canReject: true });
  });

  it('R-RESP-01/02：後進先出；作廢的目標是最上層，作廢可以被作廢', () => {
    const pick = picker('brisk');
    const a = pick(single('amber'));
    const burn = pick(action('burn'));
    const v0 = pick(action('void'));
    const v1 = pick(action('void'));
    let s = start({
      ruleset: 'brisk',
      n: 4,
      hands: [[burn, v0], [v1]],
      areas: [[], [{ card: a }]],
      deckTop: [pick(filler), pick(filler)],
    });
    s = act(s, 0, { t: 'play', card: burn, target: 1, ref: a });
    s = respond(s, [[1, { t: 'play', card: v1 }]]);
    s = respond(s, [[0, { t: 'play', card: v0 }]]);
    expect(s.stack.map((i) => i.card)).toEqual([burn, v1, v0]);
    s = passAll(s);
    expect(s.players[1]!.area).toEqual([]);
    expect(s.discard).toEqual(expect.arrayContaining([a, burn, v0, v1]));
    expect(s.decision).toEqual({ k: 'main', seat: 0, after: false });

    // 沒有反作廢時，焚毀被作廢，情報留著
    let t = start({
      ruleset: 'brisk',
      n: 4,
      hands: [[burn], [v1]],
      areas: [[], [{ card: a }]],
      deckTop: [pick(filler), pick(filler)],
    });
    t = act(t, 0, { t: 'play', card: burn, target: 1, ref: a });
    t = passAll(respond(t, [[1, { t: 'play', card: v1 }]]));
    expect(t.players[1]!.area.map((e) => e.card)).toEqual([a]);
  });

  it('R-RESP-03/04：經典「必須收下」壓過「略過」；輕快一律後發先至', () => {
    for (const ruleset of ['brisk', 'classic'] as const) {
      const pick = picker(ruleset);
      const x = pick(and(sealedCw, single('tide')));
      const blk = pick(action('blockade'));
      const rush = pick(action('rush'));
      let s = start({ ruleset, n: 4, hands: [[x], [blk], [], [rush]], deckTop: [pick(filler), pick(filler)] });
      s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
      s = respond(s, [[1, { t: 'play', card: blk, target: 1 }]]);
      s = respond(s, [[3, { t: 'play', card: rush, target: 1 }]]);
      s = passAll(s);
      if (ruleset === 'brisk') {
        // 急件先結算、封鎖後結算 → 封鎖生效
        expect(s.decision).toEqual({ k: 'receive', seat: 2, canReject: true });
      } else {
        s = passAll(s); // 經典的抵達窗口
        expect(s.decision).toEqual({ k: 'receive', seat: 1, canReject: false });
      }
    }
  });

  it('R-RESP-05：輕快在傳遞過程中只有回應點①②；經典另有「抵達」', () => {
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
  });

  it('退件：使自願的收下無效，情報繼續傳；不能用在必須收下的情況', () => {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const ret = pick(action('return'));
    let s = start({ ruleset: 'brisk', n: 4, hands: [[x], [], [], [ret]], deckTop: [pick(filler), pick(filler)] });
    s = passAll(act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' }));
    s = act(s, 1, { t: 'accept' });
    expect(hasLegal(s, 3, { t: 'play', card: ret })).toBe(true);
    s = passAll(respond(s, [[3, { t: 'play', card: ret }]]));
    expect(s.players[1]!.area).toEqual([]);
    expect(s.decision).toEqual({ k: 'receive', seat: 2, canReject: true });
  });

  it('攔截：改由回應者收下', () => {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const icp = pick(action('intercept'));
    let s = start({ ruleset: 'brisk', n: 4, hands: [[x], [], [], [icp]], deckTop: [pick(filler), pick(filler)] });
    s = passAll(act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' }));
    s = act(s, 1, { t: 'accept' });
    s = passAll(respond(s, [[3, { t: 'play', card: icp }]]));
    expect(s.players[1]!.area).toEqual([]);
    expect(s.players[3]!.area.map((e) => e.card)).toEqual([x]);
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
        chars: ['h01', 'h03', 'h05', 'h09'],
        hands: [[f]],
        areas: [
          [],
          [
            { card: pick(single('tide')) },
            { card: pick(single('amber')) },
            { card: pick(single('forgery')) },
            { card: pick(single('forgery')) },
          ],
        ],
        deckTop: [pick(filler), pick(filler)],
      });
      s = passAll(act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: f, dir: 'cw' }));
      s = passAll(s);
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
      s = passAll(s);
      const { state, events } = collect(s, [[1, { t: 'accept' }]]);
      s = passAll(state, events);
      expect(events.find((e) => e.t === 'eliminated')).toMatchObject({ seat: 1, by: 0 });
      expect(s.players[0]!.elimBy).toBe(1);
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
    expect(state.decision).toEqual({ k: 'main', seat: 1, after: false });

    const pb = picker('brisk');
    const top = pb(filler);
    let b = start({ ruleset: 'brisk', n: 4, deckTop: [pb(filler), pb(filler), top] });
    b = act(emptyHand(b, 0), 0, { t: 'end' });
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

  it('人數範圍：輕快 3–7、經典 4–9', () => {
    expect(() => fogport.setup('fogport/brisk@1', {}, 8, new Uint8Array(32))).toThrow();
    expect(() => fogport.setup('fogport/classic@1', {}, 3, new Uint8Array(32))).toThrow();
    expect(() => fogport.setup('fogport/classic@1', {}, 9, new Uint8Array(32))).not.toThrow();
  });
});

describe('R-CHAR 人物', () => {
  it('選人物：全部選完才一起公開，選擇蓋牌的除外', () => {
    let s = fogport.setup('fogport/brisk@1', {}, 3, new Uint8Array(32));
    const [a, b, c] = s.players.map((p) => p.options[0]!);
    s = act(s, 0, { t: 'pick', character: a!, faceUp: true });
    expect(view(s, seatViewer(1)).players[0]!.character).toBeNull();
    expect(fogport.redact(eventsOf(s)[0]!, seatViewer(1))).toEqual({ t: 'picked', seat: 0, character: null });
    s = act(s, 1, { t: 'pick', character: b!, faceUp: false });
    s = act(s, 2, { t: 'pick', character: c!, faceUp: true });
    const v = view(s, seatViewer(1));
    expect(v.players[0]!.character).toBe(a);
    expect(v.players[2]!.character).toBe(c);
    expect(view(s, seatViewer(0)).players[1]!.character).toBeNull();
  });

  it('輕快狀態技：顯技只能在翻開時用，用後蓋回；隱技只能在蓋著時用，用後翻開', () => {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    let s = start({
      ruleset: 'brisk',
      n: 4,
      chars: ['h16', 'h01', 'h05', 'h09'],
      hands: [[x]],
      deckTop: [pick(filler), pick(filler), pick(filler)],
    });
    const bouquet = { t: 'skill' as const, skill: 'h16.bouquet' };
    expect(hasLegal(s, 0, bouquet)).toBe(false);
    s = act(s, 0, { t: 'reveal' });
    expect(hasLegal(s, 0, bouquet)).toBe(true);
    s = passAll(act(s, 0, bouquet));
    expect(s.players[0]!.faceUp).toBe(false);
    expect(s.players[0]!.charPublic).toBe(true);
    expect(s.players[0]!.hand).toHaveLength(4);
    expect(hasLegal(s, 0, bouquet)).toBe(false);

    // 隱技：座位 1 在傳出宣告時用「搭線」偷看暗傳
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = respond(s, [[1, { t: 'skill', skill: 'h01.tap' }]]);
    s = passAll(s);
    expect(s.players[1]!.faceUp).toBe(true);
    expect(view(s, seatViewer(1)).xmit?.card).toBe(x);
    expect(view(s, seatViewer(2)).xmit?.card).toBeNull();
    expect(view(s, seatViewer(2)).players[1]!.character).toBe('h01');
  });

  it('經典限定技：整局只能用一次', () => {
    const pick = picker('classic');
    let s = start({ ruleset: 'classic', n: 4, chars: ['h04', 'h01', 'h03', 'h05'], deckTop: [pick(filler), pick(filler)] });
    const note = { t: 'skill' as const, skill: 'h04.note', target: 1 };
    expect(hasLegal(s, 0, note)).toBe(true);
    s = passAll(act(s, 0, note));
    expect(view(s, seatViewer(0)).players[1]!.identity).not.toBeNull();
    expect(view(s, seatViewer(2)).players[1]!.identity).toBeNull();
    const nextTurn = clone(s, (t) => (t.players[0]!.turnUses = []));
    expect(legalFor(nextTurn, 0).some((c) => c.t === 'skill')).toBe(false);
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
    const hand = [...Array.from({ length: 7 }, () => pick(action('dispatch'))), pick(action('countersign')), pick(action('countersign'))];
    const other = (c: CardDef) => c.action !== 'dispatch' && c.action !== 'countersign';
    let s = start({ ruleset: 'classic', n: 4, hands: [hand], deckTop: Array.from({ length: 30 }, () => pick(other)) });
    for (let i = 0; i < 8; i++) {
      const c = s.players[0]!.hand.find((k) => cardDef(k).action === 'dispatch') ?? s.players[0]!.hand.find((k) => cardDef(k).action === 'countersign')!;
      const cmd = cardDef(c).action === 'countersign' ? { t: 'play' as const, card: c, target: 1 } : { t: 'play' as const, card: c };
      s = passAll(act(s, 0, cmd));
    }
    expect(s.plays).toBe(8);
    expect(legalFor(s, 0)).toEqual([{ t: 'end' }]);
  });
});
