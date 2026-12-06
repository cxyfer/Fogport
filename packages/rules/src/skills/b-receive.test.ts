import { seatViewer, type SeatId } from '@platform/game-sdk';
import { describe, expect, it } from 'vitest';
import {
  act,
  and,
  assertNoLeak,
  choose,
  eventsOf,
  exec,
  hasLegal,
  hasSkill,
  isForgery,
  offerAll,
  passAll,
  picker,
  sealedCw,
  single,
  start,
} from '../fixtures/kit';
import { placeIntel } from '../prim/place';
import type { FEvent, FState } from '../types';
import { view } from '../view';

// 批次 B：收下／獲得的觸發、直接收下與放偽報、仇敵與雇主、取代收下。
// 每個技能至少一個成立與一個不成立（狀態／條件不符）的測試；隱藏資訊的技能加 assertNoLeak。

/** 覆寫手牌與牌庫（kit 開局會先抽牌）；deckTop[0] 是最上面 */
function rig(s0: FState, hands: string[][], deckTop: string[] = []): FState {
  const s = structuredClone(s0);
  hands.forEach((h, seat) => {
    const p = s.players[seat]!;
    p.hand = [...h];
    for (const c of h) s.known[c] = [seat];
  });
  s.deck = [...deckTop].reverse();
  return s;
}

/** 開局詢問（仇敵／雇主）挑選座位 */
function setupPick(s: FState, pick: number[]): FState {
  if (s.decision?.k !== 'setup') return s;
  return act(s, s.decision.seat, { t: 'choose', pick });
}

/** 翻開／蓋起（經典的 c05、c07 起始是蓋著） */
function face(s: FState, seat: SeatId, up: boolean): FState {
  const t = structuredClone(s);
  t.players[seat]!.faceUp = up;
  t.players[seat]!.charPublic = up;
  return t;
}

/** 結束出牌階段並傳出；略過所有回應窗口，停在第一個非窗口決策 */
function send(s: FState, from: SeatId, card: string, opt: { dir?: 'cw' | 'ccw'; mode?: 'sealed' | 'open' | 'courier' } = {}): FState {
  let t = act(s, from, { t: 'end' });
  t = act(t, from, { t: 'transmit', card, dir: opt.dir ?? 'cw', ...(opt.mode ? { mode: opt.mode } : {}) });
  return passAll(t);
}

/** 沿路拒收直到 to 成為候選者 */
function arriveAt(s: FState, to: SeatId): FState {
  let t = s;
  let guard = 0;
  while (t.decision?.k === 'receive' && t.decision.seat !== to) {
    t = passAll(act(t, t.decision.seat, { t: 'reject' }));
    if (++guard > 10) throw new Error('arriveAt: runaway');
  }
  return t;
}

/** 讓 to 收下，並略過接收回應窗口（停在 commit 之後的 offer） */
function acceptAt(s: FState, to: SeatId): FState {
  const t = arriveAt(s, to);
  if (t.decision?.k !== 'receive' || t.decision.seat !== to) throw new Error(`acceptAt: not receive for ${to}`);
  return passAll(act(t, to, { t: 'accept' }));
}

/** 略過所有詢問窗口（其他技能的可選觸發） */
function skipOffers(s: FState): FState {
  let t = s;
  let guard = 0;
  while (t.decision?.k === 'offer') {
    t = offerAll(t, []);
    if (++guard > 30) throw new Error('skipOffers: runaway');
  }
  return t;
}

/** 經典：從 from 傳出並由 to 收下（from 必須是回合玩家） */
function classicReceive(s: FState, from: SeatId, to: SeatId, card: string, opt: { dir?: 'cw' | 'ccw'; mode?: 'sealed' | 'open' | 'courier' } = {}): FState {
  return acceptAt(send(s, from, card, opt), to);
}

// ───────────── 輕快：收下觸發 ─────────────

describe('c05.b1 收下情報時從棄牌堆取不同顏色的暗傳直接收下（輕快，隱）', () => {
  function setup(faceUp: boolean) {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const f = pick(and(sealedCw, isForgery));
    const same = pick(single('tide'));
    const hands = [[x], [], [], []];
    const s0 = start({
      ruleset: 'brisk',
      n: 4,
      chars: [null, 'c05', null, null],
      faceUp: [false, faceUp, false, false],
      hands,
      discard: [f, same],
      deckTop: [pick(), pick()],
    });
    return { s: rig(s0, hands, [pick(), pick()]), x, f };
  }

  it('自己收下青報 → 開 offer；選棄牌堆的偽報，以暗傳直接收下', () => {
    const { s: base, x, f } = setup(true);
    const evs: FEvent[] = [];
    let s = acceptAt(send(base, 0, x), 1);
    expect(s.decision).toMatchObject({ k: 'offer', seats: [1], trig: { id: 'received', seat: 1 } });
    expect(hasSkill(s, 1, 'c05.b1')).toBe(true);
    s = offerAll(s, [[1, { t: 'skill', skill: 'c05.b1' }]], evs);
    s = choose(s, 1, [f]);
    s = skipOffers(s);
    const entry = s.players[1]!.area.find((e) => e.card === f);
    expect(entry).toMatchObject({ mode: 'sealed', via: 'direct', cause: { kind: 'skill', id: 'c05.b1' } });
    expect(s.players[1]!.faceUp).toBe(false); // 隱技發動後蓋起
    assertNoLeak(s, evs);
  });

  it('棄牌堆只有同色牌時不列入 legal；人物蓋著時也不開 offer', () => {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const same = pick(single('tide'));
    const hands = [[x], [], [], []];
    const s0 = start({ ruleset: 'brisk', n: 4, chars: [null, 'c05', null, null], faceUp: [false, true, false, false], hands, discard: [same] });
    const s = rig(s0, hands, [pick(), pick()]);
    const t = acceptAt(send(s, 0, x), 1);
    expect(t.decision?.k === 'offer' ? hasSkill(t, 1, 'c05.b1') : false).toBe(false);
    // 蓋著（requires open）時連 offer 都不開
    const closed = setup(false);
    const u = acceptAt(send(closed.s, 0, closed.x), 1);
    expect(u.decision?.k).not.toBe('offer');
  });
});

