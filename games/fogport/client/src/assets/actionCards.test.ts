import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isValidElement } from 'react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ACTION_IDS, ACTION_SPECS, CONTENT_TEXT, DECKS, RULESET_ACTIONS, actionText } from '@fogport/content';
import type { ActionId, Locale, RulesetKey } from '@fogport/content';

// CardFace 用 useId 產生 svg 的 id；測試直接呼叫元件函式，所以固定 id
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  return { ...actual, useId: () => ':r0:' };
});

const { CardFace, cardLabel } = await import('./Card');
const { EFFECT_BOTTOM, EFFECT_LINE_HEIGHT, EFFECT_TOP, layoutEffectText, maxLinesFor, nameFontSize } = await import('./cardText');
const { ACTION_ICON_NAMES, ACTION_ICON_SHAPES, ACTION_TOTEM_FILLS } = await import('./icons');
const { ASSET_IDS } = await import('./manifest');

/* ---------- 簡易渲染：把元件樹展開成標記字串（不需要 react-dom） ---------- */

function markup(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(markup).join('');
  if (!isValidElement(node)) return '';
  const { type, props } = node as { type: unknown; props: Record<string, unknown> };
  if (typeof type === 'function') return markup((type as (p: unknown) => ReactNode)(props));
  if (typeof type === 'symbol') return markup(props.children as ReactNode);
  const attrs = Object.entries(props)
    .filter(([k, v]) => k !== 'children' && v !== undefined && v !== null && v !== false && typeof v !== 'function' && typeof v !== 'object')
    .map(([k, v]) => (v === true ? k : `${k}="${String(v)}"`))
    .join(' ');
  return `<${String(type)}${attrs ? ` ${attrs}` : ''}>${markup(props.children as ReactNode)}</${String(type)}>`;
}

/** 只留文字（標籤全部拿掉） */
const textOf = (m: string) => m.replace(/<[^>]*>/g, ' ');

const iconMarkup = (a: ActionId) => markup(ACTION_ICON_SHAPES[a]);

/** 圖示內每個圖形的「身分證」：路徑資料或圓、矩形的幾何屬性 */
function primitives(a: ActionId): Set<string> {
  const m = iconMarkup(a);
  const out = new Set<string>();
  for (const tag of m.match(/<(path|circle|rect)[^>]*>/g) ?? []) {
    const key = ['d', 'cx', 'cy', 'r', 'x', 'y', 'width', 'height']
      .map((k) => new RegExp(`\\b${k}="([^"]*)"`).exec(tag)?.[1])
      .filter(Boolean)
      .join('|');
    out.add(`${tag.slice(1, 5)}:${key}`);
  }
  return out;
}

const LOCALES: Locale[] = ['zh-TW', 'en'];
const RULESETS: RulesetKey[] = ['brisk', 'classic'];

// 原版名稱用 Unicode 逸出寫成，避免以明文出現在程式碼裡；這份清單只用來檢查顯示字串與原始碼沒有外洩
const BANNED = [
  '\u98a8\u8072', '\u8b58\u7834', '\u8a66\u63a2', '\u8abf\u864e\u96e2\u5c71',
  '\u622a\u7372', '\u71d2\u6bc0', '\u96e2\u9593', '\u589e\u63f4',
  '\u6a5f\u5bc6\u6587\u4ef6', '\u5371\u96aa\u60c5\u5831', '\u7955\u5bc6\u4e0b\u9054', '\u516c\u958b\u6587\u672c',
  '\u7834\u8b6f', '\u535a\u5f08', '\u6b0a\u8861', '\u771f\u507d\u83ab\u8fa8',
  '\u6f5b\u4f0f\u6230\u7dda', '\u8ecd\u60c5', '\u6253\u91ac\u6cb9', '\u5bc6\u96fb',
  '\u9ed1\u540d\u55ae', '\u518d\u81e8', '\u8001\u9b3c', '\u8001\u69cd',
  '\u9583\u9748', '\u9ed1\u73ab\u7470', '\u6d6e\u840d', '\u5200\u92d2',
  '\u6234\u7b20', '\u8c9d\u96f7\u5e3d', '\u5c0f\u99ac\u54e5', '\u67d2\u4f70',
  '\u516d\u59d0', '\u602a\u76dc', '\u8077\u696d\u6bba\u624b', '\u81f4\u547d\u9999\u6c34',
  '\u60c5\u5831\u8655\u9577', '\u798f\u723e\u6469\u65af', '\u876e\u86c7', '\u5927\u7f8e\u5973',
  '\u8b6f\u96fb\u54e1', '\u5ce8\u5d4b', '\u8001\u91d1', '\u9ec3\u96c0',
  '\u92fc\u9435\u7279\u5de5', '\u79ae\u670d\u8499\u9762',
];
const bannedHit = (s: string) => BANNED.filter((w) => s.includes(w));

