// 開發工具：快速跑 fuzz 並印出步數與勝負分布；第 5 個參數給 heavy 則開啟全部檢查
// 用法：pnpm tsx games/fogport/rules/scripts/fuzz-debug.ts <rulesetId> [games] [seed] [heavy]
import { fuzz } from '@platform/game-sdk/testing';
import { fogport } from '../src/module';
const rulesetId = process.argv[2] ?? 'fogport/classic@1';
const games = Number(process.argv[3] ?? 20);
const seed = Number(process.argv[4] ?? 1);
const heavy = process.argv[5] === 'heavy';
const t0 = Date.now();
const rep = fuzz(fogport, { games, seed, rulesetIds: [rulesetId], seatCounts: [3,4,5,6,7,8,9], redactionEvery: heavy ? 1 : 0, legalSamples: heavy ? 1 : 0, illegalSamples: heavy ? 1 : 0, purity: heavy, determinism: heavy, serializable: heavy, maxSteps: 20000, stopOnFailure: true, capture: true });
const sc = rep.stepCounts.slice().sort((a,b)=>a-b);
const ms = Date.now()-t0;
console.log(rulesetId, 'games', rep.games, 'ms', ms, 'ms/step', (ms/rep.steps).toFixed(3), 'steps median', sc[sc.length>>1], 'max', sc[sc.length-1], JSON.stringify(rep.summaries));
const f = rep.failures[0];
if (f) console.log(f.invariant, f.detail);
