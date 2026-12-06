import type { ActionId, Dir, Faction, IntelClass, Mode, Point, RulesetKey } from '@fogport/content';
import type { Outcome, RngState, SeatId, Viewer } from '@platform/game-sdk';

export type Gender = 'male' | 'female';

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

/** 19 種牌效果（內容層的 ActionId） */
export type CardEffectId = ActionId;

// ─── 觸發點（引擎事件） ────────────────────────────────────

/** 核心在固定時點 emit 的事件；批次實作者只訂閱，不新增（新增走核心變更請求） */
export type TrigId =
  | 'gameStart'
  | 'turnStart'
  | 'drawPhase'
  | 'afterDraw'
  | 'turnEnd'
  | 'preXmit'
  | 'transmitted'
  | 'arrived'
  | 'backToSender'
  | 'receiving'
  | 'received'
  | 'gained'
  | 'cardUsed'
  | 'targeted'
  | 'cardResolved'
  | 'cardVoided'
  | 'burned'
  | 'discarded'
  | 'handEmpty'
  | 'probeAction'
  | 'beforeElim'
  | 'elimPreReveal'
  | 'eliminated'
  | 'winClaim';

/** 事件脈絡：所有欄位都只含公開資訊，會原樣放進 view（offer 的 trig） */
export interface TrigCtx {
  id: TrigId;
  /** 每次 emit 遞增；offer 與 pointUses 以此辨識「同一時間點」 */
  seq: number;
  /** 事件主體座位（回合玩家、收下者、被指定者、出局者……依事件而定，見 events.ts） */
  seat: SeatId | null;
  /** 造成者（親手） */
  by: SeatId | null;
  card: string | null;
  cards: string[];
  sender: SeatId | null;
  origin: SeatId | null;
  via: 'xmit' | 'direct' | 'place' | null;
  /** 堆疊項目 id */
  item: number | null;
  /** 牌效果或技能效果 id（cardUsed 等） */
  action: string | null;
  cls: IntelClass[];
  /** 出局順序、棄牌原因、抽牌／棄牌動作等補充（皆為公開值） */
  extra: Record<string, Json>;
  /** 面朝下使用的牌：知道 `card` 是哪張的座位；其他 viewer 的 view 依此遮蔽（B4 的殘留） */
  knownBy?: SeatId[];
}

export interface CauseRef {
  kind: 'intel' | 'card' | 'skill' | 'rule';
  seat: SeatId | null;
  id: string | null;
}

// ─── 牌與技能的一次使用 ─────────────────────────────────────

/** 牌與技能共用的「一次使用」：放上堆疊時包成 StackItem，不可回應時直接交給 resolve */
export interface Act {
  by: SeatId;
  src: 'card' | 'skill';
  /** CardEffectId 或 SkillEffect */
  effect: string;
  /** 實際打出的牌（替代用法時是被當成別的牌的那張） */
  card: string | null;
  /** 替代用法：把 card 當成哪種牌 */
  as: CardEffectId | null;
  from: 'hand' | 'area' | null;
  skill: string | null;
  targets: SeatId[];
  /** 指定的牌（焚毀的情報、要換的情報） */
  ref: string | null;
  /** 已支付的代價（公開時才放；D-RULE-11 的延後選擇不放這裡） */
  cards: string[];
  /** 效果自己的參數：宣言的顏色、選項…… */
  data: Record<string, Json>;
}

export interface StackItem extends Act {
  id: number;
  /** 作廢類：目標 item id（D-RULE-23：只能是最上層） */
  refItem: number | null;
  /** 綁定的傳遞；結算時 xmit.id 不同就結算失敗 */
  xmitId: number | null;
  voided: boolean;
  unvoidable: boolean;
  /** 面朝下使用的牌（CardImpl.hiddenPlay）：知道是哪張的座位；其他 viewer 看到的 card 是 null。省略＝公開 */
  knownBy?: SeatId[];
  /** 改寫牌效果（ModHooks.cardOverride）：結算時改用這個 fx 實作 key（'skill:<effect>' 或 'card:<effect>'） */
  override?: string;
}

// ─── 指令 ──────────────────────────────────────────────────

