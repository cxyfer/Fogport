import { characterDef, missionOf, type MissionSpec } from '@fogport/content';
import { seatViewer } from '@platform/game-sdk';
import { describe, expect, it } from 'vitest';
import { forceEliminate } from '../check';
import { exec, picker, single } from '../fixtures/kit';
import type { FState } from '../types';
import { push } from '../util';
import { view } from '../view';
import { EXTRA_MISSION_EXCLUDE, MISSION_IMPLS, evalSpec, missionClaimReason, progress } from './index';
import { addArea, addHand, base, factionClaimer, recordElim } from './testkit';

// 每個 MissionSpec 種類的成立／不成立，以及 hook（共同獲勝、搶勝）、aloneIfNone、rescueInvalidates、
// 額外任務排除名單與 progress()。

const check = (s: FState): FState => exec(s, (t) => push(t, { s: 'check', by: null, cause: null })).state;

describe('intelCount', () => {
  it('成立：情報區 3 張琥報', () => {
    const s = base('brisk');
    const pick = picker('brisk');
    for (let i = 0; i < 3; i++) addArea(s, 0, pick(single('amber')));
    expect(evalSpec(s, 0, { type: 'intelCount', filter: 'amber', min: 3 })).toBe(true);
  });

  it('不成立：只有 2 張；超過 max 也不成立', () => {
    const s = base('brisk');
    const pick = picker('brisk');
    for (let i = 0; i < 2; i++) addArea(s, 0, pick(single('amber')));
    expect(evalSpec(s, 0, { type: 'intelCount', filter: 'amber', min: 3 })).toBe(false);
    for (let i = 0; i < 2; i++) addArea(s, 0, pick(single('amber')));
    expect(evalSpec(s, 0, { type: 'intelCount', filter: 'amber', min: 0, max: 2 })).toBe(false);
  });
});

describe('handCount', () => {
  it('成立：手牌 4 張作廢', () => {
    const s = base('classic');
    const pick = picker('classic');
    addHand(s, 0, Array.from({ length: 4 }, () => pick((c) => c.action === 'void')));
    expect(evalSpec(s, 0, { type: 'handCount', filter: { action: 'void' }, min: 4 })).toBe(true);
  });

  it('不成立：只有 3 張', () => {
    const s = base('classic');
    const pick = picker('classic');
    addHand(s, 0, Array.from({ length: 3 }, () => pick((c) => c.action === 'void')));
    expect(evalSpec(s, 0, { type: 'handCount', filter: { action: 'void' }, min: 4 })).toBe(false);
  });
});

describe('handSet', () => {
  it('成立：青、琥各 3 張', () => {
    const s = base('brisk');
    const pick = picker('brisk');
    addHand(s, 0, Array.from({ length: 3 }, () => pick(single('tide'))));
    addHand(s, 0, Array.from({ length: 3 }, () => pick(single('amber'))));
    expect(evalSpec(s, 0, { type: 'handSet', tide: 3, amber: 3 })).toBe(true);
  });

  it('不成立：琥色只有 2 張', () => {
    const s = base('brisk');
    const pick = picker('brisk');
    addHand(s, 0, Array.from({ length: 3 }, () => pick(single('tide'))));
    addHand(s, 0, Array.from({ length: 2 }, () => pick(single('amber'))));
    expect(evalSpec(s, 0, { type: 'handSet', tide: 3, amber: 3 })).toBe(false);
  });
});

describe('handCountOnOut', () => {
  it('成立：出局當下手牌 5 張（輕快 c01）', () => {
    const pick = picker('brisk');
    const hand = Array.from({ length: 5 }, () => pick());
    const s = exec(base('brisk', ['c01', null, null, null], { hands: [hand, [], [], []] }), (t) => forceEliminate(t, [0])).state;
    expect(s.elims).toMatchObject([{ seat: 0, hand: 5 }]);
    expect(missionClaimReason(s, 0)).toBe('drifter');
  });

  it('不成立：出局當下手牌只有 4 張', () => {
    const pick = picker('brisk');
    const hand = Array.from({ length: 4 }, () => pick());
    const s = exec(base('brisk', ['c01', null, null, null], { hands: [hand, [], [], []] }), (t) => forceEliminate(t, [0])).state;
    expect(missionClaimReason(s, 0)).toBeNull();
  });
});

describe('campsEliminated', () => {
  it('成立：青潮會與琥珀社都有人出局', () => {
    const s = base('brisk');
    recordElim(s, 1, { faction: 'tide' });
    recordElim(s, 2, { faction: 'amber' });
    expect(evalSpec(s, 0, { type: 'campsEliminated', factions: ['tide', 'amber'] })).toBe(true);
  });

  it('不成立：只有青潮會有人出局', () => {
    const s = base('brisk');
    recordElim(s, 1, { faction: 'tide' });
    expect(evalSpec(s, 0, { type: 'campsEliminated', factions: ['tide', 'amber'] })).toBe(false);
  });
});

