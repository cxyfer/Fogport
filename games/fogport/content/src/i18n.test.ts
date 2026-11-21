import { describe, expect, it } from 'vitest';
import { ACTION_IDS, CHARACTERS, CONTENT_TEXT, MISSIONS, RULESET_ACTIONS, SKILLS, actionText, type Locale, type TriggerId } from './index';

const LOCALES: Locale[] = ['zh-TW', 'en'];

const keys = (o: unknown, p = ''): string[] => (o && typeof o === 'object' ? Object.entries(o).flatMap(([k, v]) => keys(v, `${p}.${k}`)) : [p]);

describe('i18n 完整性', () => {
  it('繁中與英文的內容文字鍵完全對等', () => {
    expect(keys(CONTENT_TEXT.en).sort()).toEqual(keys(CONTENT_TEXT['zh-TW']).sort());
  });
  for (const loc of LOCALES) {
    const t = CONTENT_TEXT[loc];
    it(`${loc}：19 種功能牌都有顯示名與說明`, () => {
      expect(Object.keys(t.actions).sort()).toEqual([...ACTION_IDS].sort());
      for (const a of ACTION_IDS) {
        expect(t.actions[a].name.length, a).toBeGreaterThan(0);
        expect(t.actions[a].text.length, a).toBeGreaterThan(0);
      }
      for (const k of ['brisk', 'classic'] as const)
        for (const a of RULESET_ACTIONS[k]) expect(actionText(loc, k, a).text.length, `${k}/${a}`).toBeGreaterThan(0);
    });
    it(`${loc}：25 位人物都有顯示名與外觀提示`, () => {
      expect(Object.keys(t.characters)).toHaveLength(25);
      for (const c of CHARACTERS) {
        expect(t.characters[c.id].name.length, c.id).toBeGreaterThan(0);
        expect(t.characters[c.id].title.length, c.id).toBeGreaterThan(0);
      }
    });
    it(`${loc}：每個技能都有顯示名與說明，且沒有多餘的技能條目`, () => {
      expect(Object.keys(t.skills).sort()).toEqual(SKILLS.map((s) => s.id).sort());
      for (const s of SKILLS) {
        expect(t.skills[s.id]!.name.length, s.id).toBeGreaterThan(0);
        expect(t.skills[s.id]!.text.length, s.id).toBeGreaterThan(5);
      }
    });
    it(`${loc}：每個暗線使命都有說明文字，沒有多餘的條目`, () => {
      expect(Object.keys(t.missions).sort()).toEqual(MISSIONS.map((m) => m.id).sort());
      for (const m of MISSIONS) expect(t.missions[m.id]!.length, m.id).toBeGreaterThan(5);
    });
    it(`${loc}：每個觸發事件與使用時機標籤都有文字`, () => {
      const triggers: TriggerId[] = SKILLS.flatMap((s) => s.triggers);
      for (const tr of triggers) expect(t.triggers[tr], tr).toBeTruthy();
      for (const s of SKILLS) for (const slot of s.timing) expect(slot === 'main' || slot === 'turnStart' || slot === 'mainStart' || slot === 'turnEnd' || slot === 'anyTime' ? t.timing[slot] : t.points[slot], `${s.id}:${slot}`).toBeTruthy();
    });
    it(`${loc}：人物、技能、功能牌的顯示名彼此不重複`, () => {
      const names = [
        ...ACTION_IDS.map((a) => t.actions[a].name),
        ...CHARACTERS.map((c) => t.characters[c.id].name),
        ...SKILLS.map((s) => t.skills[s.id]!.name),
      ];
      expect(new Set(names).size).toBe(names.length);
    });
  }
  it('繁中技能顯示名為 2–4 個字，說明不使用舊的名稱或原版用語', () => {
    const zh = CONTENT_TEXT['zh-TW'];
    for (const s of SKILLS) {
      expect([...zh.skills[s.id]!.name].length, s.id).toBeGreaterThanOrEqual(2);
      expect([...zh.skills[s.id]!.name].length, s.id).toBeLessThanOrEqual(4);
    }
    // 舊版 21 位人物與 12 張行動牌的條目不再存在
    expect(Object.keys(zh.characters).some((k) => k.startsWith('h'))).toBe(false);
    for (const gone of ['dispatch', 'countersign', 'frisk', 'reroute', 'blockade', 'rush', 'return', 'periscope']) expect(Object.keys(zh.actions)).not.toContain(gone);
  });
  it('術語：暗線使命（en: Covert Mission）；換單取代舊牌名', () => {
    expect(CONTENT_TEXT['zh-TW'].terms.mission).toBe('暗線使命');
    expect(CONTENT_TEXT.en.terms.mission).toBe('Covert Mission');
    expect(CONTENT_TEXT['zh-TW'].actions.swap.name).toBe('換單');
  });
  it('兩個規則組規則不同的牌有經典版說明（窺鏡、攔截、急件、換單、焚毀）', () => {
    for (const loc of LOCALES)
      for (const a of ['peek', 'intercept', 'lock', 'swap', 'burn'] as const) {
        const brisk = actionText(loc, 'brisk', a).text;
        const classic = actionText(loc, 'classic', a).text;
        expect(classic, `${loc}/${a}`).not.toBe(brisk);
      }
  });
});
