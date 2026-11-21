import { describe, expect, it } from 'vitest';
import { act, assertNoLeak, choose, effect, encrypted, eventsOf, filler, findLeaks, hasLegal, hasSkill, isForgery, legalFor, passAll, picker, respond, single, start } from '../fixtures/kit';
import type { FState } from '../types';

/** 批次 B 的 c20.b1 會在開局問雇主選擇：先回答（選最後一位，避免與座位 1 收下偽報的連鎖） */
function settleSetup(s: FState): FState {
  if (s.decision?.k !== 'setup') return s;
  const opts = (s.decision.q as { options?: number[] }).options ?? [];
  return act(s, s.decision.seat, { t: 'choose', pick: [opts[opts.length - 1]!] });
}

/** c20.b1 的雇主在收下偽報後會追問一個選擇（抽牌／棄牌）：測試替它回答第一個選項 */
function answerBond(s: FState): FState {
  let guard = 0;
  while (s.decision?.k === 'choose' && guard++ < 8) {
    const q = s.decision.q as { q?: string; options?: Array<string | number> };
    const first = q.options?.[0];
    if (first === undefined) break;
    s = act(s, s.decision.seat, { t: 'choose', pick: [first] });
  }
  return s;
}

// 批次 G：主動技能的規則測試（ENGINE_DESIGN §7.2）。
// 每個技能至少一個成立與一個不成立；蓋／開、回合限制、次數限制、可選／強制與隱藏資訊另外覆蓋。

const hasCard = (xs: string[], c: string) => xs.includes(c);

describe('c03.b1 棄作廢或委託後蓋起（輕快，隱）', () => {
  it('自己回合付代價棄牌並蓋起人物', () => {
    const p = picker('brisk');
    const voidCard = p(effect('void'));
    const keep = p(single('tide'));
    const s0 = start({ ruleset: 'brisk', n: 4, chars: ['c03', null, null, null], faceUp: [true, false, false, false], hands: [[voidCard, keep], [], [], []] });
    expect(s0.players[0]!.faceUp).toBe(true);
    expect(hasSkill(s0, 0, 'c03.b1')).toBe(true);
    const evs: ReturnType<typeof eventsOf> = [];
    const s = act(s0, 0, { t: 'skill', skill: 'c03.b1', cards: [voidCard] });
    evs.push(...eventsOf(s));
    expect(s.players[0]!.faceUp).toBe(false);
    expect(hasCard(s.players[0]!.hand, voidCard)).toBe(false);
    expect(s.discard).toContain(voidCard);
    expect(evs.some((e) => e.t === 'discard' && e.card === voidCard && e.reason === 'cost')).toBe(true);
    assertNoLeak(s, evs);
  });

  it('手牌沒有作廢或委託、人物蓋著、或不是自己回合時不列出', () => {
    const p = picker('brisk');
    const voidCard = p(effect('void'));
    const commission = p(effect('commission'));
    const plain = p(single('tide'));
    // 開局抽牌用填充牌佔位，避免抽到作廢／委託
    const noCost = start({ ruleset: 'brisk', n: 4, chars: ['c03', null, null, null], faceUp: [true, false, false, false], hands: [[plain], [], [], []], deckTop: [p(filler), p(filler)] });
    expect(hasSkill(noCost, 0, 'c03.b1')).toBe(false);
    const covered = start({ ruleset: 'brisk', n: 4, chars: ['c03', null, null, null], faceUp: [false, false, false, false], hands: [[voidCard], [], [], []] });
    expect(hasSkill(covered, 0, 'c03.b1')).toBe(false);
    // 他人回合的回應窗口：自己回合限制不成立
    const dossier = p(effect('dossier'));
    const otherTurn = start({ ruleset: 'brisk', n: 4, chars: ['c03', null, null, null], faceUp: [true, false, false, false], hands: [[commission], [dossier], [], []], first: 1 });
    const window = act(otherTurn, 1, { t: 'play', card: dossier });
    expect(window.decision?.k).toBe('window');
    expect(hasSkill(window, 0, 'c03.b1')).toBe(false);
  });
});

describe('c03.b2 他人回合焚毀他人情報（輕快，顯）', () => {
  it('他人回合的回應窗口焚毀未加密的情報；加密的不列入合法參數', () => {
    const p = picker('brisk');
    const targetIntel = p(single('tide'));
    const secret = p(encrypted);
    const resupply = p(effect('dossier'));
    const s0 = start({ ruleset: 'brisk', n: 4, chars: ['c03', null, null, null], faceUp: [false, false, false, false], hands: [[], [resupply], [], []], areas: [[], [{ card: targetIntel }, { card: secret }], [], []], first: 1 });
    const s1 = act(s0, 1, { t: 'play', card: resupply });
    expect(s1.decision?.k).toBe('window');
    expect(hasSkill(s1, 0, 'c03.b2')).toBe(true);
    const cmds = legalFor(s1, 0).filter((c) => c.t === 'skill' && c.skill === 'c03.b2');
    expect(cmds).toContainEqual({ t: 'skill', skill: 'c03.b2', targets: [1], ref: targetIntel });
    expect(cmds.some((c) => c.t === 'skill' && c.ref === secret)).toBe(false);
    const evs: ReturnType<typeof eventsOf> = [];
    const s = respond(s1, [[0, { t: 'skill', skill: 'c03.b2', targets: [1], ref: targetIntel }]], evs);
    expect(s.players[0]!.faceUp).toBe(true);
    expect(s.players[1]!.area.map((e) => e.card)).toEqual([secret]);
    expect(s.discard).toContain(targetIntel);
    expect(evs).toContainEqual({ t: 'burn', seat: 1, card: targetIntel, by: 0 });
    assertNoLeak(s, evs);
  });

  it('自己回合、或翻開之後都不能再使用', () => {
    const p = picker('brisk');
    const intel = p(single('tide'));
    const ownTurn = start({ ruleset: 'brisk', n: 4, chars: ['c03', null, null, null], faceUp: [false, false, false, false], areas: [[], [{ card: intel }], [], []] });
    expect(hasSkill(ownTurn, 0, 'c03.b2')).toBe(false);
    const resupply = p(effect('dossier'));
    const openTurn = start({ ruleset: 'brisk', n: 4, chars: ['c03', null, null, null], faceUp: [true, false, false, false], hands: [[], [resupply], [], []], areas: [[], [{ card: intel }], [], []], first: 1 });
    const window = act(openTurn, 1, { t: 'play', card: resupply });
    expect(window.decision?.k).toBe('window');
    expect(hasSkill(window, 0, 'c03.b2')).toBe(false);
  });
});