describe('campWiped', () => {
  it('成立：琥珀社全員出局', () => {
    const s = base('brisk');
    for (const x of s.players.filter((p) => p.identity.faction === 'amber')) {
      x.alive = false;
      x.out = 'eliminated';
    }
    expect(evalSpec(s, 0, { type: 'campWiped' })).toBe(true);
  });

  it('不成立：兩社都還有人存活', () => {
    expect(evalSpec(base('brisk'), 0, { type: 'campWiped' })).toBe(false);
  });
});

describe('eliminations', () => {
  it('成立：親手讓沒有真情報的人出局（輕快 c03）', () => {
    const s = base('brisk');
    recordElim(s, 1, { by: 0, hadTrue: 0 });
    expect(evalSpec(s, 0, { type: 'eliminations', victim: 'withoutRealIntel', min: 1, byYou: true })).toBe(true);
  });

  it('不成立：不是親手', () => {
    const s = base('brisk');
    recordElim(s, 1, { by: 2, hadTrue: 0 });
    expect(evalSpec(s, 0, { type: 'eliminations', victim: 'withoutRealIntel', min: 1, byYou: true })).toBe(false);
  });

  it('成立：親手讓有 3 張真情報的人出局（經典 c09）', () => {
    const s = base('classic');
    recordElim(s, 1, { by: 0, hadTrue: 3 });
    expect(evalSpec(s, 0, { type: 'eliminations', victim: 'withRealIntel3', min: 1, byYou: true })).toBe(true);
  });

  it('不成立：真情報只有 2 張', () => {
    const s = base('classic');
    recordElim(s, 1, { by: 0, hadTrue: 2 });
    expect(evalSpec(s, 0, { type: 'eliminations', victim: 'withRealIntel3', min: 1, byYou: true })).toBe(false);
  });

  it('成立／不成立：限定由某技能造成（輕快 c06）', () => {
    const s = base('brisk');
    recordElim(s, 1, { by: 0, cause: { kind: 'skill', seat: 0, id: 'c06.b2' } });
    expect(evalSpec(s, 0, { type: 'eliminations', victim: 'any', min: 1, byYou: true, viaSkill: 'c06.b2' })).toBe(true);
    expect(evalSpec(s, 0, { type: 'eliminations', victim: 'any', min: 1, byYou: true, viaSkill: 'c12.b1' })).toBe(false);
  });

  it('成立／不成立：第二位或之後出局（c20）', () => {
    const s = base('brisk');
    recordElim(s, 1, { by: 0, order: 2 });
    expect(evalSpec(s, 0, { type: 'eliminations', victim: 'any', min: 1, byYou: true, rank: 'secondOrLater' })).toBe(true);
    const first = base('brisk');
    recordElim(first, 1, { by: 0, order: 1 });
    expect(evalSpec(first, 0, { type: 'eliminations', victim: 'any', min: 1, byYou: true, rank: 'secondOrLater' })).toBe(false);
  });
});

describe('selfOutOrder', () => {
  it('成立：自己最先出局', () => {
    const s = base('brisk');
    recordElim(s, 0, { order: 1 });
    expect(evalSpec(s, 0, { type: 'selfOutOrder', rank: 'first' })).toBe(true);
  });

  it('不成立：自己是第二位出局；secondOrLater 則成立', () => {
    const s = base('brisk');
    recordElim(s, 0, { order: 2 });
    expect(evalSpec(s, 0, { type: 'selfOutOrder', rank: 'first' })).toBe(false);
    expect(evalSpec(s, 0, { type: 'selfOutOrder', rank: 'secondOrLater' })).toBe(true);
  });
});

describe('noEliminations', () => {
  it('成立：無人出局', () => {
    expect(evalSpec(base('brisk'), 0, { type: 'noEliminations' })).toBe(true);
  });

  it('不成立：有人出局', () => {
    const s = base('brisk');
    recordElim(s, 1);
    expect(evalSpec(s, 0, { type: 'noEliminations' })).toBe(false);
  });
});

