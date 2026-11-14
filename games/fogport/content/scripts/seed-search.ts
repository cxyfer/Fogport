import { ACTION_IDS, buildDeck } from '../src/index';
const key = process.argv[2] as 'brisk' | 'classic';
function score(seed: number): boolean {
  const deck = buildDeck(key, seed);
  for (const a of ACTION_IDS) {
    const of = deck.filter((c) => c.action === a);
    const cls = new Set(of.map((c) => c.intel.classes.join('+')));
    const modes = new Set(of.map((c) => c.intel.mode));
    const forg = of.filter((c) => c.intel.classes.includes('forgery')).length;
    if (cls.size < Math.min(3, of.length)) return false;
    if (modes.size < Math.min(3, of.length - 1)) return false;
    // 每種行動上的偽報不超過一半再加一張
    if (forg * 2 > of.length + 1) return false;
  }
  return true;
}
const base = key === 'brisk' ? 0x5eed0001 : 0x5eed0002; // 搜尋起點；找到的值寫回 cards.ts 的 shuffleSeed
for (let s = base; s < base + 200000; s++) if (score(s)) { console.log(key, '0x' + s.toString(16)); break; }
