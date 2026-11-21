import { characterDef } from '@fogport/content';
import { seatViewer } from '@platform/game-sdk';
import { describe, expect, it } from 'vitest';
import { filler, hasLegal, picker, start, and, single } from '../fixtures/kit';
import { view } from '../view';
import { aliasesFor, drawCountFor, genders, isGender, modesFor } from './modifiers';

// 原語 10：效果修飾（ModHooks 的查詢函式）。範例技能 A（抽牌張數）與 E（偽報當急件）證明掛鉤可用

describe('修飾器查詢', () => {
  it('drawCount：c25.k1 翻開時自己的抽牌階段抽 3 張；他人不受影響；人物蓋著時不生效', () => {
    const s = start({ ruleset: 'classic', n: 4, chars: ['c25', null, null, null] });
    expect(drawCountFor(s, 0, 2)).toBe(3);
    expect(drawCountFor(s, 1, 2)).toBe(2);
    const covered = structuredClone(s);
    covered.players[0]!.faceUp = false;
    expect(drawCountFor(covered, 0, 2)).toBe(2);
  });

  it('aliases：c13.k1 翻開時，偽報手牌可以當急件打出（legal 多列 as）；非偽報不行', () => {
    const pick = picker('classic');
    const f = pick((c) => c.intel.classes.length === 1 && c.intel.classes[0] === 'forgery');
    const t = pick(and(single('tide')));
    const s = start({ ruleset: 'classic', n: 4, chars: ['c13', null, null, null], hands: [[f, t]], deckTop: [pick(filler), pick(filler)] });
    expect(aliasesFor(view(s, seatViewer(0)), 0).map((a) => a.as)).toEqual(['lock']);
    expect(hasLegal(s, 0, { t: 'play', card: f, as: 'lock', targets: [1] })).toBe(true);
    expect(hasLegal(s, 0, { t: 'play', card: t, as: 'lock', targets: [1] })).toBe(false);
    expect(aliasesFor(view(s, seatViewer(1)), 1)).toEqual([]);
  });

  it('genders：玩家性別 ∪ 翻開人物的性別；蓋著的人物沒有性別；both 視為兩種', () => {
    const s = start({ ruleset: 'classic', n: 4, chars: ['c19', 'c13', null, null], genders: [null, 'female', 'male', null] });
    expect(characterDef('c19').gender).toBeDefined();
    const v = view(s, seatViewer(0));
    expect(genders(v, 2)).toEqual(['male']);
    expect(genders(v, 3)).toEqual([]);
    expect(isGender(v, 1, 'female')).toBe(true);
    const g0 = genders(v, 0).sort();
    const want = characterDef('c19').gender === 'both' ? ['female', 'male'] : [characterDef('c19').gender];
    expect(g0).toEqual(want);
    const covered = structuredClone(s);
    covered.players[0]!.faceUp = false;
    expect(genders(covered, 0)).toEqual([]);
  });

  it('modesFor：牌面決定傳遞方式；任選牌三種都可以', () => {
    const pick = picker('brisk');
    const x = pick(and(single('tide')));
    const any = pick((c) => c.intel.anyMode);
    const s = start({ ruleset: 'brisk', n: 4 });
    expect(modesFor(s, 0, x)).toHaveLength(1);
    expect(modesFor(s, 0, any)).toEqual(['sealed', 'open', 'courier']);
  });
});