describe('c09.b1 展示牌庫頂 5 張並分配偽報（輕快，顯）', () => {
  it('混合牌面：偽報分給玩家直接收下，其餘放回牌庫頂', () => {
    const p = picker('brisk');
    const d1 = p(filler);
    const d2 = p(filler);
    const f1 = p(isForgery);
    const t1 = p(single('tide'));
    const f2 = p(isForgery);
    const t2 = p(single('tide'));
    const t3 = p(single('tide'));
    const s0 = start({ ruleset: 'brisk', n: 4, chars: ['c09', null, null, null], faceUp: [false, false, false, false], deckTop: [d1, d2, f1, t1, f2, t2, t3] });
    expect(hasSkill(s0, 0, 'c09.b1')).toBe(true);
    const before = [...s0.players[0]!.hand];
    const evs: ReturnType<typeof eventsOf> = [];
    let s = act(s0, 0, { t: 'skill', skill: 'c09.b1' });
    evs.push(...eventsOf(s));
    expect(s.players[0]!.faceUp).toBe(true);
    expect(s.decision?.k).toBe('choose');
    s = choose(s, 0, [1]);
    s = choose(s, 0, [2]);
    evs.push(...eventsOf(s));
    expect(s.players[1]!.area.map((e) => e.card)).toEqual([f1]);
    expect(s.players[2]!.area.map((e) => e.card)).toEqual([f2]);
    // 剩下的真情報回到牌庫頂（cards[0] 在最上面，陣列尾端是最上面）
    expect(s.deck.slice(-3)).toEqual([t3, t2, t1]);
    expect(s.players[0]!.hand).toEqual(before);
    expect(evs.some((e) => e.t === 'reveal-top' && e.cards.includes(f1))).toBe(true);
    assertNoLeak(s, evs);
  });

  it('5 張全真：全部加入手牌', () => {
    const p = picker('brisk');
    const d1 = p(filler);
    const d2 = p(filler);
    const cards = Array.from({ length: 5 }, () => p(single('tide')));
    const s0 = start({ ruleset: 'brisk', n: 4, chars: ['c09', null, null, null], faceUp: [false, false, false, false], deckTop: [d1, d2, ...cards] });
    const before = [...s0.players[0]!.hand];
    const s = act(s0, 0, { t: 'skill', skill: 'c09.b1' });
    expect(s.players[0]!.hand.sort()).toEqual([...before, ...cards].sort());
    assertNoLeak(s, eventsOf(s));
  });

  it('5 張全偽：全部加入手牌；翻開後不能再使用', () => {
    const p = picker('brisk');
    const d1 = p(filler);
    const d2 = p(filler);
    const cards = Array.from({ length: 5 }, () => p(isForgery));
    const s0 = start({ ruleset: 'brisk', n: 4, chars: ['c09', null, null, null], faceUp: [false, false, false, false], deckTop: [d1, d2, ...cards] });
    const before = [...s0.players[0]!.hand];
    const s = act(s0, 0, { t: 'skill', skill: 'c09.b1' });
    expect(s.players[0]!.hand.sort()).toEqual([...before, ...cards].sort());
    expect(hasSkill(s, 0, 'c09.b1')).toBe(false);
    const open = start({ ruleset: 'brisk', n: 4, chars: ['c09', null, null, null], faceUp: [true, false, false, false], deckTop: [p(filler), p(filler)] });
    expect(hasSkill(open, 0, 'c09.b1')).toBe(false);
  });
});

