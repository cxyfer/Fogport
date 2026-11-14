import type { Faction } from './types';

const rep = (f: Faction, n: number): Faction[] => Array.from({ length: n }, () => f);

/**
 * 輕快：從較大的身分池洗勻後每人一張，剩下的暗棄（RULES §9）。
 * 人少時可能沒有隊友。
 */
export const BRISK_POOLS: Record<number, Faction[]> = {
  3: [...rep('tide', 2), ...rep('amber', 2), ...rep('drifter', 1)],
  4: [...rep('tide', 2), ...rep('amber', 2), ...rep('drifter', 2)],
  5: [...rep('tide', 2), ...rep('amber', 2), ...rep('drifter', 2)],
  6: [...rep('tide', 3), ...rep('amber', 3), ...rep('drifter', 2)],
  7: [...rep('tide', 3), ...rep('amber', 3), ...rep('drifter', 2)],
};

/** 經典：每個人數有固定分配表，甲乙兩方人數相同，再加上獨立者（RULES §9） */
export const CLASSIC_TABLES: Record<number, Faction[]> = {
  4: [...rep('tide', 1), ...rep('amber', 1), ...rep('drifter', 2)],
  5: [...rep('tide', 2), ...rep('amber', 2), ...rep('drifter', 1)],
  6: [...rep('tide', 2), ...rep('amber', 2), ...rep('drifter', 2)],
  7: [...rep('tide', 3), ...rep('amber', 3), ...rep('drifter', 1)],
  8: [...rep('tide', 3), ...rep('amber', 3), ...rep('drifter', 2)],
  9: [...rep('tide', 4), ...rep('amber', 4), ...rep('drifter', 1)],
};
