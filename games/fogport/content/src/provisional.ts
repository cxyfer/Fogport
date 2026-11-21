import { ACTION_SPECS, DECKS, DECK_RECIPE_INFO } from './cards';
import { CHARACTERS, MISSIONS } from './characters';
import type { ProvisionalItem, RulesetKey } from './types';

/** 個別任務的補充說明（預設說明是「任務內容為暫代值」） */
const MISSION_NOTES: Record<string, string> = {
  'c14.brisk': '「沒有女性玩家時自己獨活」的變體為暫代值',
  'c19.brisk': '情報區張數上限的數字無法辨識，暫定為少於 2 張',
  'c06.brisk': '條件文字有部分無法辨識，依字句推測為「以該人物的技能造成出局」',
  'c03.classic': '條件文字有誤字，依另一版本校正',
  'c25.brisk': '「沒有男性玩家時自己獨活」的變體為暫代值',
};

/**
 * 列舉所有待核對的暫代值。清單只含我方 id 與白話說明，不含任何原版名稱。
 * 取得實體牌或規則書後逐項校正，並遞增 rulesVersion。
 */
export function listProvisional(): ProvisionalItem[] {
  const items: ProvisionalItem[] = [];
  for (const ruleset of ['brisk', 'classic'] as RulesetKey[]) {
    for (const s of ACTION_SPECS[ruleset]) {
      if (s.provisional.count) items.push({ area: 'actionCount', ruleset, id: s.action, note: `張數 ${s.count} 為暫代值` });
      if (s.provisional.timing) items.push({ area: 'actionTiming', ruleset, id: s.action, note: '使用時機為暫代值' });
    }
    items.push({
      area: 'deck',
      ruleset,
      id: `deck.${ruleset}`,
      note:
        ruleset === 'brisk'
          ? '總量、傳遞方式與類別的張數已核對；各功能牌與情報面的配對、功能牌的顏色與傳遞方式分布為暫代值'
          : '總張數與各功能牌張數、情報類別與傳遞方式的分布皆為暫代值（參考較舊基本版的比例）',
    });
    const cards = DECKS[ruleset];
    for (const action of ['probe', 'notice'] as const) {
      const n = cards.filter((c) => c.action === action && c.identityTable?.provisional).length;
      if (n > 0) items.push({ area: 'identityTable', ruleset, id: action, note: `${n} 張牌的身分動作表為暫代配置（只用抽 2 張與棄 1 張）` });
    }
  }
  items.push({ area: 'marker', ruleset: 'brisk', id: 'redirect', note: `轉向標記張數 ${DECK_RECIPE_INFO.brisk.redirect} 張為暫代值（加密標記 ${DECK_RECIPE_INFO.brisk.encrypted} 張已核對）` });
  for (const c of CHARACTERS)
    if (c.briskFormProvisional) items.push({ area: 'character', ruleset: 'brisk', id: c.id, note: '輕快的狀態形式（只有翻開時的技能）為暫代判斷' });
  for (const m of MISSIONS)
    if (m.provisional) items.push({ area: 'mission', ruleset: m.id.endsWith('.brisk') ? 'brisk' : 'classic', id: m.id, note: MISSION_NOTES[m.id] ?? '任務內容為暫代值' });
  return items;
}
