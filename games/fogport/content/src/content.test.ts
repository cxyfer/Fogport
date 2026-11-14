import { describe, expect, it } from 'vitest';
import { ACTION_IDS, ACTION_TIMING, BRISK_POOLS, CHARACTERS, CLASSIC_TABLES, CONTENT_TEXT, DECKS, type RulesetKey } from './index';

const tally = (xs: string[]) => xs.reduce<Record<string, number>>((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {});

describe('牌庫（CONTENT.md §3）', () => {
  for (const key of ['brisk', 'classic'] as RulesetKey[]) {
    const deck = DECKS[key];
    it(`${key}：每種類別都有三種傳遞方式，暗傳與明傳兩個方向都有`, () => {
      const classes = [...new Set(deck.map((c) => c.intel.classes.join('+')))];
      for (const cls of classes) {
        const of = deck.filter((c) => c.intel.classes.join('+') === cls);
        const modes = tally(of.map((c) => c.intel.mode));
        expect(Object.keys(modes).sort(), cls).toEqual(['courier', 'open', 'sealed']);
        for (const mode of ['sealed', 'open']) {
          const dirs = tally(of.filter((c) => c.intel.mode === mode).map((c) => c.intel.dir));
          expect(dirs.cw, `${cls}/${mode}`).toBeGreaterThan(0);
          expect(dirs.ccw, `${cls}/${mode}`).toBeGreaterThan(0);
        }
      }
    });
    it(`${key}：token 唯一、標記只出現在輕快、專遞沒有轉向`, () => {
      expect(new Set(deck.map((c) => c.token)).size).toBe(deck.length);
      for (const c of deck) {
        if (key === 'classic') expect(c.intel.markers).toEqual([]);
        if (c.intel.mode === 'courier') expect(c.intel.markers).not.toContain('redirect');
      }
    });
    it(`${key}：每種行動都散在多種類別與傳遞方式上（行動與情報不相關，D-CONT-02）`, () => {
      for (const a of ACTION_IDS) {
        const of = deck.filter((c) => c.action === a);
        expect(new Set(of.map((c) => c.intel.classes.join('+'))).size, a).toBeGreaterThanOrEqual(Math.min(3, of.length));
        expect(new Set(of.map((c) => c.intel.mode)).size, a).toBeGreaterThanOrEqual(Math.min(3, of.length - 1));
        expect(of.filter((c) => c.intel.classes.includes('forgery')).length * 2, a).toBeLessThanOrEqual(of.length + 1);
      }
    });
  }
  it('兩套牌庫的 token 不重疊；行動時機都有定義', () => {
    const b = new Set(DECKS.brisk.map((c) => c.token));
    expect(DECKS.classic.some((c) => b.has(c.token))).toBe(false);
    for (const key of ['brisk', 'classic'] as RulesetKey[]) for (const a of ACTION_IDS) expect(ACTION_TIMING[key][a]).toBeDefined();
  });
});

describe('身分分配（CONTENT.md §4）', () => {
  it('輕快的身分池不少於人數；經典的分配表剛好等於人數，且兩大組織人數相同', () => {
    for (let n = 3; n <= 7; n++) expect(BRISK_POOLS[n]!.length).toBeGreaterThanOrEqual(n);
    for (let n = 4; n <= 9; n++) {
      const t = tally(CLASSIC_TABLES[n]!);
      expect(CLASSIC_TABLES[n]!.length).toBe(n);
      expect(t.tide).toBe(t.amber);
    }
  });
});

describe('人物與文字（CONTENT.md §5、PRD G8）', () => {
  it('21 位人物，各有一個主動與一個被動技能；人數上限 × 抽選張數不超過人物數', () => {
    expect(CHARACTERS).toHaveLength(21);
    for (const c of CHARACTERS) expect(c.skills.map((s) => s.kind).sort()).toEqual(['active', 'passive']);
    expect(7 * 3).toBeLessThanOrEqual(CHARACTERS.length);
    expect(9 * 2).toBeLessThanOrEqual(CHARACTERS.length);
  });
  it('繁中與英文的內容文字鍵完全對等', () => {
    const keys = (o: unknown, p = ''): string[] =>
      o && typeof o === 'object' ? Object.entries(o).flatMap(([k, v]) => keys(v, `${p}.${k}`)) : [p];
    expect(keys(CONTENT_TEXT.en).sort()).toEqual(keys(CONTENT_TEXT['zh-TW']).sort());
    for (const c of CHARACTERS) {
      expect(CONTENT_TEXT.en.characters[c.id]).toBeDefined();
      for (const s of c.skills) expect(CONTENT_TEXT['zh-TW'].skills[s.id], s.id).toBeDefined();
    }
  });
});