describe('c13.b1 翻開身分並焚毀偽報（輕快，隱）', () => {
  it('焚毀自己 1 張偽報，可同時焚毀他人 1 張情報；身分只翻開一次', () => {
    const p = picker('brisk');
    const ownForgery = p(isForgery);
    const otherIntel = p(single('tide'));
    const s0 = start({ ruleset: 'brisk', n: 4, chars: ['c13', null, null, null], faceUp: [true, false, false, false], areas: [[{ card: ownForgery }], [{ card: otherIntel }], [], []] });
    expect(hasSkill(s0, 0, 'c13.b1')).toBe(true);
    const evs: ReturnType<typeof eventsOf> = [];
    let s = act(s0, 0, { t: 'skill', skill: 'c13.b1', ref: ownForgery });
    evs.push(...eventsOf(s));
    expect(s.players[0]!.faceUp).toBe(false);
    s = choose(s, 0, ['burn']);
    s = choose(s, 0, [1]);
    s = choose(s, 0, [otherIntel]);
    evs.push(...eventsOf(s));
    expect(s.players[0]!.idRevealed).toBe(true);
    expect(s.players[0]!.idRevealUsed).toBe(true);
    expect(s.players[0]!.area).toEqual([]);
    expect(s.players[1]!.area).toEqual([]);
    expect(s.discard).toEqual(expect.arrayContaining([ownForgery, otherIntel]));
    // 就算再翻開人物，身分已翻過就不能再用
    const again = structuredClone(s);
    again.players[0]!.faceUp = true;
    again.players[0]!.area.push({ card: p(isForgery), mode: 'sealed', origin: 1, sender: 1, via: 'xmit', cause: null, turn: 0 });
    expect(hasSkill(again, 0, 'c13.b1')).toBe(false);
    assertNoLeak(s, evs);
  });

  it('可選擇不焚毀他人的情報；沒有自己的偽報或蓋著時不合法', () => {
    const p = picker('brisk');
    const ownForgery = p(isForgery);
    const otherIntel = p(single('tide'));
    const s0 = start({ ruleset: 'brisk', n: 4, chars: ['c13', null, null, null], faceUp: [true, false, false, false], areas: [[{ card: ownForgery }], [{ card: otherIntel }], [], []] });
    let s = act(s0, 0, { t: 'skill', skill: 'c13.b1', ref: ownForgery });
    s = choose(s, 0, ['skip']);
    expect(s.players[0]!.area).toEqual([]);
    expect(s.players[1]!.area.map((e) => e.card)).toEqual([otherIntel]);
    const noForgery = start({ ruleset: 'brisk', n: 4, chars: ['c13', null, null, null], faceUp: [true, false, false, false], areas: [[{ card: otherIntel }], [], [], []] });
    expect(hasSkill(noForgery, 0, 'c13.b1')).toBe(false);
    const covered = start({ ruleset: 'brisk', n: 4, chars: ['c13', null, null, null], faceUp: [false, false, false, false], areas: [[{ card: ownForgery }], [], [], []] });
    expect(hasSkill(covered, 0, 'c13.b1')).toBe(false);
  });
});

describe('c15.b2 棄 3 張偽報換取情報（輕快，固定）', () => {
  it('翻開身分、棄 3 張偽報，從棄牌堆選牌指定玩家直接收下', () => {
    const p = picker('brisk');
    const f1 = p(isForgery);
    const f2 = p(isForgery);
    const f3 = p(isForgery);
    const keep = p(single('tide'));
    const source = p(single('tide'));
    const s0 = start({ ruleset: 'brisk', n: 4, chars: ['c15', null, null, null], hands: [[f1, f2, f3, keep], [], [], []], discard: [source] });
    expect(hasSkill(s0, 0, 'c15.b2')).toBe(true);
    const evs: ReturnType<typeof eventsOf> = [];
    let s = act(s0, 0, { t: 'skill', skill: 'c15.b2' });
    evs.push(...eventsOf(s));
    expect(s.players[0]!.idRevealed).toBe(true);
    s = choose(s, 0, [f1]);
    s = choose(s, 0, [f2]);
    s = choose(s, 0, [f3]);
    s = choose(s, 0, [source]);
    s = choose(s, 0, [2]);
    evs.push(...eventsOf(s));
    expect(hasCard(s.players[0]!.hand, keep)).toBe(true);
    expect(s.discard).toEqual(expect.arrayContaining([f1, f2, f3]));
    expect(s.discard).not.toContain(source);
    expect(s.players[2]!.area.map((e) => e.card)).toEqual([source]);
    assertNoLeak(s, evs);
  });

  it('偽報不足 3 張、棄牌堆是空的、或不是自己回合時不列出', () => {
    const p = picker('brisk');
    const f1 = p(isForgery);
    const f2 = p(isForgery);
    const source = p(single('tide'));
    const few = start({ ruleset: 'brisk', n: 4, chars: ['c15', null, null, null], hands: [[f1, f2], [], [], []], discard: [source] });
    expect(hasSkill(few, 0, 'c15.b2')).toBe(false);
    const noDiscard = start({ ruleset: 'brisk', n: 4, chars: ['c15', null, null, null], hands: [[f1, f2, p(isForgery)], [], [], []] });
    expect(hasSkill(noDiscard, 0, 'c15.b2')).toBe(false);
    const otherTurn = start({ ruleset: 'brisk', n: 4, chars: ['c15', null, null, null], hands: [[f1, f2, p(isForgery)], [], [], []], discard: [source], first: 1 });
    expect(hasSkill(otherTurn, 0, 'c15.b2')).toBe(false);
  });
});

