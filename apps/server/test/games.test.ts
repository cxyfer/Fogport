// 遊戲套件載入（ADR-0005、GAME_MODULE §9）：用一款純 JS 的玩具遊戲模擬「平台以外建置的遊戲套件」
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { silentLogger, type Logger } from '@platform/core';
import { SDK_VERSION } from '@platform/game-sdk';
import { afterEach, describe, expect, it } from 'vitest';
import { createFogportServer, type FogportServer } from '../src/app';
import { loadConfig } from '../src/config';
import { buildRegistry, checkServerEntry, loadGames } from '../src/games';

const ORIGIN = 'http://localhost:5173';

/** 最小可註冊的 GameModule：只為了載入與上架，不會真的開局 */
const TOY_SERVER = `
const schema = { safeParse: (x) => ({ success: true, data: x }) };
const module = {
  id: 'toy', rulesVersion: '1', commandSchema: schema,
  rulesets: [{ id: 'toy/basic@1', family: 'toy/basic', nameKey: 'toy.basic', seats: { min: 2, max: 4 }, options: schema, rankedEligible: false }],
  setup: () => ({}), pending: () => [], apply: (s) => ({ ok: true, state: s, events: [] }), view: (s) => s,
  redact: (e) => e, legal: () => [], onTimeout: () => ({}), outcome: () => null, hiddenFacts: () => [],
};
export default { modules: [{ module, bots: { gameId: 'toy', policies: {} } }] };
`;

const dirs: string[] = [];
const servers: FogportServer[] = [];
afterEach(async () => {
  for (const s of servers.splice(0)) await s.close();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), 'fogport-games-'));
  dirs.push(d);
  return d;
}

interface PkgOpts {
  dir: string;
  name: string;
  manifest?: Record<string, unknown>;
  server?: string;
  clientFiles?: string[];
}

function writePackage({ dir, name, manifest = {}, server = TOY_SERVER, clientFiles = ['client-abc.js', 'client-abc.css'] }: PkgOpts) {
  const root = join(dir, name);
  mkdirSync(join(root, 'server'), { recursive: true });
  mkdirSync(join(root, 'client'), { recursive: true });
  writeFileSync(join(root, 'server', 'server-abc.js'), server);
  for (const f of clientFiles) writeFileSync(join(root, 'client', f), f.endsWith('.js') ? 'export default {};' : '.toy{}');
  const m = {
    format: SDK_VERSION,
    id: 'toy',
    version: '1.2.3',
    server: 'server-abc.js',
    client: { script: 'client-abc.js', styles: ['client-abc.css'] },
    reservedNames: ['玩具'],
    ...manifest,
  };
  writeFileSync(join(root, 'manifest.json'), JSON.stringify(m));
}

function recordingLogger() {
  const lines: Array<{ level: string; msg: string; data?: Record<string, unknown> }> = [];
  const log: Logger = {
    info: (msg, data) => lines.push({ level: 'info', msg, data }),
    warn: (msg, data) => lines.push({ level: 'warn', msg, data }),
    error: (msg, data) => lines.push({ level: 'error', msg, data }),
  };
  return { log, lines };
}

describe('遊戲套件載入（ADR-0005）', () => {
  it('只載入合格的套件，其他的跳過並記錄原因（D-PLAT-30）', async () => {
    const dir = tmp();
    writePackage({ dir, name: 'toy' });
    writePackage({ dir, name: 'future', manifest: { id: 'future', format: SDK_VERSION + 1 } });
    writePackage({ dir, name: 'renamed' }); // 目錄名稱與 id 不符
    writePackage({ dir, name: 'nomodules', manifest: { id: 'nomodules' }, server: 'export default {};' });
    writePackage({ dir, name: 'noclient', manifest: { id: 'noclient' }, clientFiles: [] });
    writePackage({ dir, name: 'escape', manifest: { id: 'escape', server: '../../evil.js' } });
    mkdirSync(join(dir, 'empty'));
    mkdirSync(join(dir, '.cache'));
    writeFileSync(join(dir, 'README.txt'), 'not a game');

    const { log, lines } = recordingLogger();
    const games = await loadGames({ gamesDir: dir, production: true }, log);
    expect(games.map((g) => g.id)).toEqual(['toy']);
    expect(games[0]).toMatchObject({ version: '1.2.3', reservedNames: ['玩具'], client: { script: 'client-abc.js', styles: ['client-abc.css'] } });

    const skipped = Object.fromEntries(
      lines.filter((l) => l.msg === 'game package skipped').map((l) => [String(l.data?.dir).split(/[\\/]/).pop(), String(l.data?.error)]),
    );
    expect(Object.keys(skipped).sort()).toEqual(['empty', 'escape', 'future', 'noclient', 'nomodules', 'renamed']);
    expect(skipped.future).toMatch(/unsupported package format/);
    expect(skipped.renamed).toMatch(/does not match game id/);
    expect(skipped.nomodules).toMatch(/modules/);
    expect(skipped.noclient).toMatch(/client file is missing/);
    expect(skipped.escape).toMatch(/invalid manifest/);
    expect(skipped.empty).toMatch(/manifest.json is missing/);
  });

  it('依載入順序註冊，同一款遊戲的最後一個版本給新對局用', async () => {
    const dir = tmp();
    writePackage({ dir, name: 'toy' });
    const [toy] = await loadGames({ gamesDir: dir, production: true }, silentLogger);
    const v1 = toy!.entry.modules[0]!;
    const v2 = { ...v1, module: { ...v1.module, rulesVersion: '2' } };
    const registry = buildRegistry([{ ...toy!, entry: { modules: [v1, v2] } }]);
    expect(registry.current('toy')?.module.rulesVersion).toBe('2');
    // 舊版本留著給進行中的對局與重播（GAME_MODULE §8）
    expect(registry.get('toy', '1')?.module.rulesVersion).toBe('1');
  });

  it('production 沒有 GAMES_DIR 就以零款遊戲啟動；開發模式用 workspace 的遊戲', async () => {
    const { log, lines } = recordingLogger();
    expect(await loadGames({ production: true }, log)).toEqual([]);
    expect(lines.some((l) => l.level === 'warn' && /GAMES_DIR/.test(l.msg))).toBe(true);
    const dev = await loadGames({ production: false }, silentLogger);
    expect(dev.map((g) => g.id)).toEqual(['fogport']);
    expect(dev[0]!.client).toBeNull();
    expect(await loadGames({ gamesDir: join(tmp(), 'missing'), production: true }, silentLogger)).toEqual([]);
  });

  it('入口形狀檢查：bots 與模組的 id 必須一致', () => {
    const ok = { modules: [{ module: { id: 'toy', rulesVersion: '1', rulesets: [{}], commandSchema: { safeParse() {} }, ...fns() }, bots: { gameId: 'toy', policies: {} } }] };
    expect(() => checkServerEntry(ok, 'toy')).not.toThrow();
    expect(() => checkServerEntry({ modules: [{ ...ok.modules[0], bots: { gameId: 'other', policies: {} } }] }, 'toy')).toThrow(/bots.gameId/);
    expect(() => checkServerEntry({ modules: [{ ...ok.modules[0], module: { ...ok.modules[0]!.module, apply: 1 } }] }, 'toy')).toThrow(/apply/);
    expect(() => checkServerEntry(undefined, 'toy')).toThrow();
  });
});

