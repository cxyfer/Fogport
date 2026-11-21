import { seatViewer } from '@platform/game-sdk';
import { describe, expect, it } from 'vitest';
import { CARD_IMPLS } from './index';
import { act, effect, hasLegal, passAll, picker, respond, start } from '../fixtures/kit';
import { view } from '../view';
import type { Act, FEvent, StackItem } from '../types';

// 作廢（void）：只針對堆疊上的牌；作廢本身可以被作廢；技能與 unvoidable 的項目不是合法目標。

describe('作廢', () => {
  it('經典：回應他人使用的急件，急件失效（turnLocks 不變）；作廢本身可以被作廢', () => {
    const pick = picker('classic');
    const lock = pick(effect('lock'));
    const v1 = pick(effect('void'));
    const v2 = pick(effect('void'));
    let s = start({ ruleset: 'classic', n: 4, hands: [[lock], [v1], [v2]], deckTop: [pick(), pick()] });
    const ev: FEvent[] = [];
    s = act(s, 0, { t: 'play', card: lock, targets: [2] });
    s = respond(s, [[1, { t: 'play', card: v1 }]], ev);
    s = respond(s, [[2, { t: 'play', card: v2 }]], ev);
    s = passAll(s, ev);
    // v2 先結算：作廢 v1；v1 失效，急件照常生效
    expect(s.turnLocks).toEqual([2]);
    expect(ev).toContainEqual({ t: 'resolve', item: expect.any(Number), voided: true });
  });

  it('輕快：可以作廢自己剛打出的牌；經典只能回應他人的牌', () => {
    for (const ruleset of ['brisk', 'classic'] as const) {
      const pick = picker(ruleset);
      const lock = pick(effect('lock'));
      const v0 = pick(effect('void'));
      const v1 = pick(effect('void'));
      const s = start({ ruleset, n: 4, hands: [[lock, v0], [v1], [], []], deckTop: [pick(), pick()] });
      const t = act(s, 0, { t: 'play', card: lock, targets: [1] });
      expect(hasLegal(t, 0, { t: 'play', card: v0 })).toBe(ruleset === 'brisk');
      expect(hasLegal(t, 1, { t: 'play', card: v1 })).toBe(true);
    }
  });

  it('技能不是合法目標，也不能繞過命令直接作廢技能', () => {
    const pick = picker('classic');
    const v = pick(effect('void'));
    const s = start({ ruleset: 'classic', n: 4, hands: [[v]], deckTop: [pick(), pick()] });
    const skillItem: StackItem = {
      id: s.seq++,
      by: 2,
      src: 'skill',
      effect: 'drawThree',
      card: null,
      as: null,
      from: null,
      skill: 'c25.k1',
      targets: [],
      ref: null,
      cards: [],
      data: {},
      refItem: null,
      xmitId: null,
      voided: false,
      unvoidable: false,
    };
    s.stack.push(skillItem);
    const impl = CARD_IMPLS.void!;
    expect(impl.args(view(s, seatViewer(0)), 0, { at: 'point', point: 'card', actor: 0 })).toEqual([]);
    expect(impl.valid(s, { by: 0, refItem: skillItem.id } as unknown as Act)).toBe(false);
  });

  it('unvoidable 的項目不列出、也不能作廢', () => {
    const pick = picker('classic');
    const lock = pick(effect('lock'));
    const v = pick(effect('void'));
    const s = start({ ruleset: 'classic', n: 4, hands: [[v]], deckTop: [pick(), pick()] });
    const item: StackItem = {
      id: s.seq++,
      by: 0,
      src: 'card',
      effect: 'lock',
      card: lock,
      as: null,
      from: 'hand',
      skill: null,
      targets: [1],
      ref: null,
      cards: [],
      data: {},
      refItem: null,
      xmitId: null,
      voided: false,
      unvoidable: true,
    };
    s.stack.push(item);
    const impl = CARD_IMPLS.void!;
    expect(impl.args(view(s, seatViewer(1)), 1, { at: 'point', point: 'card', actor: 0 })).toEqual([]);
    expect(impl.valid(s, { by: 1, refItem: item.id } as unknown as Act)).toBe(false);
  });
});
