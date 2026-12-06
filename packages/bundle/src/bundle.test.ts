import { mkdtempSync, readdirSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as React from 'react';
import * as JsxRuntime from 'react/jsx-runtime';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fogportClient, FOGPORT_MESSAGES } from '@fogport/client';
import { fogport } from '@fogport/rules';
import {
  SDK_VERSION,
  SHARED_GLOBAL,
  achievementProblems,
  gameManifest,
  isReportText,
  resumeLevelOf,
  resumeProblems,
  rulesetProblems,
  statProblems,
  type GameServerEntry,
} from '@platform/game-sdk';
import { buildGamePackage } from '@platform/game-build';
import * as UiKit from '@platform/ui-kit';
import type { GameClientEntry } from '@platform/ui-kit';
import { meta } from './meta';

const bundleRoot = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = resolve(bundleRoot, '../..');

function collectTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectTsFiles(full));
    else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function placeholders(text: string): string[] {
  return [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!))].sort();
}

describe('i18n 對等與完整性檢查', () => {
  const zh = FOGPORT_MESSAGES['zh-TW'];
  const en = FOGPORT_MESSAGES.en;

  it('繁中與英文鍵名完全一致、皆以 fogport. 開頭、非空且佔位符相符', () => {
    const zhKeys = Object.keys(zh).sort();
    const enKeys = Object.keys(en).sort();
    expect(zhKeys).toEqual(enKeys);
    expect(zhKeys.length).toBeGreaterThan(0);

    for (const key of zhKeys) {
      expect(key.startsWith('fogport.'), key).toBe(true);
      expect(zh[key]!.trim().length, `zh-TW:${key}`).toBeGreaterThan(0);
      expect(en[key]!.trim().length, `en:${key}`).toBeGreaterThan(0);
      expect(placeholders(en[key]!), key).toEqual(placeholders(zh[key]!));
    }
  });

  it('SDK 契約宣告的所有 i18n key 皆存在於雙語訊息表', () => {
    const expectBoth = (key: string) => {
      expect(zh[key], `zh-TW missing ${key}`).toBeTruthy();
      expect(en[key], `en missing ${key}`).toBeTruthy();
    };

    expectBoth(fogportClient.nameKey);
    if (fogportClient.taglineKey) expectBoth(fogportClient.taglineKey);

    for (const field of fogport.playerFields ?? []) {
      expectBoth(field.labelKey);
      expectBoth(field.hintKey);
      for (const opt of field.options) expectBoth(`${field.labelKey}.${opt}`);
    }

    for (const stat of fogport.statKeys ?? []) {
      expectBoth(stat.labelKey);
    }

    for (const ach of fogport.achievements ?? []) {
      expectBoth(ach.nameKey);
      expectBoth(ach.descriptionKey);
    }

    for (const rs of fogport.rulesets) {
      expectBoth(rs.nameKey);
      if (rs.groupKey) expectBoth(rs.groupKey);
    }

    for (const opt of fogportClient.optionFields ?? []) {
      expectBoth(opt.labelKey);
      if (opt.type === 'select') {
        for (const choice of opt.options) expectBoth(choice.labelKey);
      }
    }

    expect(fogport.quickPhrases).toBeDefined();
    expect(fogportClient.quickPhrases).toEqual(fogport.quickPhrases);
    for (const phrase of fogport.quickPhrases ?? []) {
      expectBoth(`fogport.phrase.${phrase}`);
    }
  });

  it('client 原始碼中的硬編碼鍵與 rules 的 err() 錯誤碼皆存在於訊息表', () => {
    const clientFiles = collectTsFiles(join(repoRoot, 'packages/client/src'));
    const referencedKeys = new Set<string>();

    for (const file of clientFiles) {
      if (file.endsWith('messages.ts')) continue;
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(/\bt\(\s*['"](fogport\.[^'"${}]+)['"]/g)) referencedKeys.add(m[1]!);
      for (const m of src.matchAll(/\btt\(\s*['"](fogport\.[^'"${}]+)['"]/g)) referencedKeys.add(m[1]!);
      for (const m of src.matchAll(/\b(?:labelKey|hintKey|nameKey|descriptionKey)\s*:\s*['"](fogport\.[^'"${}]+)['"]/g)) {
        referencedKeys.add(m[1]!);
      }
      for (const m of src.matchAll(/['"](fogport\.[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*)['"]/g)) {
        referencedKeys.add(m[1]!);
      }
    }

    const rulesFiles = collectTsFiles(join(repoRoot, 'packages/rules/src'));
    for (const file of rulesFiles) {
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(/\berr\(\s*['"]([a-zA-Z0-9-]+)['"]\s*\)/g)) {
        referencedKeys.add(`fogport.err.${m[1]!}`);
      }
    }

    // 模板字串組出的固定前綴鍵
    for (const s of ['goal', 'turn', 'modes', 'response', 'rulesets', 'ui']) {
      referencedKeys.add(`fogport.help.${s}.title`);
      referencedKeys.add(`fogport.help.${s}.body`);
    }
    for (const r of ['faction', 'drifter', 'last', 'cap']) referencedKeys.add(`fogport.end.${r}`);
    for (const r of ['faction', 'drifter', 'intel6', 'extra', 'last']) referencedKeys.add(`fogport.win.${r}`);

    expect(referencedKeys.size).toBeGreaterThan(0);
    for (const key of referencedKeys) {
      expect(zh[key], `missing zh-TW key referenced in source: ${key}`).toBeTruthy();
      expect(en[key], `missing en key referenced in source: ${key}`).toBeTruthy();
    }
  });

  it('formatStat 依 locale 正確翻譯 faction 與 character（含空字串回傳破折號）', () => {
    expect(fogportClient.formatStat?.('faction', 'tide', 'zh-TW')).toBe('青潮會');
    expect(fogportClient.formatStat?.('faction', 'amber', 'en')).toBe('Amber Circle');
    expect(fogportClient.formatStat?.('character', '', 'zh-TW')).toBe('—');
    expect(fogportClient.formatStat?.('character', '', 'en')).toBe('—');
    expect(fogportClient.formatStat?.('character', 'unknown-char', 'en')).toBe('unknown-char');
  });
});

describe('buildGamePackage 端到端封裝驗證', () => {
  const tempDirs: string[] = [];
  const hasPrevShared = Object.prototype.hasOwnProperty.call(globalThis, SHARED_GLOBAL);
  const prevShared = (globalThis as Record<string, unknown>)[SHARED_GLOBAL];

  afterEach(() => {
    if (hasPrevShared) (globalThis as Record<string, unknown>)[SHARED_GLOBAL] = prevShared;
    else delete (globalThis as Record<string, unknown>)[SHARED_GLOBAL];
    while (tempDirs.length) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  it('建置 manifest、server 與 client 套件並驗證 SDK v6 契約與共用模組隔離', async () => {
    const outDir = mkdtempSync(join(tmpdir(), 'fogport-bundle-test-'));
    tempDirs.push(outDir);

    const pkgJson = JSON.parse(readFileSync(join(bundleRoot, 'package.json'), 'utf8')) as { version: string };
    const builtManifest = await buildGamePackage({
      id: meta.id,
      version: pkgJson.version,
      server: join(bundleRoot, 'src/server.ts'),
      client: join(bundleRoot, 'src/client.ts'),
      outDir,
      reservedNames: meta.reservedNames,
    });

    const pkgDir = join(outDir, 'fogport');
    const manifestRaw = JSON.parse(readFileSync(join(pkgDir, 'manifest.json'), 'utf8')) as unknown;
    const manifest = gameManifest.parse(manifestRaw);
    expect(manifest).toEqual(builtManifest);
    expect(manifest.format).toBe(SDK_VERSION);
    expect(manifest.format).toBe(6);
    expect(manifest.id).toBe('fogport');
    expect(manifest.reservedNames).toEqual(expect.arrayContaining(['fogport', '霧港']));
    expect(manifest.client.styles.length).toBeGreaterThan(0);

    const clientScriptPath = join(pkgDir, 'client', manifest.client.script);
    expect(existsSync(clientScriptPath)).toBe(true);
    expect(existsSync(`${clientScriptPath}.br`)).toBe(true);
    expect(existsSync(`${clientScriptPath}.gz`)).toBe(true);

    for (const style of manifest.client.styles) {
      expect(style.endsWith('.css')).toBe(true);
      const stylePath = join(pkgDir, 'client', style);
      expect(existsSync(stylePath)).toBe(true);
      expect(existsSync(`${stylePath}.br`)).toBe(true);
      expect(existsSync(`${stylePath}.gz`)).toBe(true);
    }

    // 驗證 server bundle
    const serverPath = join(pkgDir, 'server', manifest.server);
    expect(existsSync(serverPath)).toBe(true);
    const serverMod = (await import(pathToFileURL(serverPath).href)) as { default: GameServerEntry };
    const serverEntry = serverMod.default;
    expect(serverEntry.modules.length).toBeGreaterThan(0);

    const latest = serverEntry.modules[serverEntry.modules.length - 1]!;
    const mod = latest.module;
    expect(mod.id).toBe('fogport');
    expect(latest.bots.gameId).toBe('fogport');
    expect(isReportText(mod.id)).toBe(true);
    for (const rs of mod.rulesets) {
      expect(isReportText(rs.id)).toBe(true);
      expect(isReportText(rs.family)).toBe(true);
      expect(rulesetProblems(rs)).toEqual([]);
    }
    for (const ach of mod.achievements ?? []) {
      expect(isReportText(ach.id)).toBe(true);
    }
    expect(achievementProblems(mod.achievements, mod.statKeys)).toEqual([]);
    expect(resumeProblems(mod.resume)).toEqual([]);
    expect(resumeLevelOf(mod)).toBe('suspend');
    expect(mod.quickPhrases).toBeDefined();
    expect(mod.quickPhrases!.length).toBeGreaterThan(0);
    expect(new Set(mod.quickPhrases).size).toBe(mod.quickPhrases!.length);
    for (const p of mod.quickPhrases!) {
      expect(p.length).toBeGreaterThanOrEqual(1);
      expect(p.length).toBeLessThanOrEqual(32);
    }
    expect(statProblems(mod.statKeys, { faction: 'tide', character: 'c01' })).toEqual([]);

    // 驗證 client bundle 透過 globalThis.__platformShared 讀取共用模組且不內含 React
    const clientCode = readFileSync(clientScriptPath, 'utf8');
    expect(clientCode).toContain(SHARED_GLOBAL);
    expect(clientCode).not.toContain('__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE');
    expect(clientCode).not.toContain('react.production');

    const accessed = new Set<string>();
    const jsxSpy = vi.fn(JsxRuntime.jsx);
    const jsxsSpy = vi.fn(JsxRuntime.jsxs);
    const sharedModules: Record<string, unknown> = {
      react: React,
      'react-dom': {},
      'react/jsx-runtime': { ...JsxRuntime, jsx: jsxSpy, jsxs: jsxsSpy },
      '@platform/ui-kit': UiKit,
    };
    (globalThis as Record<string, unknown>)[SHARED_GLOBAL] = new Proxy(sharedModules, {
      get(target, prop, receiver) {
        if (typeof prop === 'string') accessed.add(prop);
        return Reflect.get(target, prop, receiver);
      },
    });

    const clientMod = (await import(pathToFileURL(clientScriptPath).href)) as { default: GameClientEntry };
    const clientEntry = clientMod.default;
    expect(accessed.has('react')).toBe(true);
    expect(accessed.has('react/jsx-runtime')).toBe(true);
    expect(accessed.has('@platform/ui-kit')).toBe(true);

    expect(clientEntry.client.id).toBe('fogport');
    expect(clientEntry.client.supportsAutopass).toBe(true);
    expect(clientEntry.client.quickPhrases).toEqual(mod.quickPhrases);
    expect(clientEntry.rules.length).toBeGreaterThanOrEqual(1);
    expect(clientEntry.rules[0]!.id).toBe('fogport');

    // 呼叫元件驗證確實使用來自 __platformShared 的 jsx runtime
    const RulesHelp = clientEntry.client.RulesHelp as (p: { locale: 'zh-TW' | 'en'; t: (k: string) => string }) => unknown;
    const el = RulesHelp({ locale: 'zh-TW', t: (k) => k });
    expect(React.isValidElement(el)).toBe(true);
    expect(jsxSpy.mock.calls.length + jsxsSpy.mock.calls.length).toBeGreaterThan(0);
  });
});