export type FCmd =
  | { t: 'pick'; character: string; faceUp: boolean }
  /** 打出功能牌：自己回合的出牌，或在回應窗口提交；as＝替代用法，from＝從情報區打出 */
  | { t: 'play'; card: string; as?: CardEffectId; from?: 'area'; targets?: SeatId[]; ref?: string; opt?: string }
  /** 發動技能；cards＝要支付的手牌；opt＝公開的選項（宣言的顏色等） */
  | { t: 'skill'; skill: string; targets?: SeatId[]; ref?: string; cards?: string[]; opt?: string }
  | { t: 'reveal' }
  | { t: 'end' }
  | { t: 'transmit'; card: string; dir?: Dir; target?: SeatId; mode?: Mode }
  | { t: 'accept' }
  | { t: 'reject' }
  | { t: 'pass' }
  | { t: 'discard'; card: string }
  /** choose 的回答：cards＝牌 token、seats＝座位號、option／color／faction＝選項字串；[] ＝完成 */
  | { t: 'choose'; pick: Array<string | number> };

// ─── 通用選擇 ──────────────────────────────────────────────

export type Question =
  | {
      q: 'cards';
      zone: 'hand' | 'area' | 'discard' | 'look' | 'xmit' | 'exile';
      owner: SeatId | null;
      options: string[];
      pickMin: number;
      pickMax: number;
      /** true＝選到下限後可用 [] 表示完成（一次選一張的迴圈） */
      done: boolean;
      label: string;
    }
  | { q: 'seats'; options: SeatId[]; pickMin: number; pickMax: number; label: string }
  | { q: 'option'; options: string[]; label: string }
  | { q: 'color'; options: IntelClass[]; label: string }
  | { q: 'faction'; options: Faction[]; label: string };

/** 非選擇者看到的 choose：只有種類與選項張數 */
export interface QuestionRedacted {
  q: Question['q'];
  label: string;
  count: number;
}

// ─── state ─────────────────────────────────────────────────

export interface IdentityCard {
  token: string;
  faction: Faction;
}

export interface AreaEntry {
  card: string;
  mode: Mode;
  /** 責任歸屬：把這張牌放進傳遞或情報區的人（R-ELIM-04、D-RULE-15） */
  origin: SeatId;
  /** 這次傳遞的傳出者；直接收下／放置時＝origin */
  sender: SeatId;
  /** xmit＝傳遞收下、direct＝直接收下（輕快）、place＝放到面前（經典） */
  via: 'xmit' | 'direct' | 'place';
  /** 造成這次放置的技能或牌 */
  cause: CauseRef | null;
  /** 放進情報區時的回合 */
  turn: number;
}

export interface PState {
  seat: SeatId;
  identity: IdentityCard;
  /** 換身分（c21.k2）的取得者：被移出遊戲的原本身分牌（沒有人看得到） */
  origIdentity: IdentityCard | null;
  /** 換身分（c21.k2）的出局者：身分牌被誰取走（公開）。identity 仍是自己原本那張，與取得者共用同一個 token */
  idTakenBy: SeatId | null;
  /** 除了本人以外，知道此人身分的座位。這件事本身是公開的 */
  idKnownBy: SeatId[];
  idRevealed: boolean;
  /** 輕快 c13.b1「身分只能翻開一次」 */
  idRevealUsed: boolean;
  options: string[];
  character: string | null;
  pickFaceUp: boolean | null;
  faceUp: boolean;
  /** 人物曾經公開翻開過，之後就算蓋回，所有人也都知道是誰 */
  charPublic: boolean;
  /** 平台傳入的玩家性別（公開，選填） */
  gender: Gender | null;
  hand: string[];
  area: AreaEntry[];
  alive: boolean;
  /** lost＝輸掉遊戲（c19 的固定規則），不算出局、不觸發出局技能、本人不會獲勝 */
  out: 'eliminated' | 'knocked-out' | 'lost' | null;
  /** 技能 id → 本回合已用次數；限定技整局次數在 gameUses */
  turnUses: Record<string, number>;
  gameUses: string[];
  /** 手牌歸零的事件已通知過（避免連續觸發）；內部簿記，不進 view */
  handEmptied: boolean;
  /** 本回合在哪些「時點 seq」用過（c20.b2：同一時間點不可重複） */
  pointUses: Array<{ skill: string; seq: number }>;
  rejectsThisTurn: number;
  /** 仇敵／雇主（c14.b1、c20.b1）：公開 */
  bond: { kind: 'nemesis' | 'employer'; seat: SeatId } | null;
  /** 技能暫借（c19.b1）：借入的技能與出借者；回合結束清除 */
  borrowed: { skill: string; from: SeatId } | null;
  /** 被借走的技能（出借期間失去） */
  lent: string | null;
  /** 額外任務（c21.b2）：抽到的人物 id；只有本人看得到 */
  extraMission: string | null;
  /** 本回合的狀態旗標 */
  turnFlags: string[];
  /** 本回合獲得的偽報（c24.k3 回合結束時焚毀） */
  gainedThisTurn: string[];
}

