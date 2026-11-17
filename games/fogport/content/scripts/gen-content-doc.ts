import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  ACTION_IDS,
  ACTION_TIMING,
  BRISK_POOLS,
  CHARACTERS,
  CLASSIC_TABLES,
  CONTENT_TEXT,
  DECKS,
  activeSkill,
  passiveSkill,
  type Faction,
  type RulesetKey,
  type Timing,
} from '../src';

// 由內容資料產生 docs/games/fogport/CONTENT.md：pnpm --filter @fogport/content gen-doc
const zh = CONTENT_TEXT['zh-TW'];
const en = CONTENT_TEXT.en;

const timing = (t: Timing) => (t === 'main' ? zh.timing.main : t.map((p) => zh.points[p]).join('、'));
const tally = (xs: string[]) => xs.reduce<Record<string, number>>((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {});
const factions = (xs: Faction[]) => {
  const t = tally(xs);
  return (['tide', 'amber', 'drifter'] as Faction[]).map((f) => t[f] ?? 0).join(' / ');
};

const lines: string[] = [];
const out = (s = '') => lines.push(s);

out('# 《霧港》內容（CONTENT）');
out();
out('- 狀態：v1（由 `games/fogport/content/scripts/gen-content-doc.ts` 從內容資料產生，請勿手改）');
out('- 內容邊界：ADR-0004。所有名稱、人物、技能、牌名與配比都是原創，不對應原版任何一張牌或角色');
out('- 規則系統：`RULES.md`；設計決策：`docs/DECISIONS.md` 的 D-CONT、D-RULE');
out();
out('## 1. 名詞');
out();
out('| 規則術語 | 繁中 | English |');
out('|---|---|---|');
out(`| 甲方 | ${zh.factions.tide.name} | ${en.factions.tide.name} |`);
out(`| 乙方 | ${zh.factions.amber.name} | ${en.factions.amber.name} |`);
out(`| 獨立者 | ${zh.factions.drifter.name} | ${en.factions.drifter.name} |`);
for (const k of ['tide', 'amber', 'forgery'] as const) out(`| 情報類別 | ${zh.classes[k]} | ${en.classes[k]} |`);
for (const k of ['sealed', 'open', 'courier'] as const) out(`| 傳遞方式 | ${zh.modes[k]} | ${en.modes[k]} |`);
for (const k of ['redirect', 'encrypted'] as const) out(`| 情報標記（輕快） | ${zh.markers[k]} | ${en.markers[k]} |`);
for (const k of ['card', 'xmit', 'arrive', 'recv'] as const) out(`| 回應點 | ${zh.points[k]} | ${en.points[k]} |`);
out();
out('「抵達」回應點只存在於經典規則組。');
out();
out('## 2. 規則組');
out();
for (const k of ['brisk', 'classic'] as RulesetKey[]) out(`- **${zh.rulesets[k].name}**（${en.rulesets[k].name}）：${zh.rulesets[k].blurb}`);
out();
out('## 3. 行動牌');
out();
out('| 牌名 | English | 輕快時機 | 經典時機 | 輕快張數 | 經典張數 | 效果 |');
out('|---|---|---|---|---|---|---|');
for (const a of ACTION_IDS) {
  const nb = DECKS.brisk.filter((c) => c.action === a).length;
  const nc = DECKS.classic.filter((c) => c.action === a).length;
  out(`| ${zh.actions[a].name} | ${en.actions[a].name} | ${timing(ACTION_TIMING.brisk[a])} | ${timing(ACTION_TIMING.classic[a])} | ${nb} | ${nc} | ${zh.actions[a].text} |`);
}
out();
out('### 3.1 情報面配比');
out();
for (const k of ['brisk', 'classic'] as RulesetKey[]) {
  const deck = DECKS[k];
  out(`**${zh.rulesets[k].name}**（共 ${deck.length} 張）`);
  out();
  const order = (x: string) => (x.includes('+') ? 10 : 0) + ['tide', 'amber', 'forgery'].indexOf(x.split('+')[0]!);
  const classes = [...new Set(deck.map((c) => c.intel.classes.join('+')))].sort((a, b) => order(a) - order(b) || a.localeCompare(b));
  out('| 類別 | 暗傳 | 明傳 | 專遞 | 合計 |');
  out('|---|---|---|---|---|');
  for (const cls of classes) {
    const of = deck.filter((c) => c.intel.classes.join('+') === cls);
    const m = tally(of.map((c) => c.intel.mode));
    const name = cls
      .split('+')
      .map((x) => zh.classes[x as 'tide'])
      .join('＋');
    out(`| ${name} | ${m.sealed ?? 0} | ${m.open ?? 0} | ${m.courier ?? 0} | ${of.length} |`);
  }
  out();
  if (k === 'brisk') {
    const red = deck.filter((c) => c.intel.markers.includes('redirect')).length;
    const enc = deck.filter((c) => c.intel.markers.includes('encrypted')).length;
    out(`標記：轉向 ${red} 張（只在暗傳、明傳上）、加密 ${enc} 張。`);
    out();
  }
}
out('組牌方式見 D-CONT-02：每種類別依全牌庫比例分配傳遞方式，組內方向交替，情報面以固定種子洗牌後與行動面配對。');
out();
out('## 4. 身分分配');
out();
out('格式：青潮會 / 琥珀社 / 游離者。');
out();
out('依原版人數表（D-RULE-22）：輕快對應《風聲再臨》、經典對應《風聲：黑名單》。');
out();
out('| 人數 | 輕快（池比人數多時洗勻後每人一張，剩下暗棄） | 經典：固定分配 |');
out('|---|---|---|');
for (let n = 3; n <= 9; n++) {
  const pool = BRISK_POOLS[n];
  const b = !pool ? '—' : pool.length > n ? `${factions(pool)}（池 ${pool.length} 張，暗棄 ${pool.length - n} 張）` : `${factions(pool)}（固定）`;
  const c = CLASSIC_TABLES[n] ? factions(CLASSIC_TABLES[n]!) : '—';
  out(`| ${n} | ${b} | ${c} |`);
}
out();
out('## 5. 人物');
out();
out('- 每位人物有一個主動技能和一個被動技能；被動技能只在人物翻開時生效（D-RULE-05）');
out('- 輕快：主動技能標「隱」者只能在人物蓋著時用、用後翻開；標「顯」者只能在翻開時用、用後蓋回');
out('- 經典：「開局」欄標「蓋」的人物開局蓋著，發動技能時翻開；標「限定」的主動技能整局只能用一次');
out('- 每個主動技能每回合最多用一次');
out();
out('| 人物 | English | 經典開局 | 主動技能 | 輕快 | 經典 | 時機（輕快／經典） | 被動技能 | 機密任務 |');
out('|---|---|---|---|---|---|---|---|---|');
for (const c of CHARACTERS) {
  const a = activeSkill(c)!;
  const p = passiveSkill(c)!;
  const ct = zh.characters[c.id]!;
  const et = en.characters[c.id]!;
  const at = zh.skills[a.id]!;
  const pt = zh.skills[p.id]!;
  out(
    `| ${ct.name}（${ct.title}） | ${et.name} (${et.title}) | ${c.classicHidden ? '蓋' : '開'} | **${at.name}**：${at.text} | ${a.brisk === 'covert' ? zh.skillTags.covert : zh.skillTags.overt} | ${a.classicLimited ? zh.skillTags.limited : '—'} | ${timing(a.timing.brisk)}／${timing(a.timing.classic)} | **${pt.name}**：${pt.text} | ${zh.missions[c.mission]} |`,
  );
}
out();
out('## 6. 機密任務');
out();
out('只有身分是游離者時才適用。輕快另外加上「情報區有 6 張真情報」的勝利條件（R-WIN-05）。');
out();
out('| 代號 | 條件 | 使用的人物 |');
out('|---|---|---|');
for (const [id, text] of Object.entries(zh.missions)) {
  const who = CHARACTERS.filter((c) => c.mission === id).map((c) => zh.characters[c.id]!.name);
  out(`| \`${id}\` | ${text} | ${who.join('、')} |`);
}
out();

const target = fileURLToPath(new URL('../../../../docs/games/fogport/CONTENT.md', import.meta.url));
writeFileSync(target, lines.join('\n'));
console.log(`wrote ${target}`);
