export type RulesetKey = 'brisk' | 'classic';

/** tide＝青潮會（甲方）、amber＝琥珀社（乙方）、drifter＝游離者（獨立者） */
export type Faction = 'tide' | 'amber' | 'drifter';

/** tide＝青報、amber＝琥報、forgery＝偽報 */
export type IntelClass = 'tide' | 'amber' | 'forgery';

/** sealed＝暗傳、open＝明傳、courier＝專遞 */
export type Mode = 'sealed' | 'open' | 'courier';

/** cw＝依座位號遞增、ccw＝遞減 */
export type Dir = 'cw' | 'ccw';

/** redirect＝轉向、encrypted＝加密（只有輕快規則組有標記） */
export type Marker = 'redirect' | 'encrypted';

/**
 * 回應點：
 * - card：有牌或技能放上結算堆疊之後
 * - xmit：傳出宣告之後（回應點①）
 * - arrive：情報抵達候選者時（只有經典規則組）
 * - recv：接收宣告之後（回應點②）
 */
export type Point = 'card' | 'xmit' | 'arrive' | 'recv';

export type ActionId =
  | 'void'
  | 'dispatch'
  | 'countersign'
  | 'frisk'
  | 'burn'
  | 'periscope'
  | 'switch'
  | 'reroute'
  | 'blockade'
  | 'rush'
  | 'return'
  | 'intercept';

export interface IntelSpec {
  classes: IntelClass[];
  mode: Mode;
  /** 暗傳、明傳的印刷方向；專遞不使用 */
  dir: Dir;
  markers: Marker[];
}

export interface CardDef {
  /** 全域唯一 token，例如 'c07' */
  token: string;
  action: ActionId;
  intel: IntelSpec;
}

/** 'main'＝只能在自己回合的出牌階段使用；陣列＝可以回應的回應點 */
export type Timing = 'main' | Point[];

export type ActiveEffect =
  | 'peekXmit'
  | 'giveDraw'
  | 'skipSelf'
  | 'idPeek'
  | 'lookHand'
  | 'cleanse'
  | 'recall'
  | 'reverse'
  | 'discardVoid'
  | 'adjIntercept'
  | 'trade'
  | 'rush'
  | 'returnRecv'
  | 'blockOther'
  | 'broadcast'
  | 'draw'
  | 'steal'
  | 'burnPay';

export type PassiveEffect =
  | 'openDraw'
  | 'lowHand'
  | 'voidedDraw'
  | 'mourn'
  | 'freeDir'
  | 'forgeryDraw'
  | 'rejectDraw'
  | 'courierLock'
  | 'compoundDraw'
  | 'legacy';

export type MissionId =
  | 'mixed'
  | 'open3'
  | 'courier3'
  | 'senders4'
  | 'clean5'
  | 'hand7'
  | 'elimBy'
  | 'compound2'
  | 'balance'
  | 'outlast'
  | 'forgeryPair'
  | 'selfSend'
  | 'pairs';

export interface ActiveSkill {
  id: string;
  kind: 'active';
  effect: ActiveEffect;
  timing: Record<RulesetKey, Timing>;
  /** 輕快：covert＝蓋著時可用，發動後翻開；overt＝翻開時可用，發動後蓋回 */
  brisk: 'covert' | 'overt';
  /** 經典：整局限用一次 */
  classicLimited: boolean;
}

export interface PassiveSkill {
  id: string;
  kind: 'passive';
  effect: PassiveEffect;
}

export type SkillDef = ActiveSkill | PassiveSkill;

export interface CharacterDef {
  /** 全域唯一 token，例如 'h01' */
  id: string;
  skills: SkillDef[];
  mission: MissionId;
  /** 經典：開局蓋著 */
  classicHidden: boolean;
}