export interface Xmit {
  /** 每次傳出或重新傳遞都遞增（S6） */
  id: number;
  sender: SeatId;
  origin: SeatId;
  card: string;
  mode: Mode;
  dir: Dir;
  /** 專遞的目標 */
  target: SeatId | null;
  /** 正面朝上（明傳，或被翻開） */
  faceUp: boolean;
  /** 目前抵達的候選者 */
  candidate: SeatId | null;
  /** 暗傳、明傳逐人詢問時的目前位置 */
  pos: SeatId;
  /** 專遞已交到目標手上一次 */
  delivered: boolean;
  /** 專遞被拒收，要退回傳出者 */
  returned: boolean;
  must: SeatId[];
  skip: SeatId[];
  /** 經典過手：視為被急件指定，不能拒收 */
  forcedBy: Array<{ seat: SeatId; by: SeatId; why: 'lock' | 'consign' | 'skill' }>;
  /** 接收宣告：forced＝不能拒收的收下（退件無效） */
  declared: { seat: SeatId; forced: boolean } | null;
  /** 輕快攔截：已改傳到攔截者面前，他可收下或繼續往下傳 */
  diverted: SeatId | null;
  /** 經典攔截：不收下時回到原路徑的位置 */
  resumeAt: { pos: SeatId; candidate: SeatId | null } | null;
  /** 不受某些牌影響（c08.k3）：效果 id 清單 */
  immune: string[];
  /** 這次傳遞是本回合第幾次傳出（c13.b2 額外傳出） */
  nth: number;
}

export interface PointState {
  kind: Point;
  /** 被回應的行動者；裁定順序從他的下一位開始 */
  actor: SeatId;
  /** 時間點編號（K5「同一時間點不可重複」）：首次開點時配發；不可回應的回應結算後重開窗口沿用 */
  seq: number;
}

export interface ElimRecord {
  seat: SeatId;
  /** 1 起算；同一次判定同時出局的人共用同一個 order */
  order: number;
  /** 「親手」：直接造成的座位；自己害死自己時為 null */
  by: SeatId | null;
  cause: CauseRef;
  turn: number;
  /** 出局時情報區的真情報數 */
  hadTrue: number;
  /** 出局時的身分陣營（c01.b2 不公開時仍記下，賽後才給看） */
  faction: Faction;
  /** 出局當下的手牌數 */
  hand: number;
  /** 出局當下手牌中各色張數（c01 經典任務用） */
  handColors: { tide: number; amber: number; forgery: number };
  rescued: boolean;
}

export interface Claim {
  seat: SeatId;
  /** faction＝組織（team 為全隊）、drifter＝個人任務、intel6＝輕快真情報、extra＝額外任務、last＝最後存活者 */
  reason: 'faction' | 'drifter' | 'intel6' | 'extra' | 'last';
  /** 同時獲勝的座位 */
  team: SeatId[];
  /** 共同獲勝（c14／c25 的任務）：附在被觸發的宣告上，不使別人失效 */
  coWin: boolean;
  voidedBy: SeatId | null;
}

