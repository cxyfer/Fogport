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
 * - arrive：情報傳到候選者面前（兩個規則組都有）
 * - recv：接收宣告之後（回應點②）
 * - back：情報傳回傳出者時（只有輕快規則組）
 * - preXmit：進入傳遞階段、選牌之前（只有輕快規則組；委託）
 */
export type Point = 'card' | 'xmit' | 'arrive' | 'recv' | 'back' | 'preXmit';

/** 牌的使用時機單位：main＝自己回合的出牌階段，其餘為回應點 */
export type TimingSlot = 'main' | Point;

/** 一張牌可使用的所有時機（聯集），例如焚毀＝出牌階段加所有回應點 */
export type Timing = TimingSlot[];

/** own＝只限自己的回合、other＝只限他人的回合、any＝不限 */
export type TurnScope = 'own' | 'other' | 'any';

export type ActionId =
  // 兩個規則組共有
  | 'void'
  | 'peek'
  | 'intercept'
  | 'consign'
  | 'lock'
  | 'swap'
  | 'burn'
  | 'resupply'
  | 'probe'
  // 輕快獨有
  | 'cancelRecv'
  | 'divert'
  | 'dossier'
  | 'rummage'
  | 'commission'
  | 'notice'
  // 經典獨有
  | 'skip'
  | 'wager'
  | 'rebalance'
  | 'fog';

/** 探口風、布告牌上每種身分對應的動作（暫代動作只有這兩種） */
export type IdentityAction = 'draw2' | 'discard1';

export interface IdentityTable {
  byFaction: Record<Faction, IdentityAction>;
  /** 待核對的暫代值 */
  provisional: boolean;
}

export interface IntelSpec {
  /** 複合情報有兩個類別（輕快：青＋琥；經典：青＋偽、琥＋偽） */
  classes: IntelClass[];
  /** 傳遞方式；anyMode 為 true 時只是預設值 */
  mode: Mode;
  /** 傳出者可自由選擇傳遞方式（抄檢當情報時） */
  anyMode: boolean;
  /** 暗傳、明傳的印刷方向；專遞不使用 */
  dir: Dir;
  markers: Marker[];
}

export interface CardDef {
  /** 全域唯一 token，例如 'c007' */
  token: string;
  action: ActionId;
  intel: IntelSpec;
  /** 只有探口風與布告有 */
  identityTable?: IdentityTable;
}

/** 某規則組中一種功能牌的規格 */
export interface ActionSpec {
  action: ActionId;
  timing: Timing;
  turn: TurnScope;
  /** 只能回應他人的牌或情報 */
  othersOnly: boolean;
  /** 只能回應這些牌（沒有＝任何牌） */
  respondsTo?: ActionId[];
  count: number;
  /** 玩家因第 3 張偽報出局的瞬間不能使用（經典焚毀） */
  exceptElimination?: boolean;
  /** 哪些欄位是待核對的暫代值 */
  provisional: { count: boolean; timing: boolean };
}

// ───────────── 人物 ─────────────

export const CHARACTER_IDS = [
  'c01', 'c02', 'c03', 'c04', 'c05', 'c06', 'c07', 'c08', 'c09', 'c10', 'c11', 'c12', 'c13',
  'c14', 'c15', 'c16', 'c17', 'c18', 'c19', 'c20', 'c21', 'c22', 'c23', 'c24', 'c25',
] as const;
export type CharacterId = (typeof CHARACTER_IDS)[number];

/** both＝視為男性也視為女性 */
export type Gender = 'male' | 'female' | 'both';

/** 輕快的人物：state＝有隱／顯兩態，fixed＝兩個技能都在翻開時生效 */
export type BriskForm = 'state' | 'fixed';

/**
 * 技能觸發事件（掛在事件上的觸發技與修改技使用）。
 * 回應窗口內的主動技能不用事件，改用 SkillDef.timing。
 */
