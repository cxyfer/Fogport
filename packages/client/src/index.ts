import { CONTENT_TEXT } from '@fogport/content';
import type { FCmd, FEvent, FView } from '@fogport/rules';
import type { GameClientModule } from '@platform/ui-kit';
import { AssetGallery } from './assets';
import { FOGPORT_MESSAGES } from './messages';
import { RulesHelp } from './RulesHelp';
import { FogportTable } from './table/Table';
import './table/table.css';
import './help.css';

/** 《霧港》前端模組（GAME_MODULE §6） */
export const fogportClient: GameClientModule<FView, FCmd, FEvent> = {
  id: 'fogport',
  nameKey: 'fogport.name',
  taglineKey: 'fogport.tagline',
  Table: FogportTable,
  RulesHelp,
  messages: FOGPORT_MESSAGES,
  optionFields: [{ key: 'revealToEliminated', labelKey: 'fogport.option.revealToEliminated', default: false }],
  supportsAutopass: true,
  quickPhrases: ['trust', 'suspect', 'help', 'sorry', 'thanks', 'gg', 'hurry', 'wait'] as const,
  async preload() {
    // 字型由外殼以 unicode-range 切片載入；向量資產內嵌在元件裡，不需要另外下載
    if (typeof document !== 'undefined' && 'fonts' in document) {
      await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]);
    }
  },
  formatStat(key, value, locale) {
    const c = CONTENT_TEXT[locale];
    if (key === 'faction') return c.factions[value as 'tide']?.name ?? String(value);
    if (key === 'character') {
      if (!value) return '—';
      return c.characters[value as keyof typeof c.characters]?.name ?? String(value);
    }
    return String(value);
  },
  summary(view, t) {
    return {
      title: t(`fogport.ruleset.${view.ruleset}`),
      detail: `${t('fogport.label.turn', { n: view.turn })}・${t('fogport.label.deck')} ${view.deckCount}・${t('fogport.label.discard')} ${view.discard.length}`,
    };
  },
  AssetGallery,
};

export { FOGPORT_MESSAGES } from './messages';
export { AssetGallery } from './assets';