export type Step =
  | { s: 'pick-done' }
  | { s: 'turn-start' }
  /** stage 0：先 emit drawPhase（修飾技的抽牌階段效果），再進入 stage 1 抽牌 */
  | { s: 'draw'; stage?: 0 }
  | { s: 'main'; after: boolean }
  /** stage 1：選牌（輕快在 preXmit 回應點之後） */
  | { s: 'xmit'; stage?: 1 }
  /** seq：沿用的時間點編號（省略＝新的時間點） */
  | { s: 'point'; kind: Point; actor: SeatId; seq?: number }
  | { s: 'resolve' }
  | { s: 'move' }
  | { s: 'arrive'; seat: SeatId }
  /** seq：同一個抵達時間點（輕快的接收決策中用完牌或技能後回到同一個決策時沿用） */
  | { s: 'decide'; seat: SeatId; seq?: number }
  | { s: 'receive'; seat: SeatId; forced: boolean }
  | { s: 'commit'; stage: 0 | 1 }
  /** claimsOnly：只判定勝利宣告（手牌變動後在安全邊界安排的判定，A3） */
  | { s: 'check'; by: SeatId | null; cause: CauseRef | null; claimsOnly?: boolean; force?: SeatId[] }
  | { s: 'cleanup'; seat: SeatId }
  | { s: 'abort-turn' }
  | { s: 'turn-end' }
  | { s: 'discard' }
  | { s: 'next-turn' }
  /** 延後 emit：避免在 exec 中間改流程 */
  | { s: 'emit'; trig: TrigCtx }
  | { s: 'offer'; trig: TrigCtx }
  | { s: 'trigRun'; seat: SeatId; skill: string; trig: TrigCtx; cmd: FCmd | null }
  | { s: 'fx'; impl: string; act: Act; phase: number; data: Json; answer: Array<string | number> | null; itemId: number | null; trig: TrigCtx | null }
  /** 傳回傳出者 */
  | { s: 'back'; stage: 0 | 1; xmitId: number | null }
  /**
   * 出局管線（A1）：i＝目前處理到 seats 的第幾位；deferred＝管線進行中被延後的判定（管線結束後依序執行，保留原本的 by/cause）
   */
  | {
      s: 'elim-pipe';
      seats: SeatId[];
      by: SeatId | null;
      cause: CauseRef;
      stage: number;
      i?: number;
      deferred?: Array<{ by: SeatId | null; cause: CauseRef | null; force?: SeatId[] }>;
      /** 強制出局（c09.b2「否則出局」）：不看偽報張數，出局紀錄的 by 為 null */
      force?: SeatId[];
    }
  | { s: 'win-pipe'; stage: number; claims: Claim[]; picks: SeatId[] };

export type Decision =
  | { k: 'pick'; waiting: SeatId[] }
  | { k: 'setup'; seat: SeatId; q: Question; then: Step }
  | { k: 'main'; seat: SeatId; after: boolean }
  | { k: 'transmit'; seat: SeatId }
  /** seq：這個抵達時間點的編號（K5） */
  | { k: 'receive'; seat: SeatId; canReject: boolean; seq: number }
  | {
      k: 'window';
      id: string;
      point: Point;
      actor: SeatId;
      /** 時間點編號（PointState.seq） */
      seq: number;
      seats: SeatId[];
      /** 已提交的回應或略過；只有本人看得到自己的 */
      subs: Record<string, FCmd>;
    }
  | { k: 'offer'; id: string; trig: TrigCtx; seats: SeatId[]; subs: Record<string, FCmd> }
  | { k: 'choose'; seat: SeatId; q: Question; then: Step }
  | { k: 'discard'; seat: SeatId };

export interface FOptions {
  /** 出局玩家能否看到全部資訊（P-SEC-03，預設不行） */
  revealToEliminated: boolean;
}

export interface EndState {
  outcome: Outcome;
  reason: 'faction' | 'drifter' | 'last' | 'cap';
  winners: SeatId[];
}

