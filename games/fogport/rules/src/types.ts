import type { Dir, Faction, Mode, Point, RulesetKey } from '@fogport/content';
import type { Outcome, RngState, SeatId, Viewer } from '@platform/game-sdk';

// ─── 指令 ──────────────────────────────────────────────

export type FCmd =
  | { t: 'pick'; character: string; faceUp: boolean }
  /** 打出行動牌：自己回合的出牌，或在回應窗口提交 */
  | { t: 'play'; card: string; target?: SeatId; ref?: string }
  /** 發動主動技能；cards＝要支付的手牌（刪改、對帳） */
  | { t: 'skill'; skill: string; target?: SeatId; ref?: string; cards?: string[] }
  /** 自己回合：把人物翻成正面 */
  | { t: 'reveal' }
  /** 結束出牌階段 */
  | { t: 'end' }
  | { t: 'transmit'; card: string; dir?: Dir; target?: SeatId }
  | { t: 'accept' }
  | { t: 'reject' }
  | { t: 'pass' }
  | { t: 'discard'; card: string }
  /** 「搜身」的目標選一張手牌交出 */
  | { t: 'give'; card: string }
  /** 「調包」結算時選一張手牌換上 */
  | { t: 'swap'; card: string }
  /** 出局時把手牌交給誰（尾聲、燈號） */
  | { t: 'heir'; target: SeatId };

// ─── state ─────────────────────────────────────────────

export interface IdentityCard {
  token: string;
  faction: Faction;
}

export interface AreaEntry {
  card: string;
  mode: Mode;
  /** 把這張牌放進傳遞的人（傳出者，或調包者），用於責任歸屬（R-ELIM-04） */
  origin: SeatId;
  /** 這次傳遞的傳出者 */
  sender: SeatId;
}

export interface PState {
  seat: SeatId;
  identity: IdentityCard;
  /** 除了本人以外，知道此人身分的座位（對暗號、照會）。這件事本身是公開的 */
  idKnownBy: SeatId[];
  idRevealed: boolean;
  /** 選人物階段抽到的候選 */
  options: string[];
  character: string | null;
  /** 選人物時選的蓋／開，全部選完才生效（避免提前洩漏） */
  pickFaceUp: boolean | null;
  faceUp: boolean;
  /** 人物曾經公開翻開過，之後就算蓋回，所有人也都知道是誰 */
  charPublic: boolean;
  hand: string[];
  area: AreaEntry[];
  alive: boolean;
  out: 'eliminated' | 'knocked-out' | null;
  /** 本回合已用過的技能 id（每個主動技能每回合一次） */
  turnUses: string[];
  /** 限定技：整局已用過的技能 id */
  gameUses: string[];
  /** 本回合拒收過的次數（殺價、直覺、車資） */
  rejectsThisTurn: number;
  /** 因為此人送出的情報而出局的其他玩家數（機密任務 elimBy） */
  elimBy: number;
  /** 事件型機密任務已達成（例如 hand7） */
  missionMet: boolean;
}

export interface Xmit {
  sender: SeatId;
  origin: SeatId;
  card: string;
  mode: Mode;
  dir: Dir;
  /** 專遞的目標 */
  target: SeatId | null;
  /** 正面朝上（明傳，或被「廣播」翻開） */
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
  /** 接收宣告：forced＝不能拒收的收下（退件無效） */
  declared: { seat: SeatId; forced: boolean } | null;
}

export interface StackItem {
  id: number;
  by: SeatId;
  src: 'card' | 'skill';
  card: string | null;
  skill: string | null;
  effect: string;
  target: SeatId | null;
  ref: string | null;
  /** 作廢類：目標的 stack item id */
  refItem: number | null;
  cards: string[];
  voided: boolean;
}

export interface PointState {
  kind: Point;
  /** 被回應的行動者；裁定順序從他的下一位開始 */
  actor: SeatId;
}

export type Decision =
  | { k: 'pick'; waiting: SeatId[] }
  | { k: 'main'; seat: SeatId; after: boolean }
  | { k: 'transmit'; seat: SeatId }
  | { k: 'receive'; seat: SeatId; canReject: boolean }
  | {
      k: 'window';
      id: string;
      point: Point;
      actor: SeatId;
      seats: SeatId[];
      /** 已提交的回應或略過；只有本人看得到自己的 */
      subs: Record<string, FCmd>;
    }
  | { k: 'discard'; seat: SeatId }
  | { k: 'give'; seat: SeatId; to: SeatId }
  | { k: 'swap'; seat: SeatId }
  | { k: 'heir'; seat: SeatId }
  | { k: 'recall-discard'; seat: SeatId };