describe('c20.b2 他人回合焚毀情報或棄牌後送偽報（輕快，固定）', () => {
  it('同一時間點只能一次；不同時間點可以再用（一回合多次）', () => {
    const p = picker('brisk');
    const fg1 = p(isForgery);
    const fg2 = p(isForgery);
    const t1 = p(single('tide'));
    const t2 = p(single('tide'));
    const fill1 = p(single('tide'));
    const fill2 = p(single('tide'));
    const fill3 = p(single('tide'));
    const active1 = p(effect('resupply'));
    const active2 = p(effect('resupply'));
    const s0 = settleSetup(start({
      ruleset: 'brisk',
      n: 4,
      chars: ['c20', null, null, null],
      hands: [[fg1, fg2, fill1, fill2, fill3], [active1, active2], [], []],
      areas: [[{ card: t1 }, { card: t2 }], [], [], []],
      first: 1,
    }));
    // 回合玩家出牌 → 回應窗口；在窗口用第一次（焚毀真情報）
    let s = act(s0, 1, { t: 'play', card: active1 });
    expect(s.decision?.k).toBe('window');
    const evs: ReturnType<typeof eventsOf> = [];
    s = respond(s, [[0, { t: 'skill', skill: 'c20.b2', targets: [1] }]]);
    s = choose(s, 0, ['burn']);
    s = choose(s, 0, [fg1]);
    s = choose(s, 0, [t1]);
    // 收下的偽報觸發 c20.b1 的雇主追問
    s = answerBond(s);
    evs.push(...eventsOf(s));
    expect(s.players[0]!.area.map((e) => e.card)).toEqual([t2]);
    expect(s.players[1]!.area.map((e) => e.card)).toEqual([fg1]);
    expect(s.discard).toContain(t1);
    // 同一個 seq 重新開窗：不能再發動
    expect(s.decision?.k).toBe('window');
    expect(hasSkill(s, 0, 'c20.b2')).toBe(false);
    s = passAll(s);
    // 下一個時間點（回合玩家再出一張牌）可以再用（棄 3 張手牌）
    expect(s.decision?.k).toBe('main');
    s = act(s, 1, { t: 'play', card: active2 });
    expect(hasSkill(s, 0, 'c20.b2')).toBe(true);
    s = respond(s, [[0, { t: 'skill', skill: 'c20.b2', targets: [1] }]]);
    s = choose(s, 0, ['discard']);
    s = choose(s, 0, [fg2]);
    s = choose(s, 0, [fill1]);
    s = choose(s, 0, [fill2]);
    s = choose(s, 0, [fill3]);
    evs.push(...eventsOf(s));
    expect(s.players[1]!.area.map((e) => e.card)).toEqual([fg1, fg2]);
    expect(s.discard).toEqual(expect.arrayContaining([fill1, fill2, fill3]));
    expect(s.players[0]!.hand).toEqual([]);
    assertNoLeak(s, evs);
  });

  it('自己回合、沒有偽報、或沒有任何代價時不列出', () => {
    const p = picker('brisk');
    const fg = p(isForgery);
    const ownTurn = start({ ruleset: 'brisk', n: 4, chars: ['c20', null, null, null], hands: [[fg], [], [], []] });
    expect(hasSkill(ownTurn, 0, 'c20.b2')).toBe(false);
    const noForgery = start({ ruleset: 'brisk', n: 4, chars: ['c20', null, null, null], hands: [[p(filler), p(filler), p(filler), p(filler)], [], [], []], first: 1 });
    expect(hasSkill(noForgery, 0, 'c20.b2')).toBe(false);
    const noCost = start({ ruleset: 'brisk', n: 4, chars: ['c20', null, null, null], hands: [[fg], [], [], []], first: 1 });
    expect(hasSkill(noCost, 0, 'c20.b2')).toBe(false);
  });
});

describe('c23.b2 宣言並檢視身分（輕快，固定）', () => {
  it('猜對：翻開對方身分並收下 1 張未加密情報', () => {
    const p = picker('brisk');
    const hand = Array.from({ length: 4 }, () => p(filler));
    const intel = p(single('tide'));
    const secret = p(encrypted);
    const s0 = start({ ruleset: 'brisk', n: 4, chars: ['c23', null, null, null], hands: [hand, [], [], []], areas: [[], [{ card: intel }, { card: secret }], [], []] });
    expect(hasSkill(s0, 0, 'c23.b2')).toBe(true);
    const all = [...s0.players[0]!.hand]; // 含開局抽牌
    const evs: ReturnType<typeof eventsOf> = [];
    let s = act(s0, 0, { t: 'skill', skill: 'c23.b2', targets: [1] });
    evs.push(...eventsOf(s));
    expect(s.players[0]!.hand).toEqual([]);
    expect(all.length).toBeGreaterThanOrEqual(4);
    s = choose(s, 0, ['amber']); // 座位 1 預設是琥珀社
    evs.push(...eventsOf(s));
    expect(s.players[1]!.idRevealed).toBe(true);
    expect(s.decision?.k).toBe('choose');
    s = choose(s, 0, [intel]);
    evs.push(...eventsOf(s));
    expect(s.players[0]!.area.map((e) => e.card)).toEqual([intel]);
    expect(s.players[1]!.area.map((e) => e.card)).toEqual([secret]);
    expect(evs.some((e) => e.t === 'id-guess' && e.seat === 0 && e.of === 1 && e.correct)).toBe(true);
    assertNoLeak(s, evs);
  });

  it('猜錯：翻開自己的身分，不能拿走情報', () => {
    const p = picker('brisk');
    const hand = Array.from({ length: 4 }, () => p(filler));
    const intel = p(single('tide'));
    const s0 = start({ ruleset: 'brisk', n: 4, chars: ['c23', null, null, null], hands: [hand, [], [], []], areas: [[], [{ card: intel }], [], []] });
    let s = act(s0, 0, { t: 'skill', skill: 'c23.b2', targets: [1] });
    s = choose(s, 0, ['tide']);
    expect(s.players[0]!.idRevealed).toBe(true);
    expect(s.players[1]!.idRevealed).toBe(false);
    expect(s.players[1]!.area.map((e) => e.card)).toEqual([intel]);
    expect(s.players[0]!.area).toEqual([]);
    assertNoLeak(s, eventsOf(s));
  });

  it('手牌少於 4 張、或不是自己回合時不列出', () => {
    const p = picker('brisk');
    const few = start({ ruleset: 'brisk', n: 4, chars: ['c23', null, null, null], hands: [[p(single('tide'))], [], [], []], deckTop: [p(filler), p(filler)] });
    expect(few.players[0]!.hand).toHaveLength(3);
    expect(hasSkill(few, 0, 'c23.b2')).toBe(false);
    const dossier = p(effect('dossier'));
    const otherTurn = start({
      ruleset: 'brisk',
      n: 4,
      chars: ['c23', null, null, null],
      hands: [[p(single('tide')), p(single('tide')), p(single('tide')), p(single('tide'))], [dossier], [], []],
      first: 1,
    });
    const window = act(otherTurn, 1, { t: 'play', card: dossier });
    expect(window.decision?.k).toBe('window');
    expect(hasSkill(window, 0, 'c23.b2')).toBe(false);
  });
});

