import { CONTENT_TEXT } from '@fogport/content';
import { describe, expect, it } from 'vitest';
import { fogportClient } from './index';

describe('fogportClient 契約與統計翻譯', () => {
  it('宣告 supportsAutopass 與 quickPhrases', () => {
    expect(fogportClient.id).toBe('fogport');
    expect(fogportClient.supportsAutopass).toBe(true);
    expect(fogportClient.quickPhrases).toEqual(['trust', 'suspect', 'help', 'sorry', 'thanks', 'gg', 'hurry', 'wait']);
  });

  it('formatStat 翻譯 faction 與 character，空 character 回傳破折號', () => {
    expect(fogportClient.formatStat?.('faction', 'tide', 'zh-TW')).toBe(CONTENT_TEXT['zh-TW'].factions.tide.name);
    expect(fogportClient.formatStat?.('faction', 'drifter', 'en')).toBe(CONTENT_TEXT.en.factions.drifter.name);
    expect(fogportClient.formatStat?.('character', 'c01', 'zh-TW')).toBe(CONTENT_TEXT['zh-TW'].characters.c01.name);
    expect(fogportClient.formatStat?.('character', 'c01', 'en')).toBe(CONTENT_TEXT.en.characters.c01.name);
    expect(fogportClient.formatStat?.('character', '', 'zh-TW')).toBe('—');
    expect(fogportClient.formatStat?.('character', '', 'en')).toBe('—');
    expect(fogportClient.formatStat?.('character', 'nonexistent', 'en')).toBe('nonexistent');
  });
});