export type TriggerId =
  /** 開局：身分與人物都已分配 */
  | 'gameStart'
  /** 回合開始，抽牌之前 */
  | 'turnStart'
  /** 抽牌階段（可修改抽牌張數與方式） */
  | 'drawStep'
  /** 回合結束（棄牌之後） */
  | 'turnEnd'
  /** 有人打出功能牌（配合 actor 與 cards） */
  | 'cardPlayed'
  /** 有人被他人的牌指定為目標（配合 cards） */
  | 'cardTargeted'
  /** 有人的牌被作廢 */
  | 'cardVoided'
  /** 傳出宣告（傳出者選好情報之後） */
  | 'xmitDeclared'
  /** 情報經由傳遞（含直接收下）進入某人情報區 */
  | 'intelAccepted'
  /** 情報以任何方式進入某人情報區（傳遞、被放置、被拿取） */
  | 'intelGained'
  /** 偽報以任何方式進入某人情報區 */
  | 'forgeryGained'
  /** 有情報被焚毀 */
  | 'intelBurned'
  /** 有人棄牌 */
  | 'discarded'
  /** 有人手牌變成 0 張 */
  | 'handEmpty'
  /** 有人即將因偽報出局，還沒公開身分（救援、優先序、換身分在此詢問） */
  | 'eliminationPending'
  /** 有人出局，身分已公開（出局觸發技在此詢問） */
  | 'eliminated'
  /** 探口風的效果讓對象抽牌或棄牌 */
  | 'probeEffect'
  /** 有人宣告勝利 */
  | 'victoryDeclared';

/** 技能主動回應窗口的時機單位：回應點之外，還有回合內的幾個時間窗 */
export type SkillSlot =
  | Point
  /** 自己回合開始，抽牌之前 */
  | 'turnStart'
  /** 抽牌之後、出牌階段之前 */
  | 'mainStart'
  /** 出牌階段 */
  | 'main'
  /** 回合結束 */
  | 'turnEnd'
  /** 沒有指定窗口：任何能行動的時刻（再由 turn 限制回合） */
  | 'anyTime';
export type SkillTiming = SkillSlot[];

/** 事件的主體：self＝由自己做出或發生在自己身上（例如自己被指定為目標）、other＝他人、any＝任何人（含自己） */
export type Actor = 'self' | 'other' | 'any';

/** 事件限定的情報種類 */
export type IntelFilter = 'real' | 'forgery';

/**
 * 技能效果的中性功能名。行為相同的技能共用同一個 effect（例如兩個角色的同款技能）。
 * 每個 effect 的語意以 ORIGINAL_MAP.md §5 該技能列的效果欄為準，內容套件只提供資料。
 */
export type SkillEffect =
  // 輕快
  | 'intelAsCard'
  | 'probeShield'
  | 'raidHandsReturn'
  | 'swapRealIntelAtRecv'
  | 'reloadByDiscard'
  | 'snipeOneIntel'
  | 'counterBurnAtRecv'
  | 'takeOverRecv'
  | 'pickDiscardAsIntel'
  | 'sacrificeBottomIntel'
  | 'ambushHandSteal'
  | 'forgeryOnRealAccept'
  | 'rummageReach'
  | 'dyingHandIntel'
  | 'drawOnVoidPeek'
  | 'quickPeekIntel'
  | 'bloodBurst'
  | 'witherEachTurn'
  | 'drawFourOrEndDraw'
  | 'takeForgeryInstead'
  | 'drawWhenTargeted'
  | 'exposeAndHandoff'
  | 'reorderDeckTop'
  | 'plantDiscardForgery'
  | 'revealBurnForgery'
  | 'redrawExtraSend'
  | 'rivalForgeryDraw'
  | 'declareGiveOrTake'
  | 'drawBonusWhenLow'
  | 'forfeitForgeriesForIntel'
  | 'outOfTurnLockRummage'
  | 'drawGiveOnAccepted'
  | 'salvageBurned'
  | 'interrogateProbe'
  | 'pilferOnUse'
  | 'shuffleHatIntel'
  | 'borrowSkill'
  | 'bribeForIntel'
  | 'employerBond'
  | 'assassinForgery'
  | 'deadlyRummage'
  | 'secretMission'
  | 'peekSwapDeckTop'
  | 'forcedSendCommission'
  | 'scavengeDiscard'
  | 'declareIdentityGuess'
  | 'tacticalDraw'
  | 'drawThreeReturnOne'
  | 'colorTax'
  // 輕快與經典共用
  | 'refillWhenEmpty'
  | 'drawTwoReturnOne'
  | 'flipDrawWhenTargeted'
  // 經典
  | 'probeBluff'
  | 'legacyIntel'
  | 'selfForgeryDraw'
  | 'coverAndMutualPeek'
  | 'revealBothIdentities'
  | 'snipeThreeIntel'
  | 'snipeAnyIntel'
  | 'asIntercept'
  | 'counterInterceptSwap'
  | 'pickOffColorAfterIntercept'
  | 'drawSixReturnTwo'
  | 'forgeryScatter'
  | 'unrespondableCards'
  | 'returnIntelToDeck'
  | 'plantForgeriesOnOut'
  | 'forceLockOther'
  | 'voidAnyCard'
  | 'coverOnAccept'
  | 'seizeVoid'
  | 'quickPeekDraw'
  | 'coverOnVoidPeek'
  | 'shieldSentIntel'
  | 'bloodRose'
  | 'kissForgeryCourier'
  | 'pullHandsGiveDraw'
  | 'lastGambit'
  | 'deepLook'
  | 'lockAnyoneAtStart'
  | 'drawFourGiveOne'
  | 'forgeryAsCourier'
  | 'plantForgeryOnAccept'
  | 'drawOnGain'
  | 'punishProbeEffect'
  | 'forgeryAsLock'
  | 'lootOnForgery'
  | 'reverseRealIntel'
  | 'drawThreeReturnOneOnForgery'
  | 'rescueFemale'
  | 'inheritMaleHand'
  | 'drawTwoPlantOne'
  | 'heroicOrder'
  | 'lockOutOfTurn'
  | 'lockDrawGive'
  | 'winWithFemale'
  | 'courierAsLock'
  | 'probeStealCard'
  | 'lootEliminated'
  | 'stripHandOnProbe'
  | 'snatchOnForgery'
  | 'peekAndTakeOnForgery'
  | 'reclaimRealIntel'
  | 'bothGenders'
  | 'bribeHandsTakeIntel'
  | 'sellRealIntels'
  | 'comboOnForgery'
  | 'sealedAsLock'
  | 'anyCardAsLock'
  | 'succeedIdentity'
  | 'intelAsAnyCard'
  | 'swapWithDeckTop'
  | 'deepDeckLook'
  | 'exposeSealedDraw'
  | 'previewProbe'
  | 'plantIntelOnForgery'
  | 'coverAsSkip'
  | 'forgeryImmunityTurn'
  | 'drawThree'
  | 'burnThreeForgeries'
  | 'dumpForgeryOnMale';

