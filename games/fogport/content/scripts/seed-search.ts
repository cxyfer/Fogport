import { buildDeck, deckScatterIssues } from '../src/cards';

// 搜尋讓牌庫情報面散開合理（deckScatterIssues 為空）的洗牌種子；找到的值寫回 cards.ts 的 shuffleSeed。
// 用法：pnpm --filter @fogport/content seed-search brisk|classic
const key = process.argv[2] as 'brisk' | 'classic';
const base = key === 'brisk' ? 0x5eed0b01 : 0x5eed0c01;
for (let s = base; s < base + 200000; s++) {
  if (deckScatterIssues(buildDeck(key, s), key).length === 0) {
    console.log(key, '0x' + s.toString(16));
    break;
  }
}