describe('c01.k4 自己面前放偽報再抽牌（經典，限定）', () => {
  it('翻開人物後使用：偽報進自己情報區並抽 1 張；整局一次', () => {
    const p = picker('classic');
    const fg = p(isForgery);
    const drawn = p(filler);
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c01', null, null, null], hands: [[fg], [], [], []], deckTop: [drawn] });
    expect(hasSkill(s0, 0, 'c01.k4')).toBe(false); // 蓋著
    const before = [...s0.players[0]!.hand];
    let s = act(s0, 0, { t: 'reveal' });
    expect(hasSkill(s, 0, 'c01.k4')).toBe(true);
    s = act(s, 0, { t: 'skill', skill: 'c01.k4', ref: fg });
    expect(s.players[0]!.area.map((e) => e.card)).toEqual([fg]);
    expect(s.players[0]!.hand).not.toContain(fg);
    expect(s.players[0]!.hand).toHaveLength(before.length); // 放掉 1 張、抽 1 張
    expect(s.players[0]!.gameUses).toContain('c01.k4');
    expect(hasSkill(s, 0, 'c01.k4')).toBe(false);
    assertNoLeak(s, eventsOf(s));
  });

  it('手牌沒有偽報時不列出', () => {
    const p = picker('classic');
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c01', null, null, null], hands: [[p(single('tide'))], [], [], []], deckTop: [p(single('amber')), p(single('tide'))] });
    const s = act(s0, 0, { t: 'reveal' });
    expect(hasSkill(s, 0, 'c01.k4')).toBe(false);
  });
});

describe('c02.k2 蓋起並互看身分（經典，○）', () => {
  it('蓋起自己、互相檢視身分；對方是已翻開的潛伏人物時可放偽報並把他蓋起', () => {
    const p = picker('classic');
    const fg = p(isForgery);
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c02', 'c01', null, null], hands: [[fg], [], [], []] });
    let s = act(s0, 0, { t: 'reveal' });
    s.players[1]!.faceUp = true;
    s.players[1]!.charPublic = true;
    expect(hasSkill(s, 0, 'c02.k2')).toBe(true);
    const evs: ReturnType<typeof eventsOf> = [];
    s = act(s, 0, { t: 'skill', skill: 'c02.k2', targets: [1] });
    evs.push(...eventsOf(s));
    expect(s.players[0]!.faceUp).toBe(false);
    expect(s.players[0]!.idKnownBy).toContain(1);
    expect(s.players[1]!.idKnownBy).toContain(0);
    s = choose(s, 0, ['place']);
    s = choose(s, 0, [fg]);
    evs.push(...eventsOf(s));
    expect(s.players[0]!.area.map((e) => e.card)).toEqual([fg]);
    expect(s.players[1]!.faceUp).toBe(false);
    assertNoLeak(s, evs);
  });

  it('對方不是已翻開的潛伏人物時沒有後續；蓋著或不指定他人時不列出', () => {
    const p = picker('classic');
    const fg = p(isForgery);
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c02', 'c11', null, null], hands: [[fg], [], [], []] });
    let s = act(s0, 0, { t: 'reveal' });
    s = act(s, 0, { t: 'skill', skill: 'c02.k2', targets: [1] });
    // c11 不是潛伏人物：沒有可選的放偽報詢問
    expect(s.decision?.k).toBe('main');
    expect(s.players[0]!.faceUp).toBe(false);
    const covered = start({ ruleset: 'classic', n: 4, chars: ['c02', null, null, null] });
    expect(hasSkill(covered, 0, 'c02.k2')).toBe(false);
    const cmds = legalFor(s, 0).filter((c) => c.t === 'skill' && c.skill === 'c02.k2');
    expect(cmds.some((c) => c.t === 'skill' && c.targets?.includes(0))).toBe(false);
  });
});

describe('c02.k3 翻開雙方身分（經典，限定）', () => {
  it('翻開自己與另一人的身分，整局一次', () => {
    const p = picker('classic');
    const fg = p(isForgery);
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c02', null, null, null], hands: [[fg], [], [], []] });
    let s = act(s0, 0, { t: 'reveal' });
    expect(hasSkill(s, 0, 'c02.k3')).toBe(true);
    s = act(s, 0, { t: 'skill', skill: 'c02.k3', targets: [1] });
    expect(s.players[0]!.idRevealed).toBe(true);
    expect(s.players[1]!.idRevealed).toBe(true);
    expect(s.players[0]!.gameUses).toContain('c02.k3');
    expect(hasSkill(s, 0, 'c02.k3')).toBe(false);
    assertNoLeak(s, eventsOf(s));
  });

  it('蓋著時不列出', () => {
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c02', null, null, null] });
    expect(hasSkill(s0, 0, 'c02.k3')).toBe(false);
  });
});