/**
 * active＝玩家自己宣告發動（在 timing 指定的時機）
 * trigger＝掛在事件上（triggers），事件發生時詢問或自動執行
 * modifier＝常駐的規則修改（triggers 可為空，表示沒有特定事件）
 * 經典的「限定」不是獨立的 kind，用 limited 旗標表示。
 */
export type SkillKind = 'active' | 'trigger' | 'modifier';

/**
 * 輕快的狀態標籤（來自技能表的隱／顯／固定）：
 * - covert（隱）：人物翻開時可用，發動後蓋起
 * - overt（顯）：人物蓋著時可用，發動後翻開
 * - fixed：沒有狀態切換，人物翻開時一直有效
 * 注意：ORIGINAL_MAP §5.1 的說明列寫反了，這裡依各技能效果欄的「蓋起／翻開」為準，
 * requires 欄位就是這個解讀的結果，待確認。
 */
export type BriskState = 'covert' | 'overt' | 'fixed';

interface SkillBase {
  /** 'c03.b1'（輕快）或 'c03.k1'（經典） */
  id: string;
  character: CharacterId;
  kind: SkillKind;
  effect: SkillEffect;
  /** 發動後是否放上結算堆疊讓他人回應 */
  respondable: boolean;
  /** active：可宣告的時機（回應點與回合時間窗的聯集） */
  timing: SkillTiming;
  /** trigger、modifier：掛上的事件 */
  triggers: TriggerId[];
  /** 技能能用或能觸發的回合限制 */
  turn: TurnScope;
  /** 事件或回應對象的主體 */
  actor: Actor;
  /** 事件限定的牌種 */
  cards?: ActionId[];
  /** 事件限定的情報種類 */
  intel?: IntelFilter;
  /** 事件限定為「你傳出的情報」 */
  sentBySelf?: boolean;
  /** 觸發時必須執行，不能選擇不發動 */
  forced: boolean;
  /** 主動技能的使用次數；省略＝每回合一次 */
  uses?: SkillUses;
  /** 待核對的暫代值 */
  provisional?: boolean;
}

/** 主動技能的使用次數（D-RULE-12 資料驅動） */
export interface SkillUses {
  /** 每回合次數；null＝不限 */
  perTurn: number | null;
  /** 同一個時間點內不可重複（一回合可多次但同一時間點不可重複） */
  perPoint?: boolean;
}

