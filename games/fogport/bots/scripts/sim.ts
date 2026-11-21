/**
 * 全電腦對局模擬（PRD §6：兩套規則組各 10,000 局，不卡死、沒有非法狀態）。
 *
 * 用法：pnpm sim -- --games 10000 --rulesets brisk,classic --levels mix --out docs/reports/sim.md
 *   --games N           每套規則組的局數（預設 1000）
 *   --rulesets a,b      brisk、classic（預設兩者）
 *   --levels L          easy | normal | mix（每個座位隨機初級或中級，預設 mix）
 *   --offset N          局序從 N 開始（預設 0；換一批 seed 做獨立驗證，例如 --offset 2400）
 *   --seats a,b         只跑這些人數（依序循環；預設各規則組的全部人數，種子仍是規則組起始值＋局序）
 *   --workers N         worker 數（預設 CPU 數 − 1）
 *   --replay-every N    每 N 局做一次重播比對（預設 20）
 *   --redaction-every N 每 N 局開啟逐步隱藏資訊檢查（預設 50）
 *   --out PATH          輸出 Markdown 報告
 *   --json PATH         另存每局原始結果（座位、人物、機密任務、勝負），方便進一步分析
 */
import { writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { PARAMS } from '@fogport/rules';
import type { BotLevel } from '@platform/game-sdk';
import { runMatch, type SimResult } from '../src/sim';
import {
  drifterWinBreakdown,
  missionStats,
  missionStatsByN,
  pct,
  renderDrifterWinBreakdown,
  renderMissionStats,
  renderSeatRates,
  seatRates,
} from '../src/stats';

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

async function main() {
  const games = Number(arg('games', '1000'));
  const rulesets = arg('rulesets', 'brisk,classic').split(',') as Array<'brisk' | 'classic'>;
  const levelMode = arg('levels', 'mix');
  const seatsArg = arg('seats', '');
  const offset = Number(arg('offset', '0'));
  const workers = Number(arg('workers', String(Math.max(1, availableParallelism() - 1))));
  const replayEvery = Number(arg('replay-every', '20'));
  const redactionEvery = Number(arg('redaction-every', '50'));
  const out = arg('out', '');
  const jsonOut = arg('json', '');

  const jobs: Job[] = [];
  for (const key of rulesets) {
    const p = PARAMS[key];
    for (let g = offset; g < offset + games; g++) {
      const only = seatsArg ? seatsArg.split(',').map(Number).filter((x) => x >= p.seats.min && x <= p.seats.max) : [];
      if (seatsArg && !only.length) continue;
      const seatCount = only.length ? only[g % only.length]! : p.seats.min + (g % (p.seats.max - p.seats.min + 1));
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
  // worker 的完成順序不固定：先依 (規則組, seed) 排序，統計裡平手的列序與 --json 輸出才穩定
  results.sort((a, b) => (a.rulesetId === b.rulesetId ? a.seed - b.seed : a.rulesetId < b.rulesetId ? -1 : 1));

  const lines: string[] = [];
  const say = (s = '') => lines.push(s);
  say('# 全電腦對局模擬報告');
  say();
  const flags = [`--games ${games}`, `--rulesets ${rulesets.join(',')}`, `--levels ${levelMode}`];
  if (offset) flags.push(`--offset ${offset}`);
  if (seatsArg) flags.push(`--seats ${seatsArg}`);
  say(`- 產生方式：\`pnpm sim -- ${flags.join(' ')}\``);
  say(`- 規則版本：fogport rulesVersion 2；牌庫與人物見 \`docs/games/fogport/CONTENT.md\``);
  say(`- 電腦等級：${levelMode === 'mix' ? '每個座位隨機初級或中級' : levelMode}`);
  say(
    `- 種子與人數：第 g 局（g 從 ${offset} 起算）的 seed＝輕快 1,000,000＋g／經典 2,000,000＋g；` +
      (seatsArg ? `人數依 --seats ${seatsArg} 循環（超出規則組人數範圍的略過）` : '人數依序循環') +
      '；mix 的座位等級由 seed 決定（同參數可逐局重現與比較）',
  );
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
    if (!rs.length) {
      say(`（沒有局數：--seats ${seatsArg || '（未指定）'} 沒有落在這個規則組的人數範圍 ${PARAMS[key].seats.min}–${PARAMS[key].seats.max} 內，略過）`);
      say();
      continue;
    }
    say(`| 項目 | 數值 |`);
    say(`|---|---|`);
    say(`| 對局數 | ${rs.length} |`);
    say(`| 有問題的對局（卡死、非法指令、洩漏、重播不一致） | **${fails.length}** |`);
    say(`| 重播比對局數 | ${jobs.filter((j) => j.rulesetId === PARAMS[key].id && j.verifyReplay).length} |`);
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
    say('### 各人數每座勝率');
    say();
    say('每座勝率＝該陣營座位中獲勝的比例（組織獲勝時全隊含已出局成員都算勝）；公平基準＝每個獨立勝負單位機會均等，兩個組織都在場時為 1/(d+2)（d＝游離者人數），輕快 3、4 人抽池可能只有一個組織，依實際分配逐座計。');
    say();
    for (const l of renderSeatRates(levelMode === 'mix' ? '全部座位（初級＋中級）' : `全部座位（${levelMode}）`, seatRates(rs))) say(l);
    if (levelMode === 'mix') {
      for (const lvl of ['normal', 'easy'] as const) {
        for (const l of renderSeatRates(`僅 ${lvl} 座位`, seatRates(rs, (s) => s.level === lvl))) say(l);
      }
    }
    say('### 各機密任務（游離者座位）');
    say();
    for (const l of renderDrifterWinBreakdown(drifterWinBreakdown(rs), PARAMS[key].drifterTrueWin !== null)) say(l);
    for (const l of renderMissionStats('全部游離者座位', missionStats(rs), missionStatsByN(rs))) say(l);
    if (levelMode === 'mix') {
      for (const l of renderMissionStats('僅 normal 游離者座位', missionStats(rs, (s) => s.level === 'normal'), missionStatsByN(rs, (s) => s.level === 'normal'))) say(l);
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
  if (jsonOut) {
    // results 已依 (規則組, seed) 排序，同參數的輸出可逐局比對
    writeFileSync(jsonOut, JSON.stringify(results));
    console.log(`wrote ${jsonOut}`);
  }
  if (allFailures) process.exitCode = 1;
}

if (!isMainThread) {
  parentPort!.on('message', (j: Job) => parentPort!.postMessage(runMatch({ ...j })));
  parentPort!.postMessage('ready');
} else {
  await main();
}
