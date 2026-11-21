import type { RulesetKey } from '@fogport/content';

/** 兩套規則組的系統參數（RULES §7） */
export interface RulesetParams {
  key: RulesetKey;
  id: string;
  family: string;
  seats: { min: number; max: number };
  /** 人物選擇：抽 K 選 1 */
  pick: number;
  startHand: number;
  drawPerTurn: number;
  /** null＝無上限 */
  handLimit: number | null;
  /** 經典：傳遞後還能再出牌 */
  playAfterTransmit: boolean;
  /** 無牌可傳：draw＝從牌堆頂取一張傳出；knockout＝被淘汰 */
  emptyHand: 'draw' | 'knockout';
  /** 經典：效果有壓制關係（R-RESP-03） */
  precedence: boolean;
  /** 勝利與出局同時成立時：true＝勝利優先（輕快）；false＝先判出局（經典） */
  winFirst: boolean;
  /** 獨立者另一個勝利條件：真情報張數；null＝沒有 */
  drifterTrueWin: number | null;
  lastSurvivorWins: boolean;
  /** 情報標記（轉向、加密） */
  markers: boolean;
  /** 人物蓋牌：choose＝每人自選（輕快）；fixed＝依人物設定（經典） */
  characterHidden: 'choose' | 'fixed';
  /** 經典有限定技 */
  limitedSkills: boolean;
  /** 抵達時機：all＝全員窗口（經典）；candidate＝併進候選者的接收決策（輕快） */
  arrivalWindow: 'all' | 'candidate';
  /** 進入傳遞階段、選牌之前的回應點（K1，輕快：委託） */
  preXmitPoint: boolean;
  /** 出局者的情報區是否棄掉 */
  elimDiscardArea: boolean;
  /** 安全上限：超過這麼多回合判和局（D-RULE-09） */
  turnCap: number;
  /** 每回合出牌階段最多執行的動作數（出牌、技能、翻開），D-RULE-21 */
  mainActionCap: number;
}

export const PARAMS: Record<RulesetKey, RulesetParams> = {
  brisk: {
    key: 'brisk',
    id: 'fogport/brisk@1',
    family: 'fogport/brisk',
    seats: { min: 3, max: 7 },
    pick: 3,
    startHand: 2,
    drawPerTurn: 2,
    handLimit: 6,
    playAfterTransmit: false,
    emptyHand: 'draw',
    precedence: false,
    winFirst: true,
    drifterTrueWin: 6,
    lastSurvivorWins: true,
    markers: true,
    characterHidden: 'choose',
    limitedSkills: false,
    arrivalWindow: 'candidate',
    preXmitPoint: true,
    elimDiscardArea: false,
    turnCap: 150,
    mainActionCap: 8,
  },
  classic: {
    key: 'classic',
    id: 'fogport/classic@1',
    family: 'fogport/classic',
    seats: { min: 4, max: 9 },
    pick: 2,
    startHand: 3,
    drawPerTurn: 2,
    handLimit: null,
    playAfterTransmit: true,
    emptyHand: 'knockout',
    precedence: true,
    winFirst: false,
    drifterTrueWin: null,
    lastSurvivorWins: true,
    markers: false,
    characterHidden: 'fixed',
    limitedSkills: true,
    arrivalWindow: 'all',
    preXmitPoint: false,
    elimDiscardArea: true,
    turnCap: 150,
    mainActionCap: 8,
  },
};

export function paramsById(rulesetId: string): RulesetParams {
  const p = Object.values(PARAMS).find((x) => x.id === rulesetId);
  if (!p) throw new Error(`unknown ruleset ${rulesetId}`);
  return p;
}