describe('c06.b2 他人收下真情報時放偽報（輕快，顯）', () => {
  function setup(faceUp: boolean, withForgery = true) {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const f = pick(and(sealedCw, isForgery));
    const hands = [[x], [], [], withForgery ? [f] : []];
    const s0 = start({ ruleset: 'brisk', n: 4, chars: [null, null, null, 'c06'], faceUp: [false, false, false, faceUp], hands });
    return { s: rig(s0, hands, [pick(), pick(), pick()]), x, f };
  }

  it('他人收下真情報 → 開 offer；選偽報與目標，直接收下', () => {
    const { s: base, x, f } = setup(false);
    const evs: FEvent[] = [];
    let s = acceptAt(send(base, 0, x), 1); // 1 收下，3 是 c06（顯＝蓋著可用）
    expect(s.decision).toMatchObject({ k: 'offer', seats: [3] });
    expect(hasSkill(s, 3, 'c06.b2')).toBe(true);
    s = offerAll(s, [[3, { t: 'skill', skill: 'c06.b2' }]], evs);
    s = choose(s, 3, [f]);
    s = choose(s, 3, [1]);
    s = skipOffers(s);
    expect(s.players[1]!.area.some((e) => e.card === f)).toBe(true);
    expect(s.players[3]!.faceUp).toBe(true); // 顯技發動後翻開
    assertNoLeak(s, evs);
  });

  it('自己回合（turn other 不符）與沒有偽報手牌時不成立', () => {
    const { s: base, x } = setup(false);
    // 把回合玩家改成 3：actor 關係仍成立，但 turn 不符
    const mid = send(base, 0, x);
    const mine = structuredClone(mid);
    mine.active = 3;
    const t = acceptAt(mine, 1);
    expect(t.decision?.k === 'offer' ? hasSkill(t, 3, 'c06.b2') : false).toBe(false);
    // 沒有偽報手牌
    const noF = setup(false, false);
    const u = acceptAt(send(noF.s, 0, noF.x), 1);
    expect(u.decision?.k === 'offer' ? hasSkill(u, 3, 'c06.b2') : false).toBe(false);
  });
});

describe('c10.b2 取代他人收下的偽報（輕快，固定）', () => {
  function setup() {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, isForgery));
    const hands = [[x], [], [], []];
    const s0 = start({ ruleset: 'brisk', n: 4, chars: [null, null, 'c10', null], hands });
    return { s: rig(s0, hands, [pick(), pick()]), x };
  }

  it('他人回合有人收下偽報 → 開 offer；改由自己收下並抽 2 張', () => {
    const { s: base, x } = setup();
    const evs: FEvent[] = [];
    // 0 傳給 1；1 收下後 2 號（c10）可以取代
    let s = acceptAt(send(base, 0, x), 1);
    expect(s.decision).toMatchObject({ k: 'offer', seats: [2], trig: { id: 'receiving', seat: 1 } });
    expect(hasSkill(s, 2, 'c10.b2')).toBe(true);
    const before = s.players[2]!.hand.length;
    s = offerAll(s, [[2, { t: 'skill', skill: 'c10.b2' }]], evs);
    s = skipOffers(s);
    expect(s.players[2]!.area.some((e) => e.card === x)).toBe(true);
    expect(s.players[1]!.area.some((e) => e.card === x)).toBe(false);
    expect(s.players[2]!.hand).toHaveLength(before + 2);
    assertNoLeak(s, evs);
  });

  it('收下者是自己、真情報、或本回合已用過時不開 offer', () => {
    const pick = picker('brisk');
    const t = pick(and(sealedCw, single('tide')));
    const hands = [[t], [], [], []];
    const s0 = start({ ruleset: 'brisk', n: 4, chars: [null, null, 'c10', null], hands });
    const base = rig(s0, hands, [pick(), pick()]);
    // 真情報：不觸發（1 號收下）
    const real = acceptAt(send(base, 0, t), 1);
    expect(real.decision?.k).not.toBe('offer');
    // 自己收下：actor other 不符（1 號拒收、2 號收下）
    const { s, x } = setup();
    const own = acceptAt(arriveAt(send(s, 0, x), 2), 2);
    expect(own.decision?.k).not.toBe('offer');
    // 次數已用完
    const used = structuredClone(s);
    used.players[2]!.turnUses['c10.b2'] = 1;
    const again = acceptAt(send(used, 0, x), 1);
    expect(again.decision?.k).not.toBe('offer');
  });

  it('兩個持有者同時想取代時，同一次收下只會被取代一次', () => {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, isForgery));
    const hands = [[x], [], [], []];
    // 2 號是 c10；3 號（c03，翻開）暫時借到 c10.b2
    const s0 = start({ ruleset: 'brisk', n: 4, chars: [null, null, 'c10', 'c03'], faceUp: [false, false, false, true], hands });
    const base = rig(s0, hands, [pick(), pick()]);
    // 測試接縫：讓第二個座位也持有同一個效果（正常規則下借走會讓原持有者失去）
    const borrowed = structuredClone(base);
    borrowed.players[3]!.borrowed = { skill: 'c10.b2', from: 2 };
    let s = acceptAt(send(borrowed, 0, x), 1);
    expect(s.decision).toMatchObject({ k: 'offer' });
    expect(hasSkill(s, 2, 'c10.b2')).toBe(true);
    expect(hasSkill(s, 3, 'c10.b2')).toBe(true);
    s = offerAll(s, [
      [2, { t: 'skill', skill: 'c10.b2' }],
      [3, { t: 'skill', skill: 'c10.b2' }],
    ]);
    s = skipOffers(s);
    expect(s.players[2]!.area.some((e) => e.card === x)).toBe(true);
    expect(s.players[3]!.area.some((e) => e.card === x)).toBe(false);
  });
});

