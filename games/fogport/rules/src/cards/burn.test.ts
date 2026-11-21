import { describe, expect, it } from 'vitest';
import { act, and, effect, encrypted, hasColor, hasLegal, isForgery, passAll, picker, start } from '../fixtures/kit';
import type { FEvent } from '../types';

describe('焚毀', () => {
  it('輕快：出牌階段焚毀一張已收下的偽報（自己或他人）', () => {
    const pick = picker('brisk');
    const f = pick(isForgery);
    const burn = pick(effect('burn'));
    let s = start({ ruleset: 'brisk', n: 4, hands: [[burn], [], [], []], areas: [[], [{ card: f }]], deckTop: [pick(), pick()] });
    const ev: FEvent[] = [];
    s = passAll(act(s, 0, { t: 'play', card: burn, targets: [1], ref: f }), ev);
    expect(s.players[1]!.area).toEqual([]);
    expect(s.discard).toContain(f);
    expect(ev).toContainEqual({ t: 'burn', seat: 1, card: f, by: 0 });
  });

  it('輕快：加密的偽報不能焚毀', () => {
    const pick = picker('brisk');
    const ef = pick(and(isForgery, encrypted));
    const burn = pick(effect('burn'));
    const s = start({ ruleset: 'brisk', n: 4, hands: [[burn], [], [], []], areas: [[{ card: ef }]], deckTop: [pick(), pick()] });
    expect(hasLegal(s, 0, { t: 'play', card: burn, targets: [0], ref: ef })).toBe(false);
  });

  it('經典：可以焚毀任一玩家的偽報，包含複合情報', () => {
    const pick = picker('classic');
    const df = pick(and(isForgery, hasColor('tide')));
    const burn = pick(effect('burn'));
    let s = start({ ruleset: 'classic', n: 4, hands: [[burn], [], [], []], areas: [[], [{ card: df }]], deckTop: [pick(), pick()] });
    s = passAll(act(s, 0, { t: 'play', card: burn, targets: [1], ref: df }));
    expect(s.players[1]!.area).toEqual([]);
    expect(s.discard).toContain(df);
  });

  it('不是偽報、或目標已出局時沒有合法指令', () => {
    const pick = picker('brisk');
    const t = pick((c) => c.intel.classes.length === 1 && c.intel.classes[0] === 'tide');
    const f = pick(isForgery);
    const burn = pick(effect('burn'));
    const s = start({ ruleset: 'brisk', n: 4, hands: [[burn], [], [], []], areas: [[{ card: t }], [{ card: f }]], deckTop: [pick(), pick()] });
    expect(hasLegal(s, 0, { t: 'play', card: burn, targets: [0], ref: t })).toBe(false);
    const dead = structuredClone(s);
    dead.players[1]!.alive = false;
    expect(hasLegal(dead, 0, { t: 'play', card: burn, targets: [1], ref: f })).toBe(false);
  });
});
