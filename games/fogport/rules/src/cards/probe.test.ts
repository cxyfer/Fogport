import { seatViewer } from '@platform/game-sdk';
import { describe, expect, it } from 'vitest';
import { act, assertNoLeak, choose, effect, eventsOf, legalFor, picker, respond, single, start } from '../fixtures/kit';
import type { FEvent, FState } from '../types';
import { view } from '../view';

/** 覆寫手牌與牌庫（kit 會先替先手抽 2 張回合開始的牌） */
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

function playToWindow(s0: FState, card: string, targets: number[]): { s: FState; events: FEvent[] } {
  const s = act(s0, 0, { t: 'play', card, targets });
  return { s, events: [...eventsOf(s)] };
}

describe.each(['brisk', 'classic'] as const)('probe 探口風（%s）', (ruleset) => {
  it('面朝下使用：第三方看不到 token 但看得到效果，可用回應牌；目標依身分抽 2', () => {
    const pick = picker(ruleset);
    const probe = pick((c) => c.action === 'probe' && c.identityTable!.byFaction.amber === 'draw2');
    const held = pick(single('tide'));
    const voidCard = pick(effect('void'));
    const [d1, d2] = [pick(single('amber')), pick(single('tide'))];
    const s0 = start({ ruleset, n: 4, hands: [[], [held], [voidCard], []] });
    const base = rig(s0, [[probe], [held], [voidCard], []], [d1, d2]);
    expect(legalFor(base, 0)).toContainEqual({ t: 'play', card: probe, targets: [1] });

    const { s, events } = playToWindow(base, probe, [1]);
    // 面朝下：2、3 號看不到實體 token，功能種類公開
    expect(view(s, seatViewer(2)).stack[0]!.card).toBeNull();
    expect(view(s, seatViewer(2)).stack[0]!.effect).toBe('probe');
    expect(view(s, seatViewer(3)).stack[0]!.card).toBeNull();
    expect(view(s, seatViewer(1)).stack[0]!.card).toBe(probe);
    // 第三方可以用品種相符的回應牌（作廢）
    expect(legalFor(s, 2).some((c) => c.t === 'play' && c.card === voidCard)).toBe(true);

    // 結算：目標抽 2 張，探口風移出遊戲（只有使用者與目標知道是哪張）
    const out = respond(s, [], events);
    expect(out.players[1]!.hand).toHaveLength(3);
    expect(out.exile).toEqual([{ card: probe, knownBy: [0, 1] }]);
    expect(out.discard).not.toContain(probe);
    assertNoLeak(out, events);
  });

  it('目標是棄 1 時由目標本人選牌，之後移出遊戲', () => {
    const pick = picker(ruleset);
    const probe = pick((c) => c.action === 'probe' && c.identityTable!.byFaction.amber === 'discard1');
    const [h1, h2] = [pick(single('tide')), pick(single('amber'))];
    const s0 = start({ ruleset, n: 4, hands: [[], [h1, h2], [], []] });
    const { s: atWindow, events } = playToWindow(rig(s0, [[probe], [h1, h2], [], []]), probe, [1]);
    const s1 = respond(atWindow, [], events);
    expect(s1.decision).toMatchObject({ k: 'choose', seat: 1 });
    const s2 = choose(s1, 1, [h1]);
    expect(s2.players[1]!.hand).toEqual([h2]);
    expect(s2.discard).toContain(h1);
    expect(eventsOf(s2)).toContainEqual({ t: 'discard', seat: 1, card: h1, reason: 'effect' });
    expect(s2.exile).toEqual([{ card: probe, knownBy: [0, 1] }]);
    assertNoLeak(s2);
  });

  it('結算前目標已出局：結算失敗，面朝下的牌直接移出遊戲', () => {
    const pick = picker(ruleset);
    const probe = pick((c) => c.action === 'probe');
    const s0 = start({ ruleset, n: 4, hands: [[], [], [], []] });
    const { s: atWindow, events } = playToWindow(rig(s0, [[probe], [], [], []]), probe, [1]);
    const broken = structuredClone(atWindow);
    broken.players[1]!.alive = false;
    const out = respond(broken, [], events);
    expect(events.some((e) => e.t === 'fizzle')).toBe(true);
    expect(out.exile).toEqual([{ card: probe, knownBy: [0, 1] }]);
  });
});