describe('genderWins（c14／c25）', () => {
  it('共同獲勝：女性宣告組織勝利時，游離者一起勝利（c14）', () => {
    const { s } = factionClaimer('brisk', ['c14', null, null, null], 1);
    const state = check(s);
    expect(state.end).toMatchObject({ reason: 'drifter' });
    expect(state.end!.winners).toContain(0);
    expect(state.end!.winners).toContain(1);
  });

  it('共同獲勝：男性宣告勝利且自己偽報 ≤1（c25）', () => {
    const { s } = factionClaimer('brisk', ['c25', null, null, null], 3);
    const state = check(s);
    expect(state.end!.winners).toContain(0);
  });

  it('不成立：自己偽報 2 張（c25 上限 1）', () => {
    const { s } = factionClaimer('brisk', ['c25', null, null, null], 3);
    const pick = picker('brisk');
    addArea(s, 0, pick(single('forgery')));
    addArea(s, 0, pick(single('forgery')));
    const state = check(s);
    expect(state.end!.winners).not.toContain(0);
  });

  it('不成立：宣告者性別不符（c14 需要女性，只有男性宣告）', () => {
    const { s } = factionClaimer('brisk', ['c14', null, null, null], 3, { genders: [null, null, null, 'male'] });
    const state = check(s);
    expect(state.end!.winners).not.toContain(0);
  });

  it('aloneIfNone：沒有該性別的人時，只剩自己存活才成立（c14）', () => {
    const alone = base('brisk', ['c14', null, null, null], { genders: [null, null, null, null] });
    for (const x of alone.players.slice(1)) x.alive = false;
    expect(missionClaimReason(alone, 0)).toBe('drifter');
    expect(missionClaimReason(base('brisk', ['c14', null, null, null], { genders: [null, null, null, null] }), 0)).toBeNull();
  });

  it('aloneIfNone：c25 沒有男性時只看獨活，不看偽報張數', () => {
    const s = base('brisk', ['c25', null, null, null], { genders: [null, null, null, null] });
    const pick = picker('brisk');
    addArea(s, 0, pick(single('forgery')));
    addArea(s, 0, pick(single('forgery')));
    for (const x of s.players.slice(1)) x.alive = false;
    expect(missionClaimReason(s, 0)).toBe('drifter');
  });

  it('性別判定（§6.3）：蓋著的人物沒有人物性別，玩家性別仍算；c19 男女皆是', () => {
    // 經典 c06（女性）蓋著：不算女性，c14 不共同獲勝
    const covered = factionClaimer('classic', ['c14', 'c06', null, null], 1, { genders: [null, null, null, null] });
    expect(check(covered.s).end!.winners).not.toContain(0);
    // 同一位玩家填入玩家性別 female：算女性
    const gendered = factionClaimer('classic', ['c14', 'c06', null, null], 1, { genders: [null, 'female', null, null] });
    expect(check(gendered.s).end!.winners).toContain(0);
    // c19 視為男女皆是
    const both = factionClaimer('classic', ['c14', null, 'c19', null], 2, { genders: [null, null, null, null] });
    expect(check(both.s).end!.winners).toContain(0);
  });
});

describe('winDenied（c24）', () => {
  it('成立：有人宣告勝利且無人出局 → 只剩自己勝利，其他宣告被否決', () => {
    const { s } = factionClaimer('brisk', ['c24', null, null, null], 1);
    const state = check(s);
    expect(state.end).toMatchObject({ reason: 'drifter', winners: [0] });
    expect(state.claims).toContainEqual({ seat: 1, reason: 'faction', voidedBy: 0 });
  });

  it('不成立：已有人出局', () => {
    const { s } = factionClaimer('brisk', ['c24', null, null, null], 1);
    recordElim(s, 2);
    const state = check(s);
    expect(state.end!.winners).not.toContain(0);
  });
});

describe('borrowed（c21.b2 額外任務）', () => {
  it('游離者以自己的額外任務宣告（c21 的任務就是額外任務）', () => {
    const s = base('brisk', ['c21', null, null, null]);
    const pick = picker('brisk');
    s.players[0]!.extraMission = 'c04';
    for (let i = 0; i < 3; i++) addArea(s, 0, pick(single('tide')));
    expect(missionClaimReason(s, 0)).toBe('extra');
  });

  it('額外任務不分身分：非游離者也能宣告', () => {
    const s = base('brisk');
    const pick = picker('brisk');
    s.players[1]!.extraMission = 'c04';
    for (let i = 0; i < 3; i++) addArea(s, 1, pick(single('tide')));
    expect(missionClaimReason(s, 1)).toBe('extra');
  });

  it('排除名單內的人物不能當額外任務', () => {
    const s = base('brisk', ['c21', null, null, null], { genders: [null, null, null, null] });
    s.players[0]!.extraMission = 'c14';
    expect(evalSpec(s, 0, { type: 'borrowed', excludes: ['c20', 'c14', 'c06'] })).toBe(false);
    expect(missionClaimReason(s, 0)).toBeNull();
  });

  it('EXTRA_MISSION_EXCLUDE 與內容層 c21.b2 的排除名單一致', () => {
    const spec = missionOf(characterDef('c21'), 'brisk')!.spec;
    expect(spec).toMatchObject({ type: 'borrowed', excludes: [...EXTRA_MISSION_EXCLUDE] });
  });
});

