import { DECKS, type IntelClass } from '@fogport/content';
import { describe, expect, it } from 'vitest';
import { and, encrypted, picker } from '../fixtures/kit';
import { differentColor, hasColor, sameColor, traits } from './traits';

// 原語 14：牌的分類（純函式）

const pickOf = (key: 'brisk' | 'classic', classes: IntelClass[]) => picker(key)((c) => c.intel.classes.length === classes.length && classes.every((x) => c.intel.classes.includes(x)) && !c.intel.markers.length);

describe('traits', () => {
  it('每種類別與雙色的 hasColor 真值表', () => {
    const rows: Array<['brisk' | 'classic', IntelClass[], Record<IntelClass, boolean>, boolean, boolean]> = [
      ['brisk', ['tide'], { tide: true, amber: false, forgery: false }, true, false],
      ['brisk', ['amber'], { tide: false, amber: true, forgery: false }, true, false],
      ['brisk', ['forgery'], { tide: false, amber: false, forgery: true }, false, true],
      ['brisk', ['tide', 'amber'], { tide: true, amber: true, forgery: false }, true, false],
      ['classic', ['tide', 'forgery'], { tide: true, amber: false, forgery: true }, true, true],
      ['classic', ['amber', 'forgery'], { tide: false, amber: true, forgery: true }, true, true],
    ];
    for (const [key, cls, table, isTrue, isForgery] of rows) {
      const c = pickOf(key, cls);
      for (const k of ['tide', 'amber', 'forgery'] as const) expect(hasColor(c, k)).toBe(table[k]);
      expect(traits(c, key)).toMatchObject({ classes: cls, isTrue, isForgery, isDual: cls.length > 1 });
    }
  });

  it('經典的雙色（青＋偽）同時算真情報與偽報；「不同顏色」＝沒有共同類別', () => {
    const tf = pickOf('classic', ['tide', 'forgery']);
    const t = pickOf('classic', ['tide']);
    const f = pickOf('classic', ['forgery']);
    const a = pickOf('classic', ['amber']);
    expect(sameColor(tf, t)).toBe(true);
    expect(sameColor(tf, f)).toBe(true);
    expect(differentColor(tf, a)).toBe(true);
    expect(differentColor(t, a)).toBe(true);
    expect(sameColor(t, t)).toBe(true);
  });

  it('加密與轉向標記只在輕快有效；任選傳遞方式的牌（抄檢當情報）modes 為三種', () => {
    const e = DECKS.brisk.find((c) => c.intel.markers.includes('encrypted'))!.token;
    expect(traits(e, 'brisk').encrypted).toBe(true);
    expect(traits(e, 'classic').encrypted).toBe(false);
    const any = DECKS.brisk.find((c) => c.intel.anyMode)!.token;
    expect(traits(any, 'brisk').modes).toEqual(['sealed', 'open', 'courier']);
    expect(traits(picker('brisk')(and(encrypted)), 'brisk').effect).toBeDefined();
  });
});