describe('c03.k1 焚毀另一人最多 3 張情報（經典，●）', () => {
  it('可回應但技能不能被作廢；焚毀 2 張後可停手', () => {
    const p = picker('classic');
    const a = p(single('tide'));
    const b = p(isForgery);
    const c = p(single('amber'));
    const voidCard = p(effect('void'));
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c03', null, null, null], hands: [[], [], [voidCard], []], areas: [[], [{ card: a }, { card: b }, { card: c }], [], []] });
    expect(hasSkill(s0, 0, 'c03.k1')).toBe(true);
    let s = act(s0, 0, { t: 'skill', skill: 'c03.k1', targets: [1] });
    expect(s.decision?.k).toBe('window');
    // 堆疊最上層是技能：作廢不能指定它
    expect(hasLegal(s, 2, { t: 'play', card: voidCard })).toBe(false);
    s = passAll(s);
    expect(s.decision?.k).toBe('choose');
    s = choose(s, 0, [a]);
    s = choose(s, 0, [b]);
    s = choose(s, 0, []);
    expect(s.players[1]!.area.map((e) => e.card)).toEqual([c]);
    expect(s.discard).toEqual(expect.arrayContaining([a, b]));
    expect(s.players[0]!.faceUp).toBe(true);
    assertNoLeak(s, eventsOf(s));
  });

  it('目標情報區是空的就不列出；不能指定自己', () => {
    const p = picker('classic');
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c03', null, null, null] });
    expect(hasSkill(s0, 0, 'c03.k1')).toBe(false);
    const withIntel = start({ ruleset: 'classic', n: 4, chars: ['c03', null, null, null], areas: [[], [{ card: p(single('tide')) }], [], []] });
    const cmds = legalFor(withIntel, 0).filter((c) => c.t === 'skill' && c.skill === 'c03.k1');
    expect(cmds).toContainEqual({ t: 'skill', skill: 'c03.k1', targets: [1] });
    expect(cmds.some((c) => c.t === 'skill' && c.targets?.includes(0))).toBe(false);
  });
});

describe('c06.k1 把他人情報放回牌庫頂（經典，●）', () => {
  it('放回牌庫頂並翻開人物', () => {
    const p = picker('classic');
    const intel = p(single('tide'));
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c06', null, null, null], areas: [[], [{ card: intel }], [], []] });
    let s = act(s0, 0, { t: 'skill', skill: 'c06.k1', targets: [1], ref: intel });
    expect(s.decision?.k).toBe('window');
    s = passAll(s);
    expect(s.players[1]!.area).toEqual([]);
    expect(s.deck[s.deck.length - 1]).toBe(intel);
    expect(s.players[0]!.faceUp).toBe(true);
    assertNoLeak(s, eventsOf(s));
  });

  it('目標沒有情報、或指定自己的情報時不列出', () => {
    const p = picker('classic');
    const intel = p(single('tide'));
    const empty = start({ ruleset: 'classic', n: 4, chars: ['c06', null, null, null] });
    expect(hasSkill(empty, 0, 'c06.k1')).toBe(false);
    const own = start({ ruleset: 'classic', n: 4, chars: ['c06', null, null, null], areas: [[{ card: intel }], [], [], []] });
    const cmds = legalFor(own, 0).filter((c) => c.t === 'skill' && c.skill === 'c06.k1');
    expect(cmds).toEqual([]);
  });
});

describe('c09.k1 展示牌庫頂 2 張後放偽報（經典，●）', () => {
  it('展示的牌有偽報時最多放 3 張，否則最多 1 張；展示的牌放回牌庫頂', () => {
    const p = picker('classic');
    const d1 = p(filler);
    const d2 = p(filler);
    const shownForgery = p(isForgery);
    const shownTrue = p(single('tide'));
    const h1 = p(isForgery);
    const h2 = p(isForgery);
    const h3 = p(isForgery);
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c09', null, null, null], hands: [[h1, h2, h3], [], [], []], deckTop: [d1, d2, shownForgery, shownTrue] });
    let s = act(s0, 0, { t: 'skill', skill: 'c09.k1', targets: [1] });
    s = passAll(s);
    expect(s.decision?.k).toBe('choose');
    s = choose(s, 0, [h1]);
    s = choose(s, 0, [h2]);
    s = choose(s, 0, [h3]);
    // 一次放 3 張偽報 → 目標直接出局（經典出局時清除情報區）
    expect(s.players[1]!.alive).toBe(false);
    expect(s.discard).toEqual(expect.arrayContaining([h1, h2, h3]));
    for (const c of [h1, h2, h3]) expect(s.players[0]!.hand).not.toContain(c);
    // cards[0] 最後在最上面（陣列尾端）
    expect(s.deck.slice(-2)).toEqual([shownTrue, shownForgery]);
    assertNoLeak(s, eventsOf(s));

    // 展示的 2 張都不是偽報：最多只能放 1 張
    const q = picker('classic');
    const e1 = q(filler);
    const e2 = q(filler);
    const t1 = q(single('tide'));
    const t2 = q(single('amber'));
    const g1 = q(isForgery);
    const g2 = q(isForgery);
    const s1 = start({ ruleset: 'classic', n: 4, chars: ['c09', null, null, null], hands: [[g1, g2], [], [], []], deckTop: [e1, e2, t1, t2] });
    let u = act(s1, 0, { t: 'skill', skill: 'c09.k1', targets: [1] });
    u = passAll(u);
    u = choose(u, 0, [g1]);
    // 已達上限：不再詢問，直接結算
    expect(u.players[1]!.area.map((e) => e.card)).toEqual([g1]);
    expect(hasCard(u.players[0]!.hand, g2)).toBe(true);
    expect(u.deck.slice(-2)).toEqual([t2, t1]);
  });

  it('翻開之後不能再使用', () => {
    const p = picker('classic');
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c09', null, null, null], areas: [[], [{ card: p(single('tide')) }], [], []] });
    expect(hasSkill(s0, 0, 'c09.k1')).toBe(true);
    const open = structuredClone(s0);
    open.players[0]!.faceUp = true;
    expect(hasSkill(open, 0, 'c09.k1')).toBe(false);
  });
});

