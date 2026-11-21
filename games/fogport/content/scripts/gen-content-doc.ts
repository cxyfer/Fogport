import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  ACTION_SPECS,
  BRISK_POOLS,
  CHARACTERS,
  CLASSIC_TABLES,
  CONTENT_TEXT,
  DECKS,
  actionText,
  listProvisional,
  type ActionId,
  type CardDef,
  type Faction,
  type RulesetKey,
  type SkillDef,
  type Timing,
} from '../src';

// 由內容資料產生 docs/games/fogport/CONTENT.md：pnpm --filter @fogport/content gen-doc
// 產生的文件只含我方的顯示名稱與 id，不得出現原版名稱（ADR-0006）。
const zh = CONTENT_TEXT['zh-TW'];
const en = CONTENT_TEXT.en;
const RULESETS: RulesetKey[] = ['brisk', 'classic'];

const timingText = (t: Timing) => t.map((slot) => (slot === 'main' ? zh.timing.main : zh.points[slot])).join('、');
const tally = (xs: string[]) => xs.reduce<Record<string, number>>((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {});
const factions = (xs: Faction[]) => {
  const t = tally(xs);
  return (['tide', 'amber', 'drifter'] as Faction[]).map((f) => t[f] ?? 0).join(' / ');
};
const className = (cls: string) =>
  cls
    .split('+')
    .map((x) => zh.classes[x as 'tide'])
    .join('＋');
const comboKey = (c: CardDef) => c.intel.classes.join('+');
const actionName = (a: ActionId) => zh.actions[a].name;
const cell = (s: string) => s.replace(/\|/g, '／');

const lines: string[] = [];
const out = (s = '') => lines.push(s);

out('# 《霧港》內容（CONTENT）');
out();
out('- 狀態：v2（由 `games/fogport/content/scripts/gen-content-doc.ts` 從內容資料產生，請勿手改）');
out('- 內容邊界：ADR-0006。功能牌、人物技能與暗線使命的機制內容與兩套原作一一對應；名稱、說明文字、美術全部原創。對照表只在開發文件 `ORIGINAL_MAP.md`，不隨遊戲發佈，本檔也不含原作名稱');
out('- 規則系統：`RULES.md`；設計決策：`docs/DECISIONS.md` 的 D-CONT、D-RULE');
out(`- 標「暫代」的項目是待核對的暫代值，完整清單見 §9`);
out();

// ───────────── 1. 名詞 ─────────────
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
for (const k of ['card', 'xmit', 'arrive', 'recv', 'back'] as const) out(`| 回應點 | ${zh.points[k]} | ${en.points[k]} |`);
out(`| 游離者的任務 | ${zh.terms.mission} | ${en.terms.mission} |`);
out();
out('「傳回傳出者」回應點只存在於輕快規則組；「情報抵達」兩個規則組都有。');
out();

// ───────────── 2. 規則組 ─────────────
out('## 2. 規則組');
out();
for (const k of RULESETS) out(`- **${zh.rulesets[k].name}**（${en.rulesets[k].name}）：${zh.rulesets[k].blurb}`);
out();

// ───────────── 3. 功能牌 ─────────────
out('## 3. 功能牌');
out();
for (const k of RULESETS) {
  const specs = ACTION_SPECS[k];
  const total = specs.reduce((s, x) => s + x.count, 0);
  out(`### 3.${k === 'brisk' ? 1 : 2} ${zh.rulesets[k].name}（${specs.length} 種，共 ${total} 張）`);
  out();
  out('| id | 牌名 | English | 使用時機 | 回合 | 張數 | 效果 |');
  out('|---|---|---|---|---|---|---|');
  for (const s of specs) {
    const t = actionText('zh-TW', k, s.action);
    const extra = [s.othersOnly ? '只能回應他人' : '', s.respondsTo ? `只能回應：${s.respondsTo.map(actionName).join('、')}` : ''].filter(Boolean).join('；');
    const flags = [s.provisional.count ? '張數暫代' : '', s.provisional.timing ? '時機暫代' : ''].filter(Boolean).join('、');
    out(
      `| \`${s.action}\` | ${t.name} | ${en.actions[s.action].name} | ${timingText(s.timing)}${extra ? `（${extra}）` : ''} | ${zh.turn[s.turn]} | ${s.count}${flags ? `（${flags}）` : ''} | ${cell(t.text)} |`,
    );
  }
  out();
}

// ───────────── 4. 牌庫與情報面 ─────────────
out('## 4. 牌庫與情報面');
out();
out('每張牌同時有行動面與情報面。情報面的類別、傳遞方式與標記如下。');
out();
for (const k of RULESETS) {
  const deck = DECKS[k];
  out(`### 4.${k === 'brisk' ? 1 : 2} ${zh.rulesets[k].name}情報面配比（共 ${deck.length} 張）`);
  out();
  const order = (x: string) => (x.includes('+') ? 10 : 0) + ['tide', 'amber', 'forgery'].indexOf(x.split('+')[0]!);
  const combos = [...new Set(deck.map(comboKey))].sort((a, b) => order(a) - order(b) || a.localeCompare(b));
  const anyCol = deck.some((c) => c.intel.anyMode);
  out(`| 類別 | 暗傳 | 明傳 | 專遞 | ${anyCol ? '任選 | ' : ''}合計 |`);
  out(`|---|---|---|---|${anyCol ? '---|' : ''}---|`);
  for (const cls of combos) {
    const of = deck.filter((c) => comboKey(c) === cls);
    const m = tally(of.filter((c) => !c.intel.anyMode).map((c) => c.intel.mode));
    const any = of.filter((c) => c.intel.anyMode).length;
    out(`| ${className(cls)} | ${m.sealed ?? 0} | ${m.open ?? 0} | ${m.courier ?? 0} | ${anyCol ? `${any} | ` : ''}${of.length} |`);
  }
  out();
  if (k === 'brisk') {
    const red = deck.filter((c) => c.intel.markers.includes('redirect')).length;
    const enc = deck.filter((c) => c.intel.markers.includes('encrypted')).length;
    out(`標記：轉向 ${red} 張（只在暗傳、明傳上，暫代）、加密 ${enc} 張。「任選」是傳出者可自選傳遞方式的牌（抄檢當情報時）。`);
    out();
    out('青報與琥報各 21 張（不含密卷）；偽報 42 張（含抄檢 5 張）；青＋琥複合 3 張（密卷）。');
    out();
  } else {
    out('經典的複合情報是「青＋偽」與「琥＋偽」，視為同時屬於兩個類別；沒有標記。分布為暫代值。');
    out();
  }
  out(`**各功能牌的情報面分布（${zh.rulesets[k].name}）**`);
  out();
  out('| 牌名 | 張數 | 青 | 琥 | 偽 | 複合 | 暗傳 | 明傳 | 專遞 | 任選 |');
  out('|---|---|---|---|---|---|---|---|---|---|');
  for (const s of ACTION_SPECS[k]) {
    const of = deck.filter((c) => c.action === s.action);
    const cls = tally(of.map(comboKey));
    const compound = of.filter((c) => c.intel.classes.length > 1).length;
    const m = tally(of.filter((c) => !c.intel.anyMode).map((c) => c.intel.mode));
    out(
      `| ${actionName(s.action)} | ${of.length} | ${cls.tide ?? 0} | ${cls.amber ?? 0} | ${cls.forgery ?? 0} | ${compound} | ${m.sealed ?? 0} | ${m.open ?? 0} | ${m.courier ?? 0} | ${of.filter((c) => c.intel.anyMode).length} |`,
    );
  }
  out();
}
out('組牌方式見 D-CONT-02：一般牌依「類別 × 傳遞方式」配方產生，組內方向交替，標記等距分布，情報面以固定種子洗牌後與行動面配對；密卷與抄檢的情報面固定。');
out();

out('### 4.3 探口風與布告的身分動作表（暫代）');
out();
out('探口風與布告各張牌，對三種身分各印有一個動作（暫代配置只用「抽 2 張牌」與「棄 1 張牌」，六種混合排列輪流使用）。');
out();
out(`| 規則組 | 牌 | 張數 | 青潮會抽 2 | 琥珀社抽 2 | 游離者抽 2 |`);
out('|---|---|---|---|---|---|');
for (const k of RULESETS)
  for (const a of ['probe', 'notice'] as const) {
    const cards = DECKS[k].filter((c) => c.action === a);
    if (cards.length === 0) continue;
    const n = (f: Faction) => cards.filter((c) => c.identityTable?.byFaction[f] === 'draw2').length;
    out(`| ${zh.rulesets[k].name} | ${actionName(a)} | ${cards.length} | ${n('tide')} | ${n('amber')} | ${n('drifter')} |`);
  }
out();

// ───────────── 5. 身分分配 ─────────────
out('## 5. 身分分配');
out();
out('格式：青潮會 / 琥珀社 / 游離者。');
out();
out('依 D-RULE-22 的人數表。');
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

// ───────────── 6. 人物 ─────────────
out('## 6. 人物');
out();
out('25 位人物由兩個規則組共用（名稱與肖像相同），技能與暗線使命各有一組。');
out();
out('- 經典：「開局」欄標「蓋」的人物開局蓋著，發動技能時翻開');
out('- 輕快：「狀態」＝有隱／顯兩個技能，開局選蓋或開；「固定」＝兩個技能都在翻開時生效');
out('- 性別只用於經典的技能與任務條件；「男且女」視為同時是兩種性別');
out();
out('| id | 人物 | English | 性別 | 經典開局 | 輕快形式 | 特殊規則 |');
out('|---|---|---|---|---|---|---|');
for (const c of CHARACTERS) {
  const t = zh.characters[c.id];
  const e = en.characters[c.id];
  const form = c.briskForm === 'state' ? '狀態' : '固定';
  out(
    `| \`${c.id}\` | ${t.name}（${t.title}） | ${e.name} (${e.title}) | ${zh.genders[c.gender]} | ${c.classicHidden ? '蓋' : '開'} | ${form}${c.briskFormProvisional ? '（暫代）' : ''} | ${c.loseAtIntel ? `經典：情報區達 ${c.loseAtIntel} 張時輸掉遊戲（不算出局，不觸發出局技能）` : '—'} |`,
  );
}
out();

// ───────────── 7. 技能 ─────────────
const when = (s: SkillDef): string => {
  const detail = [
    s.turn === 'any' ? '' : zh.turn[s.turn],
    s.actor === 'self' ? '' : s.actor === 'other' ? '對象是他人' : '任何人',
    s.sentBySelf ? '你傳出的情報' : '',
    s.intel ? (s.intel === 'real' ? '真情報' : '偽報') : '',
    s.cards ? `牌：${s.cards.map(actionName).join('、')}` : '',
  ].filter(Boolean);
  const tail = detail.length ? `（${detail.join('；')}）` : '';
  if (s.kind === 'active') {
    const slots = s.timing.map((x) => (x === 'anyTime' || x === 'turnStart' || x === 'mainStart' || x === 'turnEnd' || x === 'main' ? zh.timing[x] : zh.points[x])).join('、');
    return `${slots}${tail}`;
  }
  const ev = s.triggers.map((t) => zh.triggers[t]).join('、') || '—';
  return `${ev}${tail}`;
};

out('## 7. 技能');
out();
out('- 型態：主動＝玩家在指定時機宣告；觸發＝掛在事件上；常駐＝持續修改規則');
out('- 「可回應」：發動後放上結算堆疊，他人可以回應');
out('- 輕快：隱＝人物翻開時可用，發動後蓋起；顯＝人物蓋著時可用，發動後翻開；固定＝人物翻開時一直有效');
out('- 經典：● 蓋著時可用，用後翻開，可被回應；○ 翻開時才有效，不能被回應；◎ 限定，整局一次，翻開時才可用，不能被回應');
out('- 同一個「效果」欄值代表相同行為（供引擎共用實作）');
out();
for (const k of RULESETS) {
  out(`### 7.${k === 'brisk' ? 1 : 2} ${zh.rulesets[k].name}技能`);
  out();
  out(`| id | 人物 | 技能 | ${k === 'brisk' ? '狀態' : '標記'} | 型態 | 可回應 | 時機／事件 | 效果代號 | 說明 |`);
  out('|---|---|---|---|---|---|---|---|---|');
  let count = 0;
  for (const c of CHARACTERS)
    for (const s of k === 'brisk' ? c.skills.brisk : c.skills.classic) {
      count++;
      const t = zh.skills[s.id]!;
      const mark =
        s.ruleset === 'brisk' ? zh.skillTags[s.state] : s.limited ? '◎' : s.requires === 'covered' ? '●' : '○';
      const flags = [s.forced ? '必須執行' : '', s.provisional ? '暫代' : ''].filter(Boolean).join('、');
      out(
        `| \`${s.id}\` | ${zh.characters[c.id].name} | **${t.name}** | ${mark} | ${zh.skillKinds[s.kind]} | ${s.respondable ? '是' : '否'} | ${when(s)}${flags ? `（${flags}）` : ''} | \`${s.effect}\` | ${cell(t.text)} |`,
      );
    }
  out();
  out(`共 ${count} 個技能。`);
  out();
}

// ───────────── 8. 暗線使命 ─────────────
out(`## 8. ${zh.terms.mission}`);
out();
out(`只有身分是游離者時才適用。輕快另外加上「情報區有 6 張真情報」的勝利條件（R-WIN-05）。`);
out();
for (const k of RULESETS) {
  out(`### 8.${k === 'brisk' ? 1 : 2} ${zh.rulesets[k].name}`);
  out();
  out('| 任務 id | 人物 | 條件 | 暫代 |');
  out('|---|---|---|---|');
  let count = 0;
  for (const c of CHARACTERS) {
    const m = c.missions[k];
    if (!m) {
      out(`| — | ${zh.characters[c.id].name} | 沒有${zh.terms.mission}（只能靠最後存活獲勝） | |`);
      continue;
    }
    count++;
    out(`| \`${m.id}\` | ${zh.characters[c.id].name} | ${cell(zh.missions[m.id]!)} | ${m.provisional ? '暫代' : ''} |`);
  }
  out();
  out(`共 ${count} 個任務。`);
  out();
}

// ───────────── 9. 待核對項目 ─────────────
const items = listProvisional();
const areaName: Record<(typeof items)[number]['area'], string> = {
  deck: '牌庫配方',
  actionCount: '功能牌張數',
  actionTiming: '功能牌時機',
  marker: '情報標記',
  identityTable: '身分動作表',
  mission: zh.terms.mission,
  character: '人物形式',
};
const label = (it: (typeof items)[number]): string => {
  if (it.area === 'actionCount' || it.area === 'actionTiming' || it.area === 'identityTable') return `\`${it.id}\`（${actionName(it.id as ActionId)}）`;
  if (it.area === 'mission') return `\`${it.id}\`（${zh.characters[it.id.slice(0, 3) as 'c01'].name}）`;
  if (it.area === 'character') return `\`${it.id}\`（${zh.characters[it.id as 'c01'].name}）`;
  return `\`${it.id}\``;
};
out('## 9. 待核對項目清單');
out();
out(`共 ${items.length} 項暫代值。取得實體牌或規則書後逐項校正，並遞增 \`rulesVersion\`。`);
out();
out('| 類別 | 規則組 | 項目 | 說明 |');
out('|---|---|---|---|');
for (const area of Object.keys(areaName) as Array<keyof typeof areaName>)
  for (const it of items.filter((x) => x.area === area)) out(`| ${areaName[area]} | ${zh.rulesets[it.ruleset].name} | ${label(it)} | ${cell(it.note)} |`);
out();

const target = fileURLToPath(new URL('../../../../docs/games/fogport/CONTENT.md', import.meta.url));
writeFileSync(target, lines.join('\n'));
console.log(`wrote ${target}`);
