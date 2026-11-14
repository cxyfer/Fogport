// 開發工具：找出 sampleWorld 前後 view 不同的欄位
// 用法：pnpm tsx games/fogport/rules/scripts/sample-diff.ts <rulesetId> [seed]
import { canonical, rngFromInt, seatViewer } from '@platform/game-sdk';
import { fuzz } from '@platform/game-sdk/testing';
import { fogport } from '../src/module';
import { sampleWorld } from '../src/sample';
import { view } from '../src/view';

// 找出 sampleWorld 前後 view 不同的第一個欄位
function diff(a: any, b: any, path = ''): string | null {
  if (canonical(a) === canonical(b)) return null;
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const d = diff(a[k], b[k], `${path}.${k}`);
      if (d) return d;
    }
  }
  return `${path}: ${JSON.stringify(a)?.slice(0, 200)} vs ${JSON.stringify(b)?.slice(0, 200)}`;
}
const r = rngFromInt(1);
const seen = new Map<string, number>();
fuzz(fogport, {
  games: 10, seed: Number(process.argv[3] ?? 2101), rulesetIds: [process.argv[2] ?? 'fogport/brisk@1'], seatCounts: [3, 4, 5, 6, 7],
  purity: false, determinism: false, serializable: false, legalSamples: 0, illegalSamples: 0,
  extraCheck: (s) => {
    for (let seat = 0; seat < s.n; seat++) {
      const v = view(s, seatViewer(seat));
      const w = sampleWorld(v, seat, r);
      const d = diff(v, view(w, seatViewer(seat)));
      if (d) { const k = d.split(':')[0]!.replace(/\.\d+/g, '.N'); if (!seen.has(k)) console.log(d); seen.set(k, (seen.get(k) ?? 0) + 1); }
    }
    return null;
  },
});
console.log([...seen.entries()]);
