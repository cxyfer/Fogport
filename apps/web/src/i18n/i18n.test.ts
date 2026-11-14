// PRD G8：繁中與英文完全對等。這裡檢查四件事：
// 1. 平台與遊戲字串表兩種語系的 key 一致
// 2. 同一個 key 在兩種語系的插值參數 {x} 一致
// 3. 程式碼裡寫死的 t('…') key 都存在
// 4. 伺服器、平台核心、規則模組會回傳的錯誤碼都有對應訊息
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FOGPORT_MESSAGES } from '@fogport/client';
import { describe, expect, it } from 'vitest';
import { PLATFORM_MESSAGES } from './messages';

const ROOT = fileURLToPath(new URL('../../../..', import.meta.url));
const TABLES = { platform: PLATFORM_MESSAGES, fogport: FOGPORT_MESSAGES };
const ALL = {
  'zh-TW': { ...PLATFORM_MESSAGES['zh-TW'], ...FOGPORT_MESSAGES['zh-TW'] },
  en: { ...PLATFORM_MESSAGES.en, ...FOGPORT_MESSAGES.en },
};

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}
const source = (...dirs: string[]) => dirs.flatMap((d) => walk(join(ROOT, d))).map((p) => ({ path: relative(ROOT, p), text: readFileSync(p, 'utf8') }));
// 同一參數在句中出現幾次可以不同（語序差異），只比對集合
const params = (s: string) => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();

describe('i18n 對等（G8）', () => {
  for (const [name, table] of Object.entries(TABLES)) {
    it(`${name}：兩種語系的 key 完全一致`, () => {
      const zh = Object.keys(table['zh-TW']).sort();
      const en = Object.keys(table.en).sort();
      expect(en.filter((k) => !zh.includes(k)), 'en 多出的 key').toEqual([]);
      expect(zh.filter((k) => !en.includes(k)), 'en 缺少的 key').toEqual([]);
    });

    it(`${name}：插值參數一致、沒有空字串`, () => {
      const bad: string[] = [];
      for (const [k, zh] of Object.entries(table['zh-TW'])) {
        const en = table.en[k];
        if (en === undefined) continue;
        if (!zh.trim() || !en.trim()) bad.push(`${k}: 空字串`);
        if (params(zh).join() !== params(en).join()) bad.push(`${k}: {${params(zh)}} ≠ {${params(en)}}`);
      }
      expect(bad).toEqual([]);
    });
  }

  it('平台與遊戲字串沒有互相覆蓋', () => {
    const clash = Object.keys(PLATFORM_MESSAGES['zh-TW']).filter((k) => k in FOGPORT_MESSAGES['zh-TW']);
    expect(clash).toEqual([]);
  });

  it('程式碼裡寫死的 key 都有字串', () => {
    const files = source('apps/web/src', 'games/fogport/client/src');
    const missing: string[] = [];
    for (const f of files) {
      // t('a.b') / tt('a.b') / translate(locale, 'a.b') / messageKey: 'a.b' / labelKey: 'a.b'
      const re = /(?:\b(?:t|tt)\(|translate\([^,]+,\s*|(?:messageKey|labelKey|nameKey):\s*)'([a-z][\w-]*(?:\.[\w-]+)+)'/g;
      for (const m of f.text.matchAll(re)) {
        const key = m[1]!;
        if (!(key in ALL['zh-TW'])) missing.push(`${f.path}: ${key}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('伺服器會回的錯誤碼都有 platform.err.* 字串', () => {
    const files = source('apps/server/src', 'packages/platform-core/src');
    const codes = new Set<string>();
    const re = /(?:HttpError\(\d+,\s*|LobbyError\(|IdentityError\(|ERR\(|fail\(c,\s*\d+,\s*|\bcode:\s*)'([a-z][a-z-]+)'/g;
    for (const f of files) for (const m of f.text.matchAll(re)) codes.add(m[1]!);
    // 由遊戲模組自己翻譯（messageKey 是 <gameId>.err.*）
    for (const c of ['bad-command', 'illegal']) codes.delete(c);
    expect(codes.size).toBeGreaterThan(20);
    const missing = [...codes].filter((c) => !(`platform.err.${c}` in ALL['zh-TW'])).sort();
    expect(missing).toEqual([]);
  });

  it('規則模組會回的錯誤碼都有 fogport.err.* 字串', () => {
    const files = source('games/fogport/rules/src');
    const codes = new Set<string>();
    for (const f of files) for (const m of f.text.matchAll(/\berr\('([a-z][a-z-]+)'/g)) codes.add(m[1]!);
    expect(codes.size).toBeGreaterThan(0);
    const missing = [...codes].filter((c) => !(`fogport.err.${c}` in ALL['zh-TW'])).sort();
    expect(missing).toEqual([]);
  });
});
