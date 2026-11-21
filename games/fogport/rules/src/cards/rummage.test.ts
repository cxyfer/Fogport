import { seatViewer } from '@platform/game-sdk';
import { describe, expect, it } from 'vitest';
import { CARD_IMPLS } from '../cards/index';
import { act, choose, effect, eventsOf, filler, legalFor, picker, respond, single, start } from '../fixtures/kit';
import type { Act, FState } from '../types';
import { view } from '../view';

/** 覆寫先手的手牌與牌庫（kit 會先替他抽 2 張回合開始的牌） */
function rig(s0: FState, hand: string[]): FState {
  const s = structuredClone(s0);
  const p = s.players[0]!;
  p.hand = [...hand];
  for (const c of hand) s.known[c] = [0];
  s.deck = [];
  return s;
}

function play(s0: FState, seat: number, card: string, targets: number[]) {
  const events: ReturnType<typeof eventsOf> = [];
  let s = act(s0, seat, { t: 'play', card, targets });
  events.push(...eventsOf(s));
  s = respond(s, [], events);
  return { s, events };
}

describe('rummage 抄檢（輕快）', () => {
  it('檢視目標手牌並選 1 張棄置；只有使用者看得到選項', () => {
    const pick = picker('brisk');
    const card = pick(effect('rummage'));
    const own = pick(single('amber'));
    const h1 = pick(single('tide'));
    const h2 = pick(single('forgery'));
    const s0 = start({ ruleset: 'brisk', n: 4, hands: [[], [h1, h2], [], []] });
    expect(legalFor(rig(s0, [card, own]), 0)).toContainEqual({ t: 'play', card, targets: [1] });
    const { s: s1 } = play(rig(s0, [card, own]), 0, card, [1]);
    expect(s1.decision).toMatchObject({ k: 'choose', seat: 0 });
    const q = s1.decision && s1.decision.k === 'choose' ? s1.decision.q : null;
    expect(q && 'options' in q ? [...q.options].sort() : []).toEqual([h1, h2].sort());
    // 隱藏資訊：其他座位看不到目標手牌，使用者看得到
    expect(view(s1, seatViewer(2)).players[1]!.hand).toEqual([]);
    expect([...view(s1, seatViewer(0)).players[1]!.hand].sort()).toEqual([h1, h2].sort());
    const s2 = choose(s1, 0, [h1]);
    expect(s2.players[1]!.hand).toEqual([h2]);
    expect(s2.discard).toContain(h1);
    expect(eventsOf(s2)).toContainEqual({ t: 'discard', seat: 1, card: h1, reason: 'effect' });
  });

  it('目標手牌為空：可以指定，但沒有牌可棄', () => {
    const pick = picker('brisk');
    const card = pick(effect('rummage'));
    const s0 = start({ ruleset: 'brisk', n: 4, hands: [[], [], [], []] });
    const { s } = play(rig(s0, [card]), 0, card, [1]);
    expect(s.decision?.k).toBe('main');
    expect(s.players[1]!.hand).toEqual([]);
  });

  it('目標已出局：不是合法參數', () => {
    const pick = picker('brisk');
    const card = pick(effect('rummage'));
    const s0 = start({ ruleset: 'brisk', n: 4, hands: [[], [pick(single('tide'))], [], []] });
    const s = rig(s0, [card]);
    s.players[1]!.alive = false;
    expect(legalFor(s, 0).some((c) => c.t === 'play' && c.card === card && c.targets?.includes(1))).toBe(false);
  });
});

