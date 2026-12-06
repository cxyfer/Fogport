import { DECKS } from '../src/cards';
import type { RulesetKey } from '../src/types';

// 列印牌庫組成，用來檢查配比（CONTENT.md §3）
for (const key of Object.keys(DECKS) as RulesetKey[]) {
  const deck = DECKS[key];
  const by = (f: (c: (typeof deck)[number]) => string) => {
    const m: Record<string, number> = {};
    for (const c of deck) m[f(c)] = (m[f(c)] ?? 0) + 1;
    return m;
  };
  console.log(`== ${key} (${deck.length})`);
  console.log('action', by((c) => c.action));
  console.log('class', by((c) => c.intel.classes.join('+')));
  console.log('mode', by((c) => (c.intel.anyMode ? 'any' : c.intel.mode)));
  console.log('dir', by((c) => c.intel.dir));
  console.log('marker', by((c) => c.intel.markers.join('+') || '-'));
  console.log('mode×class', by((c) => `${c.intel.anyMode ? 'any' : c.intel.mode}/${c.intel.classes.join('+')}`));
  if (process.argv.includes('--list'))
    for (const c of deck)
      console.log(c.token, c.action, c.intel.classes.join('+'), c.intel.anyMode ? 'any' : c.intel.mode, c.intel.dir, c.intel.markers.join(','));
}
