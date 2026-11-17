import type { Faction } from './types';

const rep = (f: Faction, n: number): Faction[] => Array.from({ length: n }, () => f);

/**
 * 輕快（對應《風聲再臨》的人數表，D-RULE-22）：3、4 人從較大的身分池洗勻後每人一張，
 * 剩下的暗棄，人少時可能沒有隊友；5–7 人池的張數等於人數，等於固定分配。
 */
export const BRISK_POOLS: Record<number, Faction[]> = {
  3: [...rep('tide', 1), ...rep('amber', 1), ...rep('drifter', 2)],
  4: [...rep('tide', 2), ...rep('amber', 2), ...rep('drifter', 2)],
  5: [...rep('tide', 2), ...rep('amber', 2), ...rep('drifter', 1)],
  6: [...rep('tide', 2), ...rep('amber', 2), ...rep('drifter', 2)],
  7: [...rep('tide', 3), ...rep('amber', 3), ...rep('drifter', 1)],
};

/** 經典（對應《風聲：黑名單》的人數表，D-RULE-22）：每個人數固定分配，甲乙兩方人數相同，再加上獨立者 */
export const CLASSIC_TABLES: Record<number, Faction[]> = {
  4: [...rep('tide', 1), ...rep('amber', 1), ...rep('drifter', 2)],
  5: [...rep('tide', 2), ...rep('amber', 2), ...rep('drifter', 1)],
  6: [...rep('tide', 2), ...rep('amber', 2), ...rep('drifter', 2)],
  7: [...rep('tide', 3), ...rep('amber', 3), ...rep('drifter', 1)],
  8: [...rep('tide', 3), ...rep('amber', 3), ...rep('drifter', 2)],
  9: [...rep('tide', 3), ...rep('amber', 3), ...rep('drifter', 3)],
};