describe('c10.k1 抽他人最多 3 張手牌後讓他抽 1 張（經典，●）', () => {
  it('選 2 張隨機抽走，目標再抽 1 張', () => {
    const p = picker('classic');
    const hand = Array.from({ length: 3 }, () => p(filler));
    const drawn = p(filler);
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c10', null, null, null], hands: [[], hand, [], []], deckTop: [drawn] });
    const before = [...s0.players[0]!.hand];
    let s = act(s0, 0, { t: 'skill', skill: 'c10.k1', targets: [1] });
    s = passAll(s);
    expect(s.decision?.k).toBe('choose');
    const evs: ReturnType<typeof eventsOf> = [];
    s = choose(s, 0, ['2']);
    evs.push(...eventsOf(s));
    expect(s.players[0]!.hand).toHaveLength(before.length + 2);
    expect(s.players[1]!.hand).toHaveLength(2); // 3 - 2 + 1
    expect(evs.filter((e) => e.t === 'take')).toHaveLength(2);
    expect(evs.some((e) => e.t === 'draw' && e.seat === 1)).toBe(true);
    assertNoLeak(s, evs);
  });

  it('目標沒有手牌、或指定自己時不列出', () => {
    const p = picker('classic');
    const empty = start({ ruleset: 'classic', n: 4, chars: ['c10', null, null, null] });
    expect(hasSkill(empty, 0, 'c10.k1')).toBe(false);
    const withHand = start({ ruleset: 'classic', n: 4, chars: ['c10', null, null, null], hands: [[], [p(filler)], [], []] });
    const cmds = legalFor(withHand, 0).filter((c) => c.t === 'skill' && c.skill === 'c10.k1');
    expect(cmds).toEqual([{ t: 'skill', skill: 'c10.k1', targets: [1] }]);
  });
});

describe('c18.k3 把自己一張真情報收為手牌（經典，限定）', () => {
  it('真情報回到手牌；偽報不能選；整局一次', () => {
    const p = picker('classic');
    const real = p(single('tide'));
    const fg = p(isForgery);
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c18', null, null, null], areas: [[{ card: real }, { card: fg }], [], [], []] });
    expect(s0.players[0]!.faceUp).toBe(true); // c18 在經典是翻開的人物
    const cmds = legalFor(s0, 0).filter((c) => c.t === 'skill' && c.skill === 'c18.k3');
    expect(cmds).toEqual([{ t: 'skill', skill: 'c18.k3', ref: real }]);
    const s = act(s0, 0, { t: 'skill', skill: 'c18.k3', ref: real });
    expect(s.players[0]!.area.map((e) => e.card)).toEqual([fg]);
    expect(s.players[0]!.hand).toContain(real);
    expect(s.players[0]!.gameUses).toContain('c18.k3');
    expect(hasSkill(s, 0, 'c18.k3')).toBe(false);
    assertNoLeak(s, eventsOf(s));
  });
});

describe('c19.k2 給 4 張手牌換一張情報（經典，○）', () => {
  it('付 4 張手牌、獲得目標一張情報；一回合可多次', () => {
    const p = picker('classic');
    const hand = Array.from({ length: 8 }, () => p(filler));
    const i1 = p(single('tide'));
    const i2 = p(single('amber'));
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c19', null, null, null], hands: [hand, [], [], []], areas: [[], [{ card: i1 }, { card: i2 }], [], []] });
    expect(hasSkill(s0, 0, 'c19.k2')).toBe(true);
    const all = [...s0.players[0]!.hand]; // 含開局抽牌
    let s = act(s0, 0, { t: 'skill', skill: 'c19.k2', targets: [1] });
    for (const c of all.slice(0, 4)) s = choose(s, 0, [c]);
    s = choose(s, 0, [i1]);
    expect(s.players[0]!.hand).toHaveLength(all.length - 4);
    expect(s.players[1]!.hand).toHaveLength(4);
    expect(s.players[0]!.area.map((e) => e.card)).toEqual([i1]);
    // 一回合可多次：還有 4 張以上的手牌與 1 張情報
    expect(hasSkill(s, 0, 'c19.k2')).toBe(true);
    s = act(s, 0, { t: 'skill', skill: 'c19.k2', targets: [1] });
    for (const c of all.slice(4, 8)) s = choose(s, 0, [c]);
    s = choose(s, 0, [i2]);
    expect(s.players[0]!.hand).toHaveLength(all.length - 8);
    expect(s.players[0]!.area.map((e) => e.card).sort()).toEqual([i1, i2].sort());
    expect(hasSkill(s, 0, 'c19.k2')).toBe(false);
    assertNoLeak(s, eventsOf(s));
  });

  it('手牌不足 4 張、或目標沒有情報時不列出', () => {
    const p = picker('classic');
    const few = start({ ruleset: 'classic', n: 4, chars: ['c19', null, null, null], hands: [[p(filler)], [], [], []], areas: [[], [{ card: p(single('tide')) }], [], []] });
    expect(few.players[0]!.hand).toHaveLength(3); // 1 張手牌＋開局抽 2 張
    expect(hasSkill(few, 0, 'c19.k2')).toBe(false);
    const noIntel = start({ ruleset: 'classic', n: 4, chars: ['c19', null, null, null], hands: [Array.from({ length: 4 }, () => p(filler)), [], [], []] });
    expect(hasSkill(noIntel, 0, 'c19.k2')).toBe(false);
  });
});