/* ---------- 圖示與圖騰 ---------- */

describe('功能牌圖示（19 種）', () => {
  it('每個 ActionId 都有圖示與圖騰底色層，名單與內容套件一致', () => {
    expect(ACTION_ICON_NAMES).toHaveLength(19);
    expect([...ACTION_ICON_NAMES].sort()).toEqual([...ACTION_IDS].sort());
    for (const a of ACTION_IDS) {
      expect(ACTION_ICON_SHAPES[a], a).toBeTruthy();
      expect(ACTION_TOTEM_FILLS[a], a).toBeTruthy();
      expect(iconMarkup(a).length, a).toBeGreaterThan(40);
    }
    expect(Object.keys(ACTION_ICON_SHAPES).sort()).toEqual([...ACTION_IDS].sort());
    expect(Object.keys(ACTION_TOTEM_FILLS).sort()).toEqual([...ACTION_IDS].sort());
  });

  it('舊 12 張牌的圖示與圖騰不保留', () => {
    for (const gone of ['dispatch', 'countersign', 'frisk', 'reroute', 'blockade', 'rush', 'return', 'periscope', 'switch'])
      expect(Object.keys(ACTION_ICON_SHAPES)).not.toContain(gone);
  });

  it('19 個圖示的 SVG 彼此不同，圖騰底色層也彼此不同', () => {
    expect(new Set(ACTION_IDS.map(iconMarkup)).size).toBe(19);
    expect(new Set(ACTION_IDS.map((a) => markup(ACTION_TOTEM_FILLS[a]))).size).toBe(19);
  });

  it('任兩個圖示共用的圖形不到一半（防止複製貼上只改一點）', () => {
    for (let i = 0; i < ACTION_IDS.length; i++)
      for (let j = i + 1; j < ACTION_IDS.length; j++) {
        const a = primitives(ACTION_IDS[i]!);
        const b = primitives(ACTION_IDS[j]!);
        const shared = [...a].filter((x) => b.has(x)).length;
        expect(shared / Math.min(a.size, b.size), `${ACTION_IDS[i]} vs ${ACTION_IDS[j]}`).toBeLessThan(0.5);
      }
  });

  it('資產 manifest 列出 19 個功能牌圖示與 19 個圖騰', () => {
    for (const a of ACTION_IDS) {
      expect(ASSET_IDS, a).toContain(`icon/action-${a}`);
      expect(ASSET_IDS, a).toContain(`card/totem-${a}`);
    }
  });
});

/* ---------- 卡面 ---------- */