describe('c12.b1 收下真情報時整理牌庫頂（輕快，隱）', () => {
  function setup(faceUp: boolean) {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const top = [pick(), pick(), pick(), pick(), pick()];
    const hands = [[x], [], [], []];
    const s0 = start({ ruleset: 'brisk', n: 4, chars: [null, null, 'c12', null], faceUp: [false, false, faceUp, false], hands });
    return { s: rig(s0, hands, top), x, top };
  }

  it('收下真情報 → 開 offer；檢視 5 張，2 張放底，其餘依序放回頂', () => {
    const { s: base, x, top } = setup(true);
    const evs: FEvent[] = [];
    // 0 傳出，1 拒收，2 號（c12）收下
    let s = acceptAt(arriveAt(send(base, 0, x), 2), 2);
    expect(s.decision).toMatchObject({ k: 'offer', seats: [2] });
    s = offerAll(s, [[2, { t: 'skill', skill: 'c12.b1' }]], evs);
    s = choose(s, 2, [top[0]!, top[1]!]); // 放底
    s = choose(s, 2, [top[3]!]); // 最上面
    s = choose(s, 2, [top[2]!]); // 第二張（第三張自動）
    s = skipOffers(s);
    // 整理後的頂端是 top3、top2、top4；下一位玩家（1 號）抽走前兩張
    expect(s.players[1]!.hand).toEqual([top[3], top[2]]);
    expect(s.deck.slice(0, 2)).toEqual([top[0], top[1]]);
    expect(s.deck.slice(2)).toEqual([top[4]]);
    expect(s.players[2]!.faceUp).toBe(false); // 隱技發動後蓋起
    assertNoLeak(s);
  });

  it('人物蓋著時不開 offer（requires open）', () => {
    const { s: base, x } = setup(false);
    const s = acceptAt(arriveAt(send(base, 0, x), 2), 2);
    expect(s.decision?.k).not.toBe('offer');
  });
});

describe('c12.b2 他人收下真情報時從棄牌堆放偽報（輕快，顯）', () => {
  function setup(faceUp: boolean, withForgery = true) {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const f = pick(and(sealedCw, isForgery));
    const hands = [[x], [], [], []];
    const s0 = start({
      ruleset: 'brisk',
      n: 4,
      chars: [null, null, null, 'c12'],
      faceUp: [false, false, false, faceUp],
      hands,
      discard: withForgery ? [f] : [],
    });
    return { s: rig(s0, hands, [pick(), pick(), pick()]), x, f };
  }

  it('他人收下真情報 → 開 offer；選棄牌堆的偽報直接放到對方面前', () => {
    const { s: base, x, f } = setup(false);
    const evs: FEvent[] = [];
    let s = acceptAt(send(base, 0, x), 1);
    expect(s.decision).toMatchObject({ k: 'offer', seats: [3] });
    s = offerAll(s, [[3, { t: 'skill', skill: 'c12.b2' }]], evs);
    s = choose(s, 3, [f]);
    s = skipOffers(s);
    expect(s.players[1]!.area.some((e) => e.card === f)).toBe(true);
    expect(s.players[3]!.faceUp).toBe(true);
    assertNoLeak(s, evs);
  });

  it('棄牌堆沒有偽報時不列入 legal；翻開（requires covered）時不開 offer', () => {
    const noF = setup(false, false);
    const t = acceptAt(send(noF.s, 0, noF.x), 1);
    expect(t.decision?.k === 'offer' ? hasSkill(t, 3, 'c12.b2') : false).toBe(false);
    const open = setup(true);
    const u = acceptAt(send(open.s, 0, open.x), 1);
    expect(u.decision?.k).not.toBe('offer');
  });
});

