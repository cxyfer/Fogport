import { describe, expect, it } from 'vitest';
import { act, effect, eventsOf, picker, respond, single, start } from '../fixtures/kit';
import type { FState } from '../types';

/** 覆寫先手的手牌與牌庫（kit 會先替他抽 2 張回合開始的牌） */
function rig(s0: FState, hand: string[], deckTop: string[], discard: string[] = []): FState {
  const s = structuredClone(s0);
  const p = s.players[0]!;
  p.hand = [...hand];
  for (const c of hand) s.known[c] = [0];
  s.deck = [...deckTop].reverse();
  s.discard = [...discard];
  return s;
}

function play(s0: FState, seat: number, card: string) {
  const events: ReturnType<typeof eventsOf> = [];
  let s = act(s0, seat, { t: 'play', card });
  events.push(...eventsOf(s));
  s = respond(s, [], events);
  return { s, events };
}

describe('dossier 密卷（輕快）', () => {
  it('場上真情報超過 7 張抽 3 張', () => {
    const pick = picker('brisk');
    const card = pick(effect('dossier'));
    const t = Array.from({ length: 8 }, () => pick((x) => x.intel.classes.includes('tide') || x.intel.classes.includes('amber')));
    const [d1, d2, d3] = [pick(single('tide')), pick(single('amber')), pick(single('tide'))];
    const s0 = start({
      ruleset: 'brisk',
      n: 4,
      hands: [[card]],
      areas: [
        [{ card: t[0]! }, { card: t[4]! }],
        [{ card: t[1]! }, { card: t[5]! }],
        [{ card: t[2]! }, { card: t[6]! }],
        [{ card: t[3]! }, { card: t[7]! }],
      ],
    });
    const { s } = play(rig(s0, [card], [d1, d2, d3]), 0, card);
    expect(s.players[0]!.hand).toEqual([d1, d2, d3]);
  });

  it('場上真情報 5–7 張抽 2 張', () => {
    const pick = picker('brisk');
    const card = pick(effect('dossier'));
    const t = Array.from({ length: 5 }, () => pick((x) => x.intel.classes.includes('tide') || x.intel.classes.includes('amber')));
    const [d1, d2] = [pick(single('tide')), pick(single('amber'))];
    const s0 = start({
      ruleset: 'brisk',
      n: 4,
      hands: [[card]],
      areas: [[{ card: t[0]! }, { card: t[4]! }], [{ card: t[1]! }], [{ card: t[2]! }], [{ card: t[3]! }]],
    });
    const { s } = play(rig(s0, [card], [d1, d2]), 0, card);
    expect(s.players[0]!.hand).toEqual([d1, d2]);
  });

  it('牌庫空時先把棄牌堆洗入再抽（D-RULE-20）', () => {
    const pick = picker('brisk');
    const card = pick(effect('dossier'));
    const t = Array.from({ length: 5 }, () => pick((x) => x.intel.classes.includes('tide') || x.intel.classes.includes('amber')));
    const [d1, d2] = [pick(single('tide')), pick(single('amber'))];
    const s0 = start({
      ruleset: 'brisk',
      n: 4,
      hands: [[card]],
      areas: [[{ card: t[0]! }, { card: t[4]! }], [{ card: t[1]! }], [{ card: t[2]! }], [{ card: t[3]! }]],
    });
    const { s } = play(rig(s0, [card], [], [d1, d2]), 0, card);
    expect([...s.players[0]!.hand].sort()).toEqual([d1, d2].sort());
    expect(s.discard).toEqual([card]);
  });

  it('場上真情報只有 4 張：結算失敗，不抽牌', () => {
    const pick = picker('brisk');
    const card = pick(effect('dossier'));
    const t = Array.from({ length: 4 }, () => pick((x) => x.intel.classes.includes('tide') || x.intel.classes.includes('amber')));
    const s0 = start({
      ruleset: 'brisk',
      n: 4,
      hands: [[card]],
      areas: t.map((x) => [{ card: x }]),
    });
    const { s, events } = play(rig(s0, [card], [pick(single('tide'))]), 0, card);
    expect(s.players[0]!.hand).toEqual([]);
    expect(events.some((e) => e.t === 'fizzle' && e.reason === 'cond')).toBe(true);
  });
});