export type Step =
  | { s: 'pick-done' }
  | { s: 'turn-start' }
  | { s: 'turn-check' }
  | { s: 'draw' }
  | { s: 'main'; after: boolean }
  | { s: 'xmit' }
  | { s: 'point'; kind: Point; actor: SeatId }
  | { s: 'resolve' }
  | { s: 'move' }
  | { s: 'arrive'; seat: SeatId }
  | { s: 'decide'; seat: SeatId }
  | { s: 'receive'; seat: SeatId; forced: boolean }
  | { s: 'commit' }
  | { s: 'after-receive'; seat: SeatId; card: string; mode: Mode }
  | { s: 'check'; by: SeatId | null }
  | { s: 'cleanup'; seat: SeatId; phase: 0 | 1 }
  | { s: 'mourn'; seat: SeatId }
  | { s: 'abort-turn' }
  | { s: 'draw-n'; seat: SeatId; n: number }
  | { s: 'take-random'; seat: SeatId; from: SeatId }
  | { s: 'turn-end' }
  | { s: 'discard' }
  | { s: 'next-turn' };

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
  v: 1;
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
}

// ─── view ──────────────────────────────────────────────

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
  options: string[] | null;
  /** viewer 看得到的人物；null＝蓋著且不知道 */
  character: string | null;
  /** 已選好人物（選人物階段用） */
  picked: boolean;
  /** 只有本人看得到自己選的蓋／開 */
  pickFaceUp: boolean | null;
  faceUp: boolean;
  charPublic: boolean;
  area: AreaEntry[];
  turnUses: string[];
  gameUses: string[];
  rejectsThisTurn: number;
  elimBy: number;
  missionMet: boolean;
}

export interface XView extends Omit<Xmit, 'card'> {
  /** viewer 看得到才有值 */
  card: string | null;
}

export type DView =
  | Exclude<Decision, { k: 'window' }>
  | { k: 'window'; id: string; point: Point; actor: SeatId; seats: SeatId[]; mine: FCmd | null };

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
}

// ─── 事件 ──────────────────────────────────────────────

export type FEvent =
  | { t: 'picked'; seat: SeatId; character: string | null }
  | { t: 'characters'; chars: Array<{ seat: SeatId; character: string | null; faceUp: boolean }> }
  | { t: 'turn'; seat: SeatId; turn: number }
  | { t: 'draw'; seat: SeatId; count: number; cards: string[] }
  | { t: 'reshuffle'; count: number }
  | {
      t: 'play';
      seat: SeatId;
      card: string;
      item: number;
      target: SeatId | null;
      ref: string | null;
      response: boolean;
    }
  | {
      t: 'skill';
      seat: SeatId;
      skill: string;
      item: number | null;
      target: SeatId | null;
      ref: string | null;
      paid: string[];
      response: boolean;
    }
  | { t: 'flip'; seat: SeatId; faceUp: boolean; character: string | null }
  | { t: 'window'; id: string; point: Point }
  | { t: 'window-closed'; id: string; responder: SeatId | null }
  | { t: 'resolve'; item: number; voided: boolean }
  | { t: 'transmit'; seat: SeatId; mode: Mode; dir: Dir; target: SeatId | null; card: string | null; fromDeck: boolean }
  | { t: 'arrive'; seat: SeatId }
  | { t: 'accept'; seat: SeatId }
  | { t: 'reject'; seat: SeatId }
  | { t: 'declare'; seat: SeatId; forced: boolean }
  | { t: 'cancel'; seat: SeatId }
  | { t: 'received'; seat: SeatId; card: string; origin: SeatId; sender: SeatId; mode: Mode }
  | { t: 'peek'; seat: SeatId; card: string | null }
  | { t: 'id-seen'; seat: SeatId; of: SeatId; identity: IdentityCard | null }
  | { t: 'hand-seen'; seat: SeatId; of: SeatId; cards: string[] }
  | { t: 'give'; from: SeatId; to: SeatId; card: string | null }
  | { t: 'take'; seat: SeatId; from: SeatId; card: string | null }
  | { t: 'recall'; seat: SeatId; card: string }
  | { t: 'discard'; seat: SeatId; card: string; reason: 'limit' | 'cost' | 'recall' | 'elim' | 'played' }
  | { t: 'burn'; seat: SeatId; card: string; by: SeatId }
  | { t: 'swap'; seat: SeatId; faceUp: boolean; card: string | null; out: string | null; outTo: SeatId[] }
  | { t: 'broadcast'; card: string }
  | { t: 'redirect'; dir: Dir; target: SeatId | null }
  | { t: 'flag'; seat: SeatId; flag: 'must' | 'skip' }
  | { t: 'eliminated'; seat: SeatId; identity: IdentityCard; character: string | null; by: SeatId | null }
  | { t: 'knocked-out'; seat: SeatId; identity: IdentityCard; character: string | null }
  | { t: 'no-intel'; seat: SeatId }
  | { t: 'mission'; seat: SeatId }
  | { t: 'end'; reason: EndState['reason']; winners: SeatId[] };