describe('all／any', () => {
  const intel3: MissionSpec = { type: 'intelCount', filter: 'real', min: 3 };
  const noElim: MissionSpec = { type: 'noEliminations' };
  const threeReal = (s: FState): void => {
    const pick = picker('brisk');
    for (let i = 0; i < 3; i++) addArea(s, 0, pick((c) => c.intel.classes.includes('tide') || c.intel.classes.includes('amber')));
  };

  it('all：兩個子任務都成立才成立', () => {
    const s = base('brisk');
    threeReal(s);
    expect(evalSpec(s, 0, { type: 'all', of: [intel3, noElim] })).toBe(true);
  });

  it('all：其中一個子任務不成立就不成立', () => {
    const s = base('brisk');
    threeReal(s);
    recordElim(s, 1);
    expect(evalSpec(s, 0, { type: 'all', of: [intel3, noElim] })).toBe(false);
  });

  it('any：任一子任務成立就成立', () => {
    expect(evalSpec(base('brisk'), 0, { type: 'any', of: [intel3, noElim] })).toBe(true);
  });

  it('any：所有子任務都不成立才不成立', () => {
    const s = base('brisk');
    recordElim(s, 1);
    expect(evalSpec(s, 0, { type: 'any', of: [intel3, noElim] })).toBe(false);
  });
});

describe('rescueInvalidates', () => {
  it('被救援過：經典 c19 的任務不成立', () => {
    const s = base('classic', ['c19', null, null, null]);
    recordElim(s, 0, { order: 1 });
    s.players[0]!.alive = false;
    s.players[0]!.out = 'eliminated';
    expect(missionClaimReason(s, 0)).toBe('drifter');
    s.rescues.push({ seat: 0, by: 2, turn: 1 });
    expect(missionClaimReason(s, 0)).toBeNull();
    expect(progress(s, 0)).toBe(0);
  });
});

describe('progress', () => {
  it('intelCount：2/3 回傳 2/3', () => {
    const s = base('brisk', ['c02', null, null, null]);
    const pick = picker('brisk');
    addArea(s, 0, pick(single('amber')));
    addArea(s, 0, pick(single('amber')));
    expect(progress(s, 0)).toBeCloseTo(2 / 3);
  });

  it('handSet：3 青 1 琥回傳 (1 + 1/3) / 2', () => {
    const s = base('brisk', ['c05', null, null, null]);
    const pick = picker('brisk');
    addHand(s, 0, Array.from({ length: 3 }, () => pick(single('tide'))));
    addHand(s, 0, [pick(single('amber'))]);
    expect(progress(s, 0)).toBeCloseTo((1 + 1 / 3) / 2);
  });

  it('非游離者：自己的任務不算進度', () => {
    const s = base('brisk', ['c02', null, null, null], { factions: ['tide', 'amber', 'tide', 'amber'] });
    const pick = picker('brisk');
    addArea(s, 0, pick(single('amber')));
    addArea(s, 0, pick(single('amber')));
    expect(progress(s, 0)).toBe(0);
  });

  it('額外任務：不分身分都算', () => {
    const s = base('brisk', [null, null, null, null], { factions: ['tide', 'amber', 'tide', 'amber'] });
    const pick = picker('brisk');
    s.players[0]!.extraMission = 'c04';
    for (let i = 0; i < 3; i++) addArea(s, 0, pick(single('tide')));
    expect(progress(s, 0)).toBe(1);
  });

  it('c24：無人出局時條件仍可能成立（0.5），有人出局後為 0', () => {
    const s = base('brisk', ['c24', null, null, null]);
    expect(progress(s, 0)).toBe(0.5);
    recordElim(s, 1);
    expect(progress(s, 0)).toBe(0);
  });

  it('view 版本：只吃公開資訊也能算（FView 符合 ProgressView）', () => {
    const s = base('brisk', ['c02', null, null, null]);
    const pick = picker('brisk');
    addArea(s, 0, pick(single('amber')));
    addArea(s, 0, pick(single('amber')));
    expect(progress(view(s, seatViewer(0)), 0)).toBeCloseTo(2 / 3);
  });
});

describe('實作表', () => {
  it('所有 MissionSpec 種類都有實作，沒有 todo 存根', () => {
    expect(Object.values(MISSION_IMPLS).every((i) => !i.todo)).toBe(true);
  });
});