describe('功能牌卡面', () => {
  const faces = RULESETS.flatMap((rs) =>
    RULESET_ACTIONS[rs].map((a) => ({ rs, a, token: DECKS[rs].find((c) => c.action === a)!.token })),
  );

  it('兩個規則組的每一種功能牌都有牌，且聯集涵蓋全部 19 種', () => {
    for (const { rs, a, token } of faces) expect(token, `${rs}/${a}`).toBeTruthy();
    expect(new Set(faces.map((f) => f.a)).size).toBe(19);
  });

  for (const locale of LOCALES) {
    it(`${locale}：每張卡面都畫出自己的圖騰、牌名與效果文字`, () => {
      for (const { rs, a, token } of faces) {
        const m = markup(CardFace({ token, ruleset: rs, locale, size: 'lg' }));
        const { name } = actionText(locale, rs, a);
        expect(m, `${rs}/${a}`).toContain(iconMarkup(a));
        expect(m, `${rs}/${a}`).toContain(markup(ACTION_TOTEM_FILLS[a]));
        expect(textOf(m), `${rs}/${a}`).toContain(name);
        expect(m, `${rs}/${a}`).toContain('role="img"');
      }
    });

    it(`${locale}：19 種功能牌的卡面標記彼此不同`, () => {
      const seen = new Set<string>();
      for (const a of ACTION_IDS) {
        const rs: RulesetKey = RULESET_ACTIONS.brisk.includes(a) ? 'brisk' : 'classic';
        const token = DECKS[rs].find((c) => c.action === a)!.token;
        seen.add(markup(CardFace({ token, ruleset: rs, locale, size: 'md' })));
      }
      expect(seen.size).toBe(19);
    });
  }

  it('探口風與布告的卡面有三列身分動作（陣營色加形狀），其他牌沒有', () => {
    const colorOf = { tide: 'var(--class-a)', amber: 'var(--class-b)', drifter: 'var(--independent)' } as const;
    for (const rs of RULESETS)
      for (const card of DECKS[rs]) {
        for (const size of ['lg', 'sm'] as const) {
          const m = markup(CardFace({ token: card.token, ruleset: rs, locale: 'zh-TW', size }));
          const chips = m.match(/data-identity-chip="(tide|amber|drifter)"/g) ?? [];
          if (!card.identityTable) {
            expect(chips, `${card.token}/${size}`).toHaveLength(0);
            continue;
          }
          expect(chips, `${card.token}/${size}`).toHaveLength(3);
          for (const f of ['tide', 'amber', 'drifter'] as const) {
            expect(m, `${card.token}/${size}/${f}`).toContain(colorOf[f]);
            const label = `${CONTENT_TEXT['zh-TW'].factions[f].name}：${CONTENT_TEXT['zh-TW'].identityActions[card.identityTable.byFaction[f]]}`;
            expect(m, `${card.token}/${size}`).toContain(label);
          }
        }
      }
  });

  it('身分動作表的標籤（無障礙）列出各身分的動作', () => {
    const probe = DECKS.brisk.find((c) => c.action === 'probe')!;
    const label = cardLabel('zh-TW', probe);
    for (const f of ['tide', 'amber', 'drifter'] as const) expect(label).toContain(CONTENT_TEXT['zh-TW'].factions[f].name);
    expect(cardLabel('zh-TW', DECKS.brisk.find((c) => c.action === 'void')!)).not.toContain('：');
  });

  it('適用時機徽記：可用於出牌階段的牌有「輪到你」徽記，可回應的牌有「回應」徽記與時機軌', () => {
    for (const rs of RULESETS)
      for (const spec of ACTION_SPECS[rs]) {
        const token = DECKS[rs].find((c) => c.action === spec.action)!.token;
        const m = markup(CardFace({ token, ruleset: rs, locale: 'zh-TW', size: 'lg' }));
        const t = CONTENT_TEXT['zh-TW'];
        const main = spec.timing.includes('main');
        const points = spec.timing.filter((x) => x !== 'main');
        expect(m.includes(`<title>${t.timing.main}</title>`), `${rs}/${spec.action} main`).toBe(main);
        expect(m.includes(`<title>${t.timing.response}：`), `${rs}/${spec.action} response`).toBe(points.length > 0);
        for (const pt of points) expect(m, `${rs}/${spec.action}/${pt}`).toContain(`<title>${t.points[pt as keyof typeof t.points]}</title>`);
      }
  });
});

/* ---------- 文字不溢位 ---------- */