function fns() {
  const f = () => null;
  return { setup: f, pending: f, apply: f, view: f, redact: f, legal: f, onTimeout: f, outcome: f };
}

describe('平台提供遊戲套件（D-PLAT-32、D-PLAT-34）', () => {
  it('注入遊戲清單、提供前端檔案、不公開伺服器入口、套用保留暱稱', async () => {
    const games = tmp();
    writePackage({ dir: games, name: 'toy' });
    const web = tmp();
    mkdirSync(join(web, 'assets'));
    writeFileSync(join(web, 'index.html'), '<!doctype html><html><head><title>t</title></head><body></body></html>');

    const config = loadConfig({ NODE_ENV: 'test', DATABASE_URL: 'sqlite::memory:', PUBLIC_ORIGIN: ORIGIN, BOT_WORKERS: '0', WEB_DIST: web, GAMES_DIR: games });
    const server = await createFogportServer({ config, log: silentLogger, mailer: null });
    servers.push(server);
    const base = `http://127.0.0.1:${await server.listen(0, '127.0.0.1')}`;

    for (const path of ['/', '/index.html', '/u/someone']) {
      const html = await (await fetch(base + path)).text();
      const json = html.match(/<script type="application\/json" id="platform-games">(.*?)<\/script>/)?.[1];
      expect(JSON.parse(json!)).toEqual([{ id: 'toy', version: '1.2.3', script: '/games/toy/client-abc.js', styles: ['/games/toy/client-abc.css'] }]);
      expect(html).toContain('<link rel="modulepreload" href="/games/toy/client-abc.js">');
      expect(html).toContain('<link rel="stylesheet" href="/games/toy/client-abc.css"></head>');
    }

    const js = await fetch(`${base}/games/toy/client-abc.js`);
    expect(js.status).toBe(200);
    expect(js.headers.get('content-type')).toMatch(/javascript/);
    expect(js.headers.get('cache-control')).toContain('immutable');
    // 伺服器入口與 manifest 不對外；找不到的檔案回 404，不回 index.html
    expect((await fetch(`${base}/games/toy/server-abc.js`)).status).toBe(404);
    expect((await fetch(`${base}/games/toy/manifest.json`)).status).toBe(404);
    expect((await fetch(`${base}/games/toy/missing.js`)).status).toBe(404);
    expect((await fetch(`${base}/games/other/client-abc.js`)).status).toBe(404);

    const cfg = (await (await fetch(`${base}/api/config`)).json()) as { games: Array<{ id: string }> };
    expect(cfg.games.map((g) => g.id)).toEqual(['toy']);

    // 遊戲提供的保留暱稱（D-PLAT-34）
    const s = await fetch(`${base}/api/session`, { method: 'POST', headers: { origin: ORIGIN } });
    const cookie = s.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    const rename = (name: string) =>
      fetch(`${base}/api/me`, { method: 'PATCH', headers: { origin: ORIGIN, cookie, 'content-type': 'application/json' }, body: JSON.stringify({ name }) });
    const bad = await rename('玩具');
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toBe('nickname-reserved');
    expect((await rename('霧港偵探')).status).toBe(200);
  });
});
