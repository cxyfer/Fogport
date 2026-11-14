// 開發工具：重現一場模擬對局，印出最後 N 個指令與當時的決策，用來找無限循環
// 用法：pnpm tsx games/fogport/bots/scripts/trace.ts <rulesetId> <seatCount> <seed> [levels=mix] [tail=40]
import { fogport, type FCmd } from '@fogport/rules';
import { canonical, makeRng, seatViewer, type BotLevel } from '@platform/game-sdk';
import { seedBytes } from '@platform/game-sdk/testing';
import { easy } from '../src/easy';
import { normal } from '../src/normal';

const [rulesetId, n, seedArg, levelMode = 'mix', tailArg = '40'] = process.argv.slice(2);
const seatCount = Number(n);
const seed = Number(seedArg);
const levels: BotLevel[] = Array.from({ length: seatCount }, (_, k) =>
  levelMode === 'mix' ? (((seed * 31 + k * 17) >>> 3) % 2 ? 'normal' : 'easy') : (levelMode as BotLevel),
);
const rng = makeRng({ s: [seed >>> 0, 0x9e3779b9, 0x243f6a88, (seed * 7) >>> 0] });
for (let i = 0; i < 8; i++) rng.u32();
let s = fogport.setup(rulesetId!, {}, seatCount, seedBytes(seed));
const trail: string[] = [];
for (let step = 0; step < 20000 && !s.end; step++) {
  const p = rng.pick(fogport.pending(s));
  const v = fogport.view(s, seatViewer(p.seat));
  const legal = fogport.legal(v, p.seat);
  const pol = levels[p.seat] === 'normal' ? normal : easy;
  const cmd: FCmd = pol.decide({ view: v, seat: p.seat, legal, budgetMs: 0, rng });
  trail.push(`#${step} t${s.turn} seat${p.seat} ${s.decision?.k}${s.decision?.k === 'window' ? `/${s.decision.point}` : ''} ${canonical(cmd)} xmit=${s.xmit ? `${s.xmit.mode}:${s.xmit.dir}:pos${s.xmit.pos}:cand${s.xmit.candidate}:skip${s.xmit.skip}:must${s.xmit.must}` : '-'} stack=${s.stack.length}`);
  if (trail.length > Number(tailArg)) trail.shift();
  const r = fogport.apply(s, p.seat, cmd);
  if (!r.ok) { console.log('rejected', r.code); break; }
  s = r.state;
}
console.log(trail.join('\n'));
console.log('end', s.end?.reason ?? 'none', 'turn', s.turn);