describe('rummage 多目標（ModHooks.extraTargets，c07.b1）', () => {
  const actOf = (targets: number[]): Act => ({
    by: 0,
    src: 'card',
    effect: 'rummage',
    card: 'x',
    as: null,
    from: 'hand',
    skill: null,
    targets,
    ref: null,
    cards: [],
    data: {},
  });

  it('擁有者的抄檢只列恰好 2 個目標，逐一檢視並各棄 1 張', () => {
    const pick = picker('brisk');
    const card = pick(effect('rummage'));
    const h1 = pick(single('tide'));
    const h2 = pick(single('amber'));
    const h3 = pick(single('forgery'));
    const s0 = start({
      ruleset: 'brisk',
      n: 4,
      chars: ['c07', null, null, null],
      hands: [[], [h1, h3], [h2], []],
      deckTop: [pick(filler)],
    });
    const s = rig(s0, [card]);
    const plays = legalFor(s, 0).filter((c) => c.t === 'play' && c.card === card);
    expect(plays).toContainEqual({ t: 'play', card, targets: [1, 2] });
    expect(plays.every((c) => c.t === 'play' && c.targets?.length === 2)).toBe(true);

    let t = play(s, 0, card, [1, 2]).s;
    expect(t.decision).toMatchObject({ k: 'choose', seat: 0 });
    const q1 = t.decision && t.decision.k === 'choose' ? t.decision.q : null;
    expect(q1 && 'options' in q1 ? [...q1.options].sort() : []).toEqual([h1, h3].sort());
    t = choose(t, 0, [h1]);
    // 第二個目標接著問，選項是另一個人的手牌
    const q2 = t.decision && t.decision.k === 'choose' ? t.decision.q : null;
    expect(q2 && 'options' in q2 ? [...q2.options] : []).toEqual([h2]);
    t = choose(t, 0, [h2]);
    expect(t.players[1]!.hand).toEqual([h3]);
    expect(t.players[2]!.hand).toEqual([]);
    expect(t.discard).toEqual(expect.arrayContaining([h1, h2]));
    expect(t.decision).toMatchObject({ k: 'main' });
  });

  it('手牌為空的目標跳過，不影響另一個目標', () => {
    const pick = picker('brisk');
    const card = pick(effect('rummage'));
    const h2 = pick(single('amber'));
    const s0 = start({
      ruleset: 'brisk',
      n: 4,
      chars: ['c07', null, null, null],
      hands: [[], [], [h2], []],
      deckTop: [pick(filler)],
    });
    let t = play(rig(s0, [card]), 0, card, [1, 2]).s;
    const q = t.decision && t.decision.k === 'choose' ? t.decision.q : null;
    expect(q && 'options' in q ? [...q.options] : []).toEqual([h2]);
    t = choose(t, 0, [h2]);
    expect(t.discard).toContain(h2);
  });

  it('沒有技能時只列 1 個目標；valid 接受 1 個、拒絕 2 個，擁有者最多接受 1 + N 個', () => {
    const pick = picker('brisk');
    const card = pick(effect('rummage'));
    const base = start({
      ruleset: 'brisk',
      n: 4,
      hands: [[], [pick(single('tide'))], [pick(single('amber'))], []],
      deckTop: [pick(filler)],
    });
    const plain = rig(base, [card]);
    const plays = legalFor(plain, 0).filter((c) => c.t === 'play' && c.card === card);
    expect(plays).toContainEqual({ t: 'play', card, targets: [1] });
    expect(plays.every((c) => c.t === 'play' && c.targets?.length === 1)).toBe(true);

    const impl = CARD_IMPLS.rummage;
    expect(impl.valid(plain, actOf([1]))).toBe(true);
    expect(impl.valid(plain, actOf([1, 2]))).toBe(false);

    const skilled = start({
      ruleset: 'brisk',
      n: 4,
      chars: ['c07', null, null, null],
      hands: [[], [pick(single('tide'))], [pick(single('amber'))], []],
      deckTop: [pick(filler)],
    });
    expect(impl.valid(skilled, actOf([1, 2]))).toBe(true);
    expect(impl.valid(skilled, actOf([1, 2, 3]))).toBe(false);
    expect(impl.valid(skilled, actOf([1, 1]))).toBe(false);
  });
});
