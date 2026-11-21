import { describe, expect, it } from 'vitest';
import { act, effect, hasLegal, passAll, picker, respond, start, withSkillImpls } from '../fixtures/kit';

describe('挑撥', () => {
  it('把他人牌的第一個目標改成另一人（可以指定自己）', () => {
    const pick = picker('brisk');
    const lock = pick(effect('lock'));
    const dv = pick(effect('divert'));
    let s = start({ ruleset: 'brisk', n: 4, hands: [[lock], [], [dv], []], deckTop: [pick(), pick()] });
    s = act(s, 0, { t: 'play', card: lock, targets: [1] });
    s = respond(s, [[2, { t: 'play', card: dv, targets: [3] }]]);
    s = passAll(s);
    expect(s.turnLocks).toEqual([3]);
  });

  it('不能指定原使用者、原本的目標或已出局者；可以指定自己', () => {
    const pick = picker('brisk');
    const lock = pick(effect('lock'));
    const dv = pick(effect('divert'));
    let s = start({ ruleset: 'brisk', n: 4, hands: [[lock], [], [dv], []], deckTop: [pick(), pick()] });
    s = act(s, 0, { t: 'play', card: lock, targets: [1] });
    expect(hasLegal(s, 2, { t: 'play', card: dv, targets: [0] })).toBe(false);
    expect(hasLegal(s, 2, { t: 'play', card: dv, targets: [1] })).toBe(false);
    expect(hasLegal(s, 2, { t: 'play', card: dv, targets: [2] })).toBe(true);
    expect(hasLegal(s, 2, { t: 'play', card: dv, targets: [3] })).toBe(true);
    const dead = structuredClone(s);
    dead.players[3]!.alive = false;
    expect(hasLegal(dead, 2, { t: 'play', card: dv, targets: [3] })).toBe(false);
  });

  it('只能回應指定的牌種，也不能回應自己用的牌', () => {
    const pick = picker('brisk');
    const f = pick((c) => c.intel.classes.includes('forgery'));
    const burn = pick(effect('burn'));
    const dv1 = pick(effect('divert'));
    const dv2 = pick(effect('divert'));
    let s = start({ ruleset: 'brisk', n: 4, hands: [[burn, dv1], [], [dv2], []], areas: [[], [{ card: f }]], deckTop: [pick(), pick()] });
    s = act(s, 0, { t: 'play', card: burn, targets: [1], ref: f });
    expect(hasLegal(s, 2, { t: 'play', card: dv2 })).toBe(false);
    // 自己的牌：0 號不能挑撥自己剛打出的焚毀
    expect(hasLegal(s, 0, { t: 'play', card: dv1 })).toBe(false);
  });

  it('新目標也要通過原牌種的 canTarget（「不能指定你」不能被繞過）', () => {
    const restore = withSkillImpls({
      probeShield: {
        effect: 'probeShield',
        todo: false,
        mods: { canTarget: (m, effect, by, target) => !(effect === 'lock' && target === m.owner) },
      },
    });
    try {
      const pick = picker('brisk');
      const lock = pick(effect('lock'));
      const dv = pick(effect('divert'));
      const s = start({
        ruleset: 'brisk',
        n: 4,
        chars: [null, null, null, 'c01'],
        hands: [[lock], [], [dv], []],
        deckTop: [pick(), pick()],
      });
      const t = act(s, 0, { t: 'play', card: lock, targets: [1] });
      // c01 是固定人物，開局即翻開，它的 canTarget 對急件生效
      expect(hasLegal(t, 2, { t: 'play', card: dv, targets: [3] })).toBe(false);
      expect(hasLegal(t, 2, { t: 'play', card: dv, targets: [2] })).toBe(true);
    } finally {
      restore();
    }
  });
});