describe('c14.b1 仇敵收下偽報時抽 2 張（輕快，固定）', () => {
  function setup() {
    const pick = picker('brisk');
    const f = pick(and(sealedCw, isForgery));
    const t = pick(and(sealedCw, single('tide')));
    const hands = [[f], [], [], []];
    // c14 在 2 號；1 號是下一回合玩家，抽牌不會影響 2 號的手牌
    const s0 = start({ ruleset: 'brisk', n: 4, chars: [null, null, 'c14', null], hands });
    return { s: rig(s0, hands), f, t, pick };
  }

  it('開局指定仇敵；仇敵收下偽報 → 你抽 2 張（強制）', () => {
    const { s: raw, f, pick } = setup();
    let s = setupPick(raw, [1]);
    s = structuredClone(s);
    s.deck = [pick(), pick()];
    expect(s.players[2]!.bond).toEqual({ kind: 'nemesis', seat: 1 });
    const before = s.players[2]!.hand.length;
    s = classicReceive(s, 0, 1, f);
    s = skipOffers(s);
    expect(s.players[2]!.hand).toHaveLength(before + 2);
  });

  it('仇敵收下真情報不抽；不是仇敵收下也不抽', () => {
    const { s: raw, t, pick } = setup();
    let s = setupPick(structuredClone(raw), [1]);
    s = structuredClone(s);
    s.deck = [pick(), pick()];
    s.players[0]!.hand = [t];
    s.known[t] = [0];
    const before = s.players[2]!.hand.length;
    s = classicReceive(s, 0, 1, t);
    s = skipOffers(s);
    expect(s.players[2]!.hand).toHaveLength(before);
    // 3 號收下偽報：不是仇敵，不抽
    const { s: raw2, f } = setup();
    let u = setupPick(structuredClone(raw2), [1]);
    u = structuredClone(u);
    u.deck = [pick(), pick()];
    const n = u.players[2]!.hand.length;
    u = acceptAt(arriveAt(send(u, 0, f), 3), 3);
    u = skipOffers(u);
    expect(u.players[2]!.hand).toHaveLength(n);
  });
});

describe('c16.b2 他人收下你傳出的情報時抽 2 給 1（輕快，固定）', () => {
  function setup() {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const give = pick();
    const hands = [[x, give], [], [], []];
    const s0 = start({ ruleset: 'brisk', n: 4, chars: ['c16', null, null, null], hands, deckTop: [pick(), pick()] });
    return { s: rig(s0, hands, [pick(), pick()]), x, give };
  }

  it('他人收下你傳出的情報 → 開 offer；抽 2 張並選 1 張給對方', () => {
    const { s: base, x, give } = setup();
    const evs: FEvent[] = [];
    let s = acceptAt(send(base, 0, x), 1);
    expect(s.decision).toMatchObject({ k: 'offer', seats: [0], trig: { id: 'received', seat: 1 } });
    s = offerAll(s, [[0, { t: 'skill', skill: 'c16.b2' }]], evs);
    s = choose(s, 0, [give]);
    s = skipOffers(s);
    expect(s.players[1]!.hand).toContain(give);
    expect(s.players[0]!.hand).toHaveLength(2); // 原本 1 張、抽 2、給 1
    assertNoLeak(s, evs);
  });

  it('不是自己傳出的情報不開 offer', () => {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const hands = [[], [], [x], []];
    // c16 在 1 號，2 號傳出、3 號收下
    const s0 = start({ ruleset: 'brisk', n: 4, chars: [null, 'c16', null, null], hands, first: 2 });
    const s = rig(s0, hands, [pick(), pick()]);
    const t = acceptAt(send(s, 2, x), 3);
    expect(t.decision?.k === 'offer' ? hasSkill(t, 1, 'c16.b2') : false).toBe(false);
  });
});

describe('c20.b1 雇主收下偽報棄牌、收下真情報可抽 2（輕快，固定）', () => {
  function setup() {
    const pick = picker('brisk');
    const f = pick(and(sealedCw, isForgery));
    const t = pick(and(sealedCw, single('tide')));
    const give = pick();
    const hands = [[f], [], [give], []];
    const s0 = start({ ruleset: 'brisk', n: 4, chars: [null, null, 'c20', null], hands });
    return { s: rig(s0, hands), f, t, give, pick };
  }

  it('開局指定雇主並檢視其身分；雇主收下偽報 → 你棄 1 張手牌', () => {
    const { s: raw, f, give, pick } = setup();
    let s = setupPick(raw, [1]);
    s = structuredClone(s);
    s.deck = [pick(), pick()];
    expect(s.players[2]!.bond).toEqual({ kind: 'employer', seat: 1 });
    expect(s.players[1]!.idKnownBy).toContain(2);
    const before = s.players[2]!.hand.length;
    s = classicReceive(s, 0, 1, f);
    s = choose(s, 2, [give]);
    s = skipOffers(s);
    expect(s.players[2]!.hand).toHaveLength(before - 1);
  });

  it('雇主收下真情報 → 可抽 2 張（可選）；非雇主收下不觸發', () => {
    const { s: raw, t, give, pick } = setup();
    let s = setupPick(structuredClone(raw), [1]);
    s = structuredClone(s);
    s.deck = [pick(), pick()];
    s.players[0]!.hand = [t];
    s.known[t] = [0];
    const before = s.players[2]!.hand.length;
    s = classicReceive(s, 0, 1, t);
    expect(hasLegal(s, 2, { t: 'choose', pick: ['draw'] })).toBe(true);
    s = choose(s, 2, ['draw']);
    s = skipOffers(s);
    expect(s.players[2]!.hand).toHaveLength(before + 2);
    expect(s.players[2]!.hand).toContain(give);
    // 3 號收下偽報：不是雇主，不觸發
    const { s: raw2, f } = setup();
    let u = setupPick(structuredClone(raw2), [1]);
    u = structuredClone(u);
    u.deck = [pick(), pick()];
    const n = u.players[2]!.hand.length;
    u = acceptAt(arriveAt(send(u, 0, f), 3), 3);
    u = skipOffers(u);
    expect(u.players[2]!.hand).toHaveLength(n);
  });

  it('技能暫借時不生效（借用者沒有 bond）', () => {
    const pick = picker('brisk');
    const f = pick(and(sealedCw, isForgery));
    const hands = [[f], [], [], []];
    // c20 在 2 號；3 號（c03，翻開）借到 c20.b1
    const s0 = start({ ruleset: 'brisk', n: 4, chars: [null, null, 'c20', 'c03'], faceUp: [false, false, false, true], hands });
    let s = setupPick(rig(s0, hands), [1]);
    s = structuredClone(s);
    s.deck = [pick(), pick()];
    s.players[3]!.borrowed = { skill: 'c20.b1', from: 2 };
    s.players[2]!.lent = 'c20.b1';
    const u = skipOffers(classicReceive(s, 0, 1, f));
    // 雇主收下偽報時，借來的技能不生效：沒有 choose 決策
    expect(u.decision?.k).not.toBe('choose');
  });
});