describe('卡面文字不溢位', () => {
  for (const locale of LOCALES) {
    it(`${locale}：每張牌的效果文字在最小字級內放得下、不被截斷`, () => {
      for (const rs of RULESETS)
        for (const a of RULESET_ACTIONS[rs]) {
          const { text } = actionText(locale, rs, a);
          const lay = layoutEffectText(text);
          const label = `${rs}/${a}`;
          expect(lay.truncated, label).toBe(false);
          expect(lay.lines.join('').includes('…'), label).toBe(false);
          expect(lay.fs, label).toBeGreaterThanOrEqual(24);
          expect(lay.lines.length, label).toBeLessThanOrEqual(maxLinesFor(lay.fs));
          const lastBaseline = EFFECT_TOP + (lay.lines.length - 1) * lay.fs * EFFECT_LINE_HEIGHT;
          expect(lastBaseline, label).toBeLessThanOrEqual(EFFECT_BOTTOM);
        }
    });

    it(`${locale}：字數上限與牌名長度`, () => {
      const limits = locale === 'zh-TW' ? { text: 100, name: 4 } : { text: 260, name: 12 };
      for (const rs of RULESETS)
        for (const a of RULESET_ACTIONS[rs]) {
          const { name, text } = actionText(locale, rs, a);
          expect([...text].length, `${rs}/${a} text`).toBeLessThanOrEqual(limits.text);
          expect([...name].length, `${rs}/${a} name`).toBeLessThanOrEqual(limits.name);
          // 右上角有兩個徽記時，牌名可用寬度為 400
          expect(nameFontSize(name, false, 400), `${rs}/${a} name font`).toBeGreaterThanOrEqual(30);
        }
    });
  }

  it('過長的文字會被截斷並標示（驗證檢查本身有效）', () => {
    const lay = layoutEffectText('很長的句子，'.repeat(80));
    expect(lay.truncated).toBe(true);
    expect(lay.lines[lay.lines.length - 1]).toMatch(/…$/);
  });
});

/* ---------- 禁用詞 ---------- */

describe('顯示字串與原始碼不含原版名稱', () => {
  it('功能牌、時機、陣營與身分動作的顯示字串沒有禁用詞', () => {
    for (const locale of LOCALES) {
      const t = CONTENT_TEXT[locale];
      const strings = [
        ...ACTION_IDS.flatMap((a) => [t.actions[a].name, t.actions[a].text, t.actions[a].classicText ?? '']),
        ...Object.values(t.identityActions),
        ...Object.values(t.timing),
        ...Object.values(t.points),
        ...Object.values(t.turn),
        ...Object.values(t.factions).flatMap((f) => [f.name, f.short]),
        ...Object.values(t.classes),
        ...Object.values(t.modes),
      ];
      for (const s of strings) expect(bannedHit(s), `${locale}: ${s}`).toEqual([]);
    }
  });

  it('兩個牌庫所有卡面的標籤與渲染出的文字沒有禁用詞', () => {
    for (const locale of LOCALES)
      for (const rs of RULESETS)
        for (const card of DECKS[rs]) {
          expect(bannedHit(cardLabel(locale, card)), `${card.token}`).toEqual([]);
          expect(bannedHit(textOf(markup(CardFace({ token: card.token, ruleset: rs, locale, size: 'lg' })))), `${card.token}`).toEqual([]);
        }
  });

  it('assets 目錄的原始碼沒有禁用詞（肖像檔的一般服飾用詞除外）', () => {
    // 肖像檔描述帽子的名稱剛好與原版人物稱號同字，是一般用詞，不算外洩
    const GENERIC_IN_PORTRAIT_FILES = ['\u8c9d\u96f7\u5e3d'];
    const dir = fileURLToPath(new URL('.', import.meta.url));
    for (const f of readdirSync(dir).filter((x) => /\.(tsx?|css)$/.test(x))) {
      const allowed = /^portrait/i.test(f) ? GENERIC_IN_PORTRAIT_FILES : [];
      expect(bannedHit(readFileSync(`${dir}${f}`, 'utf8')).filter((w) => !allowed.includes(w)), f).toEqual([]);
    }
  });
});