export interface BriskSkill extends SkillBase {
  ruleset: 'brisk';
  state: BriskState;
  /** 使用時人物必須處於的狀態 */
  requires: 'open' | 'covered';
}

export interface ClassicSkill extends SkillBase {
  ruleset: 'classic';
  /** 使用時人物必須處於的狀態：蓋著（●）或翻開（○、◎） */
  requires: 'covered' | 'open';
  /** 限定（◎）：整局只能用一次 */
  limited: boolean;
}

export type SkillDef = BriskSkill | ClassicSkill;

// ───────────── 暗線使命 ─────────────

/** 情報區計數的情報種類：real＝青報或琥報（含複合） */
export type CountFilter = 'any' | 'real' | 'tide' | 'amber';

/** 手牌計數的條件：any＝任意；顏色＝該類別的牌；action＝該功能牌 */
export type HandFilter = 'any' | IntelClass | { action: ActionId };

/** 被擊殺者的條件 */
export type VictimFilter = 'any' | 'withoutRealIntel' | 'withRealIntel' | 'withRealIntel3' | 'nonDrifter';

export type MissionSpec =
  /** 情報區的 filter 類情報至少 min 張、至多 max 張 */
  | { type: 'intelCount'; filter: CountFilter; min: number; max?: number }
  /** 手牌中符合 filter 的至少 min 張 */
  | { type: 'handCount'; filter: HandFilter; min: number }
  /** 手牌集齊青色與琥色各 N 張 */
  | { type: 'handSet'; tide: number; amber: number }
  /** 自己出局時，手牌中符合 filter 的至少 min 張 */
  | { type: 'handCountOnOut'; filter: HandFilter; min: number }
  /** 每一個列出的組織都至少有一名成員出局 */
  | { type: 'campsEliminated'; factions: Array<'tide' | 'amber'> }
  /** 任一個組織全員出局 */
  | { type: 'campWiped' }
  /** 有玩家出局（至少 min 名）；byYou＝你親手造成；rank＝限定為第二位之後出局者；viaSkill＝限定由某技能造成 */
  | { type: 'eliminations'; victim: VictimFilter; min: number; byYou: boolean; rank?: 'secondOrLater'; viaSkill?: string }
  /** 自己出局的順序 */
  | { type: 'selfOutOrder'; rank: 'first' | 'secondOrLater' }
  /** 該性別的玩家宣告勝利（可加上自己偽報上限）；沒有該性別的玩家時，改為自己獨活 */
  | { type: 'genderWins'; gender: 'male' | 'female'; maxForgery?: number; fallback: 'soleSurvivor' }
  /** 有人宣告勝利時無人出局，則你勝利並使其宣告失敗 */
  | { type: 'winDenied' }
  /** 無人出局 */
  | { type: 'noEliminations' }
  /** 引用另一位人物的任務（排除 excludes 列出的人物） */
  | { type: 'borrowed'; excludes: CharacterId[] }
  | { type: 'all'; of: MissionSpec[] }
  | { type: 'any'; of: MissionSpec[] };

export interface MissionDef {
  /** 'c01.brisk'、'c01.classic' */
  id: string;
  spec: MissionSpec;
  /** 待核對的暫代值 */
  provisional: boolean;
  /** 被救援（出局被撤銷）時，任務視為不成立 */
  rescueInvalidates?: boolean;
}

export interface CharacterDef {
  /** 'c01'–'c25'，兩個規則組共用 */
  id: CharacterId;
  gender: Gender;
  /** 經典：開局蓋著（c01–c10） */
  classicHidden: boolean;
  /** 輕快：有隱／顯兩態，或固定翻開 */
  briskForm: BriskForm;
  /** briskForm 本身是待核對的暫代值 */
  briskFormProvisional: boolean;
  /** 情報區達這個張數時輸掉遊戲（不算出局、不觸發出局技能）；只有 c19 有 */
  loseAtIntel?: number;
  skills: { brisk: BriskSkill[]; classic: ClassicSkill[] };
  /** classic 為 null＝沒有任務（只能靠最後存活獲勝） */
  missions: { brisk: MissionDef; classic: MissionDef | null };
}

/** 待核對項目（暫代值）的列舉，只含我方 id，不含任何原版名稱 */
export interface ProvisionalItem {
  area: 'deck' | 'actionCount' | 'actionTiming' | 'marker' | 'identityTable' | 'mission' | 'character';
  ruleset: RulesetKey;
  /** 牌種 id、人物 id、任務 id 或牌庫名 */
  id: string;
  /** 白話說明 */
  note: string;
}