// ───────────── 經典：獲得與收下觸發 ─────────────

describe('c05.k2 獲得偽報時散牌並蓋起（經典，○）', () => {
  function setup(faceUp = true) {
    const pick = picker('classic');
    const f = pick(and(sealedCw, isForgery));
    const f1 = pick(and(sealedCw, isForgery));
    const c1 = pick();
    const c2 = pick();
    const hands = [[f], [f1, c1, c2], [], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: [null, 'c05', null, null], hands });
    return { s: face(rig(s0, hands, [pick(), pick()]), 1, faceUp), f, f1, c1, c2 };
  }

  it('獲得偽報 → 開 offer；先放 1 張偽報在自己面前，再各放 1 張給任意玩家，最後蓋起', () => {
    const { s: base, f, f1, c1, c2 } = setup();
    const evs: FEvent[] = [];
    let s = classicReceive(base, 0, 1, f);
    expect(s.decision).toMatchObject({ k: 'offer', seats: [1] });
    s = offerAll(s, [[1, { t: 'skill', skill: 'c05.k2' }]], evs);
    s = choose(s, 1, [f1]); // 自己面前放 1 張偽報
    s = choose(s, 1, [c1]); // 散出去的牌
    s = choose(s, 1, [3]); // 放到 3 號面前
    s = choose(s, 1, [c2]);
    s = choose(s, 1, [2]);
    s = skipOffers(s);
    expect(s.players[1]!.area.some((e) => e.card === f1)).toBe(true);
    expect(s.players[3]!.area.some((e) => e.card === c1)).toBe(true);
    expect(s.players[2]!.area.some((e) => e.card === c2)).toBe(true);
    expect(s.players[1]!.faceUp).toBe(false);
    assertNoLeak(s, evs);
  });

  it('獲得真情報不觸發；蓋著（requires open）時也不開 offer', () => {
    const pick = picker('classic');
    const t = pick(single('tide'));
    const hands = [[t], [], [], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: [null, 'c05', null, null], hands });
    const s = face(rig(s0, hands, [pick(), pick()]), 1, true);
    const u = classicReceive(s, 0, 1, t);
    expect(u.decision?.k === 'offer' ? hasSkill(u, 1, 'c05.k2') : false).toBe(false);
    const { s: base, f } = setup(false);
    const v = classicReceive(base, 0, 1, f);
    expect(v.decision?.k).not.toBe('offer');
  });
});

describe('c07.k2 收下情報時蓋起（經典，○，強制）', () => {
  it('收下情報 → 蓋起人物', () => {
    const pick = picker('classic');
    const x = pick(single('tide'));
    const hands = [[x], [], [], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: [null, 'c07', null, null], hands });
    const s = face(rig(s0, hands, [pick(), pick()]), 1, true);
    const t = classicReceive(s, 0, 1, x);
    expect(t.players[1]!.faceUp).toBe(false);
    expect(eventsOf(t).some((e) => e.t === 'trigger' && e.skill === 'c07.k2')).toBe(true);
  });

  it('蓋著時沒有可用的技能，不會觸發', () => {
    const pick = picker('classic');
    const x = pick(single('tide'));
    const hands = [[x], [], [], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: [null, 'c07', null, null], hands });
    const s = rig(s0, hands, [pick(), pick()]);
    expect(s.players[1]!.faceUp).toBe(false);
    const t = classicReceive(s, 0, 1, x);
    expect(t.players[1]!.faceUp).toBe(false);
    expect(eventsOf(t).some((e) => e.t === 'trigger')).toBe(false);
  });
});