export interface FState {
  v: 2;
  ruleset: RulesetKey;
  rulesetId: string;
  options: FOptions;
  n: number;
  rng: RngState;
  turn: number;
  active: SeatId;
  first: SeatId;
  /** 最上面是陣列尾端 */
  deck: string[];
  /** 最上面是陣列尾端 */
  discard: string[];
  players: PState[];
  /** 輕快：沒發出去的身分牌 */
  idDiscard: IdentityCard[];
  xmit: Xmit | null;
  stack: StackItem[];
  point: PointState | null;
  decision: Decision | null;
  /** 待執行的流程，最上面是陣列尾端（D-RULE-10） */
  flow: Step[];
  /** 不在公開位置的牌：誰知道它是哪張（含持有者） */
  known: Record<string, SeatId[]>;
  seq: number;
  /** 本回合出牌階段已執行的動作數（D-RULE-21） */
  plays: number;
  end: EndState | null;
  /** 移出遊戲的牌（探口風、委託用完）；knownBy＝知道是哪張的座位 */
  exile: Array<{ card: string; knownBy: SeatId[] }>;
  /** 進行中的私下檢視（牌庫頂、對方手牌）：只供 choose 的選項與 hiddenFacts 使用 */
  looks: Array<{ seat: SeatId; zone: 'deck' | 'hand' | 'xmit'; owner: SeatId | null; cards: string[] }>;
  /** 出局紀錄：依發生順序 */
  elims: ElimRecord[];
  /** 被救援的紀錄（出局管線中撤銷）：救援者 by、發生回合（B12） */
  rescues: Array<{ seat: SeatId; by: SeatId | null; turn: number }>;
  /** 已宣告勝利但被任務否決的紀錄（賽後顯示用） */
  claims: Array<{ seat: SeatId; reason: string; voidedBy: SeatId | null }>;
  /** 觸發序號：每次 emit 遞增 */
  trigSeq: number;
  /** 本回合剩餘傳出次數（預設 1；c13.b2 加 1） */
  xmitLeft: number;
  /** 委託造成的傳出限制 */
  xmitConstraint: { by: SeatId; color: IntelClass; forced: string | null } | null;
  /** 經典：本回合被急件鎖定的座位，傳出時套用到 must */
  turnLocks: SeatId[];
  /** 已發出的傳遞次數（Xmit.id 的來源） */
  xmitSeq: number;
  /** 本回合已傳出的次數（Xmit.nth） */
  xmitNth: number;
  /** 本回合的 turnEnd 已開始結算（中止回合時不再重送，只保留尚未執行的觸發） */
  turnEndStarted: boolean;
}

// ─── view ──────────────────────────────────────────────────

export interface PView {
  seat: SeatId;
  alive: boolean;
  out: PState['out'];
  handCount: number;
  /** 本人：全部手牌；他人：只列出 viewer 知道的牌 */
  hand: string[];
  identity: IdentityCard | null;
  idKnownBy: SeatId[];
  idRevealed: boolean;
  idRevealUsed: boolean;
  idTakenBy: SeatId | null;
  options: string[] | null;
  /** viewer 看得到的人物；null＝蓋著且不知道 */
  character: string | null;
  /** 已選好人物（選人物階段用） */
  picked: boolean;
  pickFaceUp: boolean | null;
  faceUp: boolean;
  charPublic: boolean;
  gender: Gender | null;
  area: AreaEntry[];
  turnUses: Record<string, number>;
  gameUses: string[];
  pointUses: Array<{ skill: string; seq: number }>;
  rejectsThisTurn: number;
  bond: PState['bond'];
  borrowed: PState['borrowed'];
  lent: string | null;
  /** 只有本人（與全知）看得到 */
  extraMission: string | null;
  turnFlags: string[];
  gainedThisTurn: string[];
}

export interface XView extends Omit<Xmit, 'card'> {
  /** viewer 看得到才有值 */
  card: string | null;
}

export type DView =
  | Exclude<Decision, { k: 'window' | 'offer' | 'choose' | 'setup' }>
  | { k: 'window'; id: string; point: Point; actor: SeatId; seq: number; seats: SeatId[]; mine: FCmd | null }
  | { k: 'offer'; id: string; trig: TrigCtx; seats: SeatId[]; mine: FCmd | null }
  | { k: 'choose'; seat: SeatId; q: Question | QuestionRedacted; then: Step | null }
  | { k: 'setup'; seat: SeatId; q: Question | QuestionRedacted; then: Step | null };