describe('c19.k3 棄 2 張真情報換一張情報（經典，限定）', () => {
  it('棄自己 2 張真情報，獲得他人任一張情報', () => {
    const p = picker('classic');
    const a = p(single('tide'));
    const b = p(single('amber'));
    const fg = p(isForgery);
    const take = p(single('tide'));
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c19', null, null, null], areas: [[{ card: a }, { card: b }, { card: fg }], [{ card: take }], [], []] });
    expect(hasSkill(s0, 0, 'c19.k3')).toBe(true);
    let s = act(s0, 0, { t: 'skill', skill: 'c19.k3', targets: [1] });
    s = choose(s, 0, [a]);
    s = choose(s, 0, [b]);
    s = choose(s, 0, [take]);
    expect(s.discard).toEqual(expect.arrayContaining([a, b]));
    expect(s.players[0]!.area.map((e) => e.card).sort()).toEqual([fg, take].sort());
    expect(s.players[1]!.area).toEqual([]);
    expect(hasSkill(s, 0, 'c19.k3')).toBe(false);
    assertNoLeak(s, eventsOf(s));
  });

  it('真情報不足 2 張、或目標沒有情報時不列出', () => {
    const p = picker('classic');
    const few = start({ ruleset: 'classic', n: 4, chars: ['c19', null, null, null], areas: [[{ card: p(single('tide')) }], [{ card: p(single('tide')) }], [], []] });
    expect(hasSkill(few, 0, 'c19.k3')).toBe(false);
    const noTarget = start({ ruleset: 'classic', n: 4, chars: ['c19', null, null, null], areas: [[{ card: p(single('tide')) }, { card: p(single('amber')) }], [], [], []] });
    expect(hasSkill(noTarget, 0, 'c19.k3')).toBe(false);
  });
});

describe('c25.k2 翻開身分焚毀場上偽報（經典，○）', () => {
  it('跨玩家焚毀最多 3 張偽報並翻開身分', () => {
    const p = picker('classic');
    const own1 = p(isForgery);
    const own2 = p(isForgery);
    const other = p(isForgery);
    const spare = p(isForgery);
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c25', null, null, null], areas: [[{ card: own1 }, { card: own2 }], [{ card: other }], [{ card: spare }], []] });
    expect(hasSkill(s0, 0, 'c25.k2')).toBe(true);
    let s = act(s0, 0, { t: 'skill', skill: 'c25.k2' });
    expect(s.players[0]!.idRevealed).toBe(true);
    s = choose(s, 0, [0]);
    s = choose(s, 0, [own1]);
    s = choose(s, 0, [1]);
    s = choose(s, 0, [other]);
    s = choose(s, 0, []);
    expect(s.discard).toEqual(expect.arrayContaining([own1, other]));
    expect(s.players[0]!.area.map((e) => e.card)).toEqual([own2]);
    expect(s.players[1]!.area).toEqual([]);
    expect(s.players[2]!.area.map((e) => e.card)).toEqual([spare]);
    assertNoLeak(s, eventsOf(s));
  });

  it('場上沒有偽報時不列出', () => {
    const p = picker('classic');
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c25', null, null, null], areas: [[], [{ card: p(single('tide')) }], [], []] });
    expect(hasSkill(s0, 0, 'c25.k2')).toBe(false);
  });
});

describe('c25.k3 棄光手牌把偽報丟給男性（經典，限定）', () => {
  it('棄光手牌並把自己的偽報放到男性玩家面前；整局一次', () => {
    const p = picker('classic');
    const fg = p(isForgery);
    const h1 = p(filler);
    const h2 = p(filler);
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c25', 'c11', null, null], hands: [[h1, h2], [], [], []], areas: [[{ card: fg }], [], [], []] });
    expect(hasSkill(s0, 0, 'c25.k3')).toBe(true);
    const s = act(s0, 0, { t: 'skill', skill: 'c25.k3', targets: [1], ref: fg });
    expect(s.players[0]!.hand).toEqual([]);
    expect(s.players[0]!.area).toEqual([]);
    expect(s.players[1]!.area.map((e) => e.card)).toEqual([fg]);
    expect(s.players[0]!.gameUses).toContain('c25.k3');
    expect(hasSkill(s, 0, 'c25.k3')).toBe(false);
    assertNoLeak(s, eventsOf(s));
  });

  it('沒有偽報、或沒有男性目標時不列出', () => {
    const p = picker('classic');
    const noForgery = start({ ruleset: 'classic', n: 4, chars: ['c25', 'c11', null, null], areas: [[{ card: p(single('tide')) }], [], [], []] });
    expect(hasSkill(noForgery, 0, 'c25.k3')).toBe(false);
    const noMale = start({ ruleset: 'classic', n: 4, chars: ['c25', 'c17', null, null], areas: [[{ card: p(isForgery) }], [], [], []] });
    expect(hasSkill(noMale, 0, 'c25.k3')).toBe(false);
  });
});

describe('批次 G 隱藏資訊', () => {
  it('身分檢視事件只給檢視者；蓋著人物的技能 id 不出現在別人的合法指令與事件', () => {
    const p = picker('classic');
    const fg = p(isForgery);
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c02', 'c01', null, null], hands: [[fg], [], [], []] });
    let s = act(s0, 0, { t: 'reveal' });
    s.players[1]!.faceUp = true;
    s.players[1]!.charPublic = true;
    const evs: ReturnType<typeof eventsOf> = [];
    s = act(s, 0, { t: 'skill', skill: 'c02.k2', targets: [1] });
    evs.push(...eventsOf(s));
    s = choose(s, 0, ['skip']);
    evs.push(...eventsOf(s));
    expect(findLeaks(s, evs)).toEqual([]);
    // 座位 2 看不到兩人的身分
    expect(s.players[0]!.idKnownBy).toContain(1);
    const spectatorLeaks = findLeaks(s, evs);
    expect(spectatorLeaks).toEqual([]);
  });
});