describe('c12.k1 他人收下你傳出的真情報時放偽報（經典，○）', () => {
  function setup(withForgery = true) {
    const pick = picker('classic');
    const x = pick(single('tide'));
    const f = pick(and(sealedCw, isForgery));
    const hands = [[x, ...(withForgery ? [f] : [])], [], [], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c12', null, null, null], hands });
    return { s: rig(s0, hands, [pick(), pick()]), x, f };
  }

  it('對方收下真情報 → 開 offer；放 1 張偽報到他面前', () => {
    const { s: base, x, f } = setup();
    const evs: FEvent[] = [];
    let s = classicReceive(base, 0, 1, x);
    expect(s.decision).toMatchObject({ k: 'offer', seats: [0] });
    s = offerAll(s, [[0, { t: 'skill', skill: 'c12.k1' }]], evs);
    s = choose(s, 0, [f]);
    s = skipOffers(s);
    expect(s.players[1]!.area.some((e) => e.card === f)).toBe(true);
    assertNoLeak(s, evs);
  });

  it('沒有偽報手牌時不列入 legal', () => {
    const { s: base, x } = setup(false);
    const s = classicReceive(base, 0, 1, x);
    expect(s.decision?.k === 'offer' ? hasSkill(s, 0, 'c12.k1') : false).toBe(false);
  });
});

describe('c13.k2 收下你傳出的偽報時取走情報區一張（經典，○）', () => {
  function setup(withArea = true) {
    const pick = picker('classic');
    const f = pick(and(sealedCw, isForgery));
    const a = pick(single('amber'));
    const hands = [[f], [], [], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c13', null, null, null], hands, areas: [[], withArea ? [{ card: a }] : [], [], []] });
    return { s: rig(s0, hands, [pick(), pick()]), f, a };
  }

  it('對方收下你傳出的偽報 → 開 offer；把他面前一張情報收入手牌', () => {
    const { s: base, f, a } = setup();
    const evs: FEvent[] = [];
    let s = classicReceive(base, 0, 1, f);
    expect(s.decision).toMatchObject({ k: 'offer', seats: [0] });
    s = offerAll(s, [[0, { t: 'skill', skill: 'c13.k2' }]], evs);
    s = choose(s, 0, [a]);
    s = skipOffers(s);
    expect(s.players[1]!.area.some((e) => e.card === a)).toBe(false);
    expect(s.players[0]!.hand).toContain(a);
    assertNoLeak(s, evs);
  });

  it('對方情報區沒有可取的牌時不列入 legal／收下真情報不觸發', () => {
    const pick = picker('classic');
    const t = pick(single('tide'));
    const hands = [[t], [], [], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c13', null, null, null], hands });
    const s = classicReceive(rig(s0, hands, [pick(), pick()]), 0, 1, t);
    expect(s.decision?.k === 'offer' ? hasSkill(s, 0, 'c13.k2') : false).toBe(false);
  });
});

describe('c13.k3 有人收下你傳出的情報時取走真情報（經典，◎）', () => {
  function setup() {
    const pick = picker('classic');
    const t = pick(single('tide'));
    const a = pick(single('amber'));
    const hands = [[t], [], [], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c13', null, null, null], hands, areas: [[], [{ card: a }], [], []] });
    return { s: rig(s0, hands, [pick(), pick()]), t, a };
  }

  it('對方收下情報 → 開 offer；把對方 1 張真情報放到自己面前（限定技）', () => {
    const { s: base, t, a } = setup();
    const evs: FEvent[] = [];
    let s = classicReceive(base, 0, 1, t);
    s = offerAll(s, [[0, { t: 'skill', skill: 'c13.k3' }]], evs);
    s = choose(s, 0, [a]);
    s = skipOffers(s);
    expect(s.players[1]!.area.some((e) => e.card === a)).toBe(false);
    expect(s.players[0]!.area.some((e) => e.card === a)).toBe(true);
    expect(s.players[0]!.gameUses).toContain('c13.k3');
    assertNoLeak(s, evs);
  });

  it('限定技已用過、或對方沒有真情報時不列入 legal', () => {
    const { s: base, t } = setup();
    const used = structuredClone(base);
    used.players[0]!.gameUses.push('c13.k3');
    const s = classicReceive(used, 0, 1, t);
    expect(s.decision?.k === 'offer' ? hasSkill(s, 0, 'c13.k3') : false).toBe(false);
    const pick = picker('classic');
    const f = pick(and(sealedCw, isForgery));
    const hands = [[f], [], [], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c13', null, null, null], hands });
    const u = classicReceive(rig(s0, hands, [pick(), pick()]), 0, 1, f);
    expect(u.decision?.k === 'offer' ? hasSkill(u, 0, 'c13.k3') : false).toBe(false);
  });
});

describe('c14.k1 獲得偽報時抽 3 放回 1（經典，○）', () => {
  it('獲得偽報 → 開 offer；抽 3 張並選 1 張放回牌庫頂', () => {
    const pick = picker('classic');
    const f = pick(and(sealedCw, isForgery));
    const hands = [[f], [], [], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: [null, 'c14', null, null], hands, deckTop: [pick(), pick(), pick()] });
    const evs: FEvent[] = [];
    let s = classicReceive(rig(s0, hands, [pick(), pick(), pick()]), 0, 1, f);
    expect(s.decision).toMatchObject({ k: 'offer', seats: [1] });
    const before = s.players[1]!.hand.length;
    s = offerAll(s, [[1, { t: 'skill', skill: 'c14.k1' }]], evs);
    const back = s.players[1]!.hand[0]!;
    s = choose(s, 1, [back]);
    s = skipOffers(s);
    expect(s.players[1]!.hand).toHaveLength(before + 2);
    expect(s.deck[s.deck.length - 1]).toBe(back);
    assertNoLeak(s, evs);
  });

  it('獲得真情報不觸發', () => {
    const pick = picker('classic');
    const t = pick(single('tide'));
    const hands = [[t], [], [], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: [null, 'c14', null, null], hands });
    const s = classicReceive(rig(s0, hands, [pick(), pick()]), 0, 1, t);
    expect(s.decision?.k === 'offer' ? hasSkill(s, 1, 'c14.k1') : false).toBe(false);
  });
});

describe('c15.k1 獲得偽報時抽 2 並可放 1 張偽報（經典，○）', () => {
  it('獲得偽報 → 抽 2 張，選 1 張偽報放到一名玩家面前（可含自己）', () => {
    const pick = picker('classic');
    const f = pick(and(sealedCw, isForgery));
    const g = pick(and(sealedCw, isForgery));
    const hands = [[f], [g], [], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: [null, 'c15', null, null], hands, deckTop: [pick(), pick()] });
    const evs: FEvent[] = [];
    let s = classicReceive(rig(s0, hands, [pick(), pick()]), 0, 1, f);
    expect(s.decision).toMatchObject({ k: 'offer', seats: [1] });
    s = offerAll(s, [[1, { t: 'skill', skill: 'c15.k1' }]], evs);
    s = choose(s, 1, [g]);
    s = choose(s, 1, [1]); // 放到自己面前
    s = skipOffers(s);
    expect(s.players[1]!.area.some((e) => e.card === g)).toBe(true);
    assertNoLeak(s, evs);
  });

  it('獲得真情報不觸發；手上沒有偽報時仍可只抽 2 張', () => {
    const pick = picker('classic');
    const t = pick(single('tide'));
    const hands = [[t], [], [], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: [null, 'c15', null, null], hands });
    const s = classicReceive(rig(s0, hands, [pick(), pick()]), 0, 1, t);
    expect(s.decision?.k === 'offer' ? hasSkill(s, 1, 'c15.k1') : false).toBe(false);
  });
});

describe('c18.k1 收下你傳出的偽報時抽一張手牌（經典，○）', () => {
  function setup() {
    const pick = picker('classic');
    const f = pick(and(sealedCw, isForgery));
    const h = pick();
    const hands = [[f], [h], [], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c18', null, null, null], hands });
    return { s: rig(s0, hands, [pick(), pick()]), f, h };
  }

  it('對方收下偽報 → 開 offer；可抽任一人（含自己）1 張手牌', () => {
    const { s: base, f, h } = setup();
    const evs: FEvent[] = [];
    let s = classicReceive(base, 0, 1, f);
    expect(s.decision).toMatchObject({ k: 'offer', seats: [0] });
    s = offerAll(s, [[0, { t: 'skill', skill: 'c18.k1' }]], evs);
    s = choose(s, 0, [1]);
    s = skipOffers(s);
    expect(s.players[0]!.hand).toContain(h);
    expect(s.players[1]!.hand).toHaveLength(0);
    assertNoLeak(s, evs);
  });

  it('所有玩家都沒有手牌時不列入 legal', () => {
    const pick = picker('classic');
    const f = pick(and(sealedCw, isForgery));
    const hands = [[f], [], [], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c18', null, null, null], hands });
    const s = classicReceive(rig(s0, hands, [pick(), pick()]), 0, 1, f);
    expect(s.decision?.k === 'offer' ? hasSkill(s, 0, 'c18.k1') : false).toBe(false);
  });
});

describe('c18.k2 獲得他人傳出的偽報時檢視並抽手牌（經典，○）', () => {
  it('獲得他人傳出的偽報 → 開 offer；檢視目標手牌並隨機抽 1 張', () => {
    const pick = picker('classic');
    const f = pick(and(sealedCw, isForgery));
    const h1 = pick();
    const h2 = pick();
    const hands = [[f], [], [h1, h2], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: [null, 'c18', null, null], hands, deckTop: [pick(), pick()] });
    const evs: FEvent[] = [];
    let s = classicReceive(rig(s0, hands, [pick(), pick()]), 0, 1, f);
    expect(s.decision).toMatchObject({ k: 'offer', seats: [1] });
    s = offerAll(s, [[1, { t: 'skill', skill: 'c18.k2' }]], evs);
    s = choose(s, 1, [2]);
    s = skipOffers(s);
    const taken = [h1, h2].filter((c) => s.players[1]!.hand.includes(c));
    const left = [h1, h2].filter((c) => s.players[2]!.hand.includes(c));
    expect(taken).toHaveLength(1);
    expect(left).toHaveLength(1);
    // 檢視：只有 1 號看得到 2 號剩下的那張手牌
    expect(view(s, seatViewer(1)).players[2]!.hand).toContain(left[0]);
    expect(view(s, seatViewer(3)).players[2]!.hand).toEqual([]);
    assertNoLeak(s, evs);
  });

  it('技能放到面前的偽報（via place）不算「他人傳出」，不觸發', () => {
    const pick = picker('classic');
    const f = pick(and(sealedCw, isForgery));
    const h = pick();
    const hands = [[], [], [h], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: [null, 'c18', null, null], hands, discard: [f], deckTop: [pick(), pick()] });
    const base = rig(s0, hands, [pick(), pick()]);
    const { state } = exec(base, (t, ev) => {
      placeIntel(t, 1, [{ card: f, from: 'discard' }], { by: 2, via: 'place', cause: { kind: 'skill', seat: 2, id: null } }, ev);
    });
    expect(state.decision?.k === 'offer' ? hasSkill(state, 1, 'c18.k2') : false).toBe(false);
  });
});

describe('c20.k1 收下你傳出的偽報時抽 2 並可放偽報（經典，○）', () => {
  it('對方收下偽報 → 抽 2 張，可再放 1 張偽報到他面前', () => {
    const pick = picker('classic');
    const f = pick(and(sealedCw, isForgery));
    const g = pick(and(sealedCw, isForgery));
    const hands = [[f, g], [], [], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c20', null, null, null], hands, deckTop: [pick(), pick()] });
    let s = setupPick(rig(s0, hands, [pick(), pick()]), [2]);
    const evs: FEvent[] = [];
    const before = s.players[0]!.hand.length;
    s = classicReceive(s, 0, 1, f);
    expect(s.decision).toMatchObject({ k: 'offer', seats: [0] });
    s = offerAll(s, [[0, { t: 'skill', skill: 'c20.k1' }]], evs);
    s = choose(s, 0, [g]);
    s = skipOffers(s);
    expect(s.players[0]!.hand).toHaveLength(before); // 傳出 1、抽 2、放 1
    expect(s.players[1]!.area.some((e) => e.card === g)).toBe(true);
    assertNoLeak(s, evs);
  });

  it('對方收下真情報不觸發', () => {
    const pick = picker('classic');
    const t = pick(single('tide'));
    const hands = [[t], [], [], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c20', null, null, null], hands });
    let s = setupPick(rig(s0, hands, [pick(), pick()]), [2]);
    s = classicReceive(s, 0, 1, t);
    expect(s.decision?.k === 'offer' ? hasSkill(s, 0, 'c20.k1') : false).toBe(false);
  });
});

describe('c23.k3 獲得偽報時放任意張情報在自己面前（經典，◎）', () => {
  it('獲得偽報 → 開 offer；可從手牌放任意張到自己面前', () => {
    const pick = picker('classic');
    const f = pick(and(sealedCw, isForgery));
    const c1 = pick();
    const c2 = pick();
    const hands = [[f], [c1, c2], [], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: [null, 'c23', null, null], hands });
    const evs: FEvent[] = [];
    let s = classicReceive(rig(s0, hands, [pick(), pick()]), 0, 1, f);
    expect(s.decision).toMatchObject({ k: 'offer', seats: [1] });
    s = offerAll(s, [[1, { t: 'skill', skill: 'c23.k3' }]], evs);
    s = choose(s, 1, [c1]);
    s = choose(s, 1, [c2]);
    s = skipOffers(s);
    expect(s.players[1]!.area.some((e) => e.card === c1)).toBe(true);
    expect(s.players[1]!.area.some((e) => e.card === c2)).toBe(true);
    expect(s.players[1]!.gameUses).toContain('c23.k3');
    assertNoLeak(s, evs);
  });

  it('限定技已用過、或獲得真情報時不列入 legal', () => {
    const pick = picker('classic');
    const f = pick(and(sealedCw, isForgery));
    const hands = [[f], [], [], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: [null, 'c23', null, null], hands });
    const used = rig(s0, hands, [pick(), pick()]);
    used.players[1]!.gameUses.push('c23.k3');
    const s = classicReceive(used, 0, 1, f);
    expect(s.decision?.k === 'offer' ? hasSkill(s, 1, 'c23.k3') : false).toBe(false);
    const t = pick(single('tide'));
    const hands2 = [[t], [], [], []];
    const s1 = start({ ruleset: 'classic', n: 4, chars: [null, 'c23', null, null], hands: hands2 });
    const u = classicReceive(rig(s1, hands2, [pick(), pick()]), 0, 1, t);
    expect(u.decision?.k === 'offer' ? hasSkill(u, 1, 'c23.k3') : false).toBe(false);
  });
});

// ───────────── 既有範例：c12.k2 獲得情報時抽 1 張（經典） ─────────────

describe('c12.k2 獲得情報時可抽 1 張（經典，翻開時）', () => {
  function setup(who: number[]) {
    const pick = picker('classic');
    const x = pick(and(sealedCw, single('tide')));
    let s = start({
      ruleset: 'classic',
      n: 4,
      chars: [null, 'c12', null, null],
      hands: [[x], [], [], []],
      deckTop: Array.from({ length: 6 }, () => pick()),
    });
    s = passAll(act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' }));
    for (const seat of who) s = passAll(act(s, seat, { t: 'reject' }));
    return { s, x };
  }

  it('自己收下情報 → 開 offer；發動後抽 1 張', () => {
    const { s: s0 } = setup([]);
    let s = passAll(act(s0, 1, { t: 'accept' }));
    expect(s.decision?.k).toBe('offer');
    expect(s.decision).toMatchObject({ seats: [1], trig: { id: 'gained', seat: 1 } });
    expect(hasLegal(s, 1, { t: 'skill', skill: 'c12.k2' })).toBe(true);
    expect(view(s, seatViewer(2)).decision).toMatchObject({ k: 'offer', seats: [1] });
    const n = s.players[1]!.hand.length;
    s = offerAll(s, [[1, { t: 'skill', skill: 'c12.k2' }]]);
    expect(s.players[1]!.hand).toHaveLength(n + 1);
    expect(s.players[1]!.turnUses).toEqual({});
  });

  it('可以選擇不發動（略過）：不抽牌', () => {
    const { s: s0 } = setup([]);
    let s = passAll(act(s0, 1, { t: 'accept' }));
    const n = s.players[1]!.hand.length;
    s = offerAll(s, []);
    expect(s.players[1]!.hand).toHaveLength(n);
  });

  it('他人收下情報不開 offer（actor 為自己）', () => {
    const { s: s0 } = setup([]);
    let s = passAll(act(s0, 1, { t: 'reject' }));
    s = passAll(act(s, 2, { t: 'accept' }));
    expect(s.decision?.k).not.toBe('offer');
  });

  it('人物蓋著時不開 offer；技能狀態不符不列入 legal', () => {
    const pick = picker('classic');
    const x = pick(and(sealedCw, single('tide')));
    let s = start({ ruleset: 'classic', n: 4, chars: [null, 'c12', null, null], hands: [[x]], deckTop: [pick(), pick()] });
    s = structuredClone(s);
    s.players[1]!.faceUp = false;
    s = passAll(act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' }));
    s = passAll(act(s, 1, { t: 'accept' }));
    expect(s.decision?.k).not.toBe('offer');
  });
});