export interface FView {
  ruleset: RulesetKey;
  rulesetId: string;
  options: FOptions;
  n: number;
  viewer: Viewer;
  /** viewer 是座位時的座位號 */
  seat: SeatId | null;
  turn: number;
  active: SeatId;
  first: SeatId;
  deckCount: number;
  discard: string[];
  players: PView[];
  idDiscardCount: number;
  /** 結束後才公開 */
  idDiscard: IdentityCard[] | null;
  xmit: XView | null;
  stack: StackItem[];
  point: PointState | null;
  decision: DView | null;
  flow: Step[];
  seq: number;
  plays: number;
  end: EndState | null;
  /** 這份 view 看得到全部資訊（全知、賽後，或出局者在允許時） */
  full: boolean;
  /** 只有全知或賽後才有：牌堆內容（最上面在尾端） */
  deck: string[] | null;
  /** 移出遊戲的牌：viewer 知道才有 token，其餘為 null */
  exile: Array<string | null>;
  /** viewer 自己的進行中檢視 */
  looks: FState['looks'];
  /** 出局紀錄；faction 只在 viewer 看得到出局者身分時才有值（身分不公開、換身分時為 null） */
  elims: ElimView[];
  /** 救援紀錄（公開） */
  rescues: FState['rescues'];
  claims: FState['claims'];
  trigSeq: number;
  xmitLeft: number;
  xmitConstraint: FState['xmitConstraint'];
  turnLocks: SeatId[];
  /** 已發出的傳遞次數與本回合已傳出的次數（都是公開計數） */
  xmitSeq: number;
  xmitNth: number;
}

export type ElimView = Omit<ElimRecord, 'faction'> & { faction: Faction | null };

/**
 * 規則查詢用的最小結構：FState 與 FView 都符合，所以修飾器、skillState、SkillImpl.when 在 legal（只吃 view）與引擎都能用。
 * 只放公開欄位（character 在 FState 是真實人物；呼叫端對蓋著的座位不會呼叫依人物而定的掛鉤）。
 */
export interface ViewLike {
  ruleset: RulesetKey;
  n: number;
  active: SeatId;
  turn: number;
  /** 本回合已傳出的次數 */
  xmitNth?: number;
  players: ReadonlyArray<{
    seat: SeatId;
    alive: boolean;
    out: PState['out'];
    faceUp: boolean;
    charPublic: boolean;
    character: string | null;
    /** 手牌張數（公開）；viewFor 一律給，FView 也有 */
    handCount?: number;
    /** 手牌內容：只給本人，其他座位是空陣列 */
    hand?: string[];
    gender: Gender | null;
    area: AreaEntry[];
    bond: PState['bond'];
    turnUses: Record<string, number>;
    gameUses: string[];
    pointUses: Array<{ skill: string; seq: number }>;
    borrowed: PState['borrowed'];
    lent: string | null;
    turnFlags: string[];
  }>;
}

// ─── 事件 ──────────────────────────────────────────────────

