/**
 * 全電腦對局模擬（PRD §6：兩套規則組各 10,000 局，不卡死、沒有非法狀態）。
 *
 * 用法：pnpm sim -- --games 10000 --rulesets brisk,classic --levels mix --out docs/reports/sim.md
 *   --games N           每套規則組的局數（預設 1000）
 *   --rulesets a,b      brisk、classic（預設兩者）
 *   --levels L          easy | normal | mix（每個座位隨機初級或中級，預設 mix）
 *   --workers N         worker 數（預設 CPU 數 − 1）
 *   --replay-every N    每 N 局做一次重播比對（預設 20）
 *   --redaction-every N 每 N 局開啟逐步隱藏資訊檢查（預設 50）
 *   --out PATH          輸出 Markdown 報告
 */
import { writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { PARAMS } from '@fogport/rules';
import type { BotLevel } from '@platform/game-sdk';
import { runMatch, type SimResult } from '../src/sim';

interface Job {
  rulesetId: string;
  seatCount: number;
  levels: BotLevel[];
  seed: number;
  verifyReplay: boolean;
  redactionEvery: number;
}


function arg(name: string, def: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1]! : def;
}

function quantile(xs: number[], q: number): number {
  const s = xs.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? 0;
}

const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : '—');

async function main() {
  const games = Number(arg('games', '1000'));
  const rulesets = arg('rulesets', 'brisk,classic').split(',') as Array<'brisk' | 'classic'>;
  const levelMode = arg('levels', 'mix');
  const workers = Number(arg('workers', String(Math.max(1, availableParallelism() - 1))));
  const replayEvery = Number(arg('replay-every', '20'));
  const redactionEvery = Number(arg('redaction-every', '50'));
  const out = arg('out', '');

  const jobs: Job[] = [];
  for (const key of rulesets) {
    const p = PARAMS[key];
    for (let g = 0; g < games; g++) {
      const seatCount = p.seats.min + (g % (p.seats.max - p.seats.min + 1));
      const seed = (key === 'brisk' ? 1_000_000 : 2_000_000) + g;
      const levels: BotLevel[] = Array.from({ length: seatCount }, (_, k) =>
        levelMode === 'mix' ? (((seed * 31 + k * 17) >>> 3) % 2 ? 'normal' : 'easy') : (levelMode as BotLevel),
      );
      jobs.push({
        rulesetId: p.id,
        seatCount,
        levels,
        seed,
        verifyReplay: replayEvery > 0 && g % replayEvery === 0,
        redactionEvery: redactionEvery > 0 && g % redactionEvery === 0 ? 1 : 0,
      });
    }
  }

  const t0 = performance.now();
  const results: SimResult[] = [];
  let next = 0;
  let lastLog = 0;
  // 動態派工：worker 每做完一局就拿下一局，避免重局集中在同一個 worker
  await Promise.all(
    Array.from(
      { length: workers },
      () =>
        new Promise<void>((resolve, reject) => {
          const w = new Worker(new URL(import.meta.url), { workerData: null });
          const feed = () => {
            if (next >= jobs.length) {
              void w.terminate();
              resolve();
              return;
            }
            w.postMessage(jobs[next++]);
          };
          w.on('message', (m: SimResult | 'ready') => {
            if (m !== 'ready') {
              results.push(m);
              if (performance.now() - lastLog > 10_000) {
                lastLog = performance.now();
                console.log(`${results.length}/${jobs.length} games, ${((performance.now() - t0) / 1000).toFixed(0)}s`);
              }
            }
            feed();
          });
          w.on('error', reject);
        }),
    ),
  );
  const wall = (performance.now() - t0) / 1000;

  const lines: string[] = [];
  const say = (s = '') => lines.push(s);
  say('# 全電腦對局模擬報告');
  say();
  say(`- 產生方式：\`pnpm sim -- --games ${games} --rulesets ${rulesets.join(',')} --levels ${levelMode}\``);
  say(`- 規則版本：fogport rulesVersion 1；牌庫與人物見 \`docs/games/fogport/CONTENT.md\``);
  say(`- 電腦等級：${levelMode === 'mix' ? '每個座位隨機初級或中級' : levelMode}`);
  say(`- 每 ${replayEvery} 局以 seed＋指令日誌重播比對 state hash；每 ${redactionEvery} 局逐步檢查所有 viewer 的隱藏資訊`);
  say(`- 執行：${workers} 個 worker，耗時 ${wall.toFixed(0)} 秒`);
  say();

  let allFailures = 0;
  for (const key of rulesets) {
    const rs = results.filter((r) => r.rulesetId === PARAMS[key].id);
    const fails = rs.filter((r) => r.failures.length);
    allFailures += fails.length;
    say(`## ${key === 'brisk' ? '輕快' : '經典'}（${PARAMS[key].id}）`);
    say();
    say(`| 項目 | 數值 |`);
    say(`|---|---|`);
    say(`| 對局數 | ${rs.length} |`);
    say(`| 有問題的對局（卡死、非法指令、洩漏、重播不一致） | **${fails.length}** |`);
    say(`| 重播比對局數 | ${rs.length ? Math.ceil(rs.length / replayEvery) : 0} |`);
    const steps = rs.map((r) => r.steps);
    const turns = rs.map((r) => r.turns);
    say(`| 指令數（中位數／p95／最大） | ${quantile(steps, 0.5)} ／ ${quantile(steps, 0.95)} ／ ${Math.max(...steps)} |`);
    say(`| 回合數（中位數／p95／最大） | ${quantile(turns, 0.5)} ／ ${quantile(turns, 0.95)} ／ ${Math.max(...turns)}（上限 ${PARAMS[key].turnCap}） |`);
    say(`| 每局耗時（平均） | ${(rs.reduce((s, r) => s + r.ms, 0) / rs.length).toFixed(1)} ms |`);
    say();
    const reasons: Record<string, number> = {};
    for (const r of rs) reasons[r.reason ?? 'none'] = (reasons[r.reason ?? 'none'] ?? 0) + 1;
    say('**結束原因**：' + Object.entries(reasons).map(([k, n]) => `${k} ${pct(n, rs.length)}`).join('、'));
    say();
    say('| 人數 | 局數 | 青潮會獲勝 | 琥珀社獲勝 | 游離者獲勝 | 和局 | 中位回合 |');
    say('|---|---|---|---|---|---|---|');
    for (let n = PARAMS[key].seats.min; n <= PARAMS[key].seats.max; n++) {
      const g = rs.filter((r) => r.seatCount === n);
      const won = (f: string) => g.filter((r) => r.seats.some((s) => s.faction === f && s.win)).length;
      const draws = g.filter((r) => r.reason === 'cap').length;
      say(`| ${n} | ${g.length} | ${pct(won('tide'), g.length)} | ${pct(won('amber'), g.length)} | ${pct(won('drifter'), g.length)} | ${pct(draws, g.length)} | ${quantile(g.map((r) => r.turns), 0.5)} |`);
    }
    say();
    if (levelMode === 'mix') {
      const seats = rs.flatMap((r) => r.seats);
      const rate = (lvl: string, f: (s: (typeof seats)[number]) => boolean) => {
        const xs = seats.filter((s) => s.level === lvl && f(s));
        return pct(xs.filter((s) => s.win).length, xs.length);
      };
      say('| 電腦等級 | 組織成員勝率 | 游離者勝率 |');
      say('|---|---|---|');
      for (const lvl of ['easy', 'normal']) say(`| ${lvl} | ${rate(lvl, (s) => s.faction !== 'drifter')} | ${rate(lvl, (s) => s.faction === 'drifter')} |`);
      say();
    }
    if (fails.length) {
      say('### 問題對局（前 20 筆）');
      say();
      for (const f of fails.slice(0, 20)) say(`- ${f.seatCount} 人 seed ${f.seed}：${f.failures.slice(0, 3).join('；')}`);
      say();
    }
  }
  say(allFailures ? `**結論：有 ${allFailures} 局出現問題，需要修正。**` : '**結論：所有對局都正常結束，沒有卡死、非法指令、隱藏資訊洩漏或重播不一致。**');
  const text = lines.join('\n') + '\n';
  if (out) {
    writeFileSync(out, text);
    console.log(`wrote ${out}`);
  } else {
    console.log(text);
  }
  if (allFailures) process.exitCode = 1;
}

if (!isMainThread) {
  parentPort!.on('message', (j: Job) => parentPort!.postMessage(runMatch({ ...j })));
  parentPort!.postMessage('ready');
} else {
  await main();
}