export type FEvent =
  | { t: 'picked'; seat: SeatId; character: string | null }
  | { t: 'characters'; chars: Array<{ seat: SeatId; character: string | null; faceUp: boolean }> }
  | { t: 'turn'; seat: SeatId; turn: number }
  | { t: 'draw'; seat: SeatId; count: number; cards: string[] }
  | { t: 'reshuffle'; count: number }
  | {
      t: 'play';
      seat: SeatId;
      /** 面朝下使用（knownBy 有值）時，不在 knownBy 的 viewer 看到 null */
      card: string | null;
      as: CardEffectId | null;
      from: 'hand' | 'area';
      item: number;
      targets: SeatId[];
      ref: string | null;
      response: boolean;
      knownBy?: SeatId[];
    }
  | {
      t: 'skill';
      seat: SeatId;
      skill: string;
      item: number | null;
      targets: SeatId[];
      ref: string | null;
      paid: string[];
      response: boolean;
    }
  | { t: 'flip'; seat: SeatId; faceUp: boolean; character: string | null }
  | { t: 'window'; id: string; point: Point }
  | { t: 'window-closed'; id: string; responder: SeatId | null }
  | { t: 'offer'; id: string; trig: TrigCtx['id'] }
  | { t: 'offer-closed'; id: string }
  | { t: 'resolve'; item: number; voided: boolean }
  | { t: 'fizzle'; item: number | null; skill: string | null; reason: string }
  | { t: 'trigger'; seat: SeatId; skill: string; trig: TrigCtx['id'] }
  | { t: 'transmit'; seat: SeatId; mode: Mode; dir: Dir; target: SeatId | null; card: string | null; fromDeck: boolean }
  | { t: 'arrive'; seat: SeatId }
  | { t: 'accept'; seat: SeatId }
  | { t: 'reject'; seat: SeatId }
  | { t: 'declare'; seat: SeatId; forced: boolean }
  | { t: 'announce'; seat: SeatId; what: 'color' | 'option'; value: string }
  | { t: 'cancel'; seat: SeatId }
  | { t: 'received'; seat: SeatId; card: string; origin: SeatId; sender: SeatId; mode: Mode }
  | { t: 'place'; seat: SeatId; cards: string[]; by: SeatId; via: 'direct' | 'place'; cause: CauseRef | null }
  | { t: 'peek'; seat: SeatId; card: string | null }
  | { t: 'reveal-top'; cards: string[] }
  | { t: 'look'; seat: SeatId; zone: 'deck' | 'hand' | 'xmit'; owner: SeatId | null; cards: string[] }
  | { t: 'deck-put'; seat: SeatId; top: number; bottom: number; cards: string[] }
  | { t: 'exile'; card: string | null; knownBy: SeatId[] }
  | { t: 'id-seen'; seat: SeatId; of: SeatId; identity: IdentityCard | null }
  | { t: 'id-reveal'; seat: SeatId; identity: IdentityCard }
  | { t: 'id-guess'; seat: SeatId; of: SeatId; faction: Faction; correct: boolean }
  | { t: 'id-swap'; seat: SeatId; of: SeatId }
  | { t: 'bond'; seat: SeatId; kind: 'nemesis' | 'employer'; of: SeatId }
  | { t: 'borrow'; seat: SeatId; from: SeatId; skill: string }
  | { t: 'hand-seen'; seat: SeatId; of: SeatId; cards: string[] }
  | { t: 'give'; from: SeatId; to: SeatId; card: string | null }
  | { t: 'take'; seat: SeatId; from: SeatId; card: string | null }
  | { t: 'discard'; seat: SeatId; card: string; reason: 'limit' | 'cost' | 'effect' | 'elim' | 'played' }
  /** 公開展示手牌（牌留在手上） */
  | { t: 'show'; seat: SeatId; cards: string[] }
  /** 救援：撤銷一次出局（c14.k2） */
  | { t: 'rescued'; seat: SeatId; by: SeatId | null }
  | { t: 'burn'; seat: SeatId; card: string; by: SeatId }
  | { t: 'replace'; zone: 'xmit' | 'area'; seat: SeatId; out: string | null; in: string | null; faceUp: boolean; outTo: SeatId[]; outPublic: boolean }
  | { t: 'area-move'; from: SeatId; to: SeatId; card: string; toZone: 'hand' | 'area' }
  | { t: 'flag'; seat: SeatId; flag: 'must' | 'skip' }
  | { t: 'rescue'; seat: SeatId; by: SeatId; burned: string[] }
  | { t: 'eliminated'; seat: SeatId; identity: IdentityCard | null; character: string | null; by: SeatId | null; order: number }
  | { t: 'knocked-out'; seat: SeatId; identity: IdentityCard; character: string | null }
  | { t: 'lost'; seat: SeatId; identity: IdentityCard; character: string | null }
  | { t: 'win-claim'; seat: SeatId; reason: string; voidedBy: SeatId | null }
  | { t: 'no-intel'; seat: SeatId }
  | { t: 'mission'; seat: SeatId }
  | { t: 'end'; reason: EndState['reason']; winners: SeatId[] };
