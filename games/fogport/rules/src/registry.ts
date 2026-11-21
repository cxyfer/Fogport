import type { Mode, Point, SkillDef, SkillEffect, Timing } from '@fogport/content';
import type { SeatId } from '@platform/game-sdk';
import type {
  Act,
  CardEffectId,
  FEvent,
  FState,
  FView,
  Gender,
  Json,
  Question,
  StackItem,
  Step,
  TrigCtx,
  TrigId,
  ViewLike,
  Xmit,
} from './types';

// 註冊表只放型別與合併函式（不含資料、不匯入實作），避免實作檔與核心互相循環匯入。
// 資料在 cards/index.ts、skills/index.ts；查詢函式在 impls.ts。

/** 使用時機：legal 依此決定把哪些合法參數列出 */
export type At =
  /** 自己回合的出牌階段；plays＝本回合已執行的動作數 */
  | { at: 'main'; after: boolean; plays: number }
  /** 回應窗口（含經典的抵達窗口） */
  | { at: 'point'; point: Point; actor: SeatId; seq?: number }
  /** 輕快：候選者的接收決策（併入抵達時機的牌與技能） */
  | { at: 'receive'; canReject: boolean; seq?: number }
  /** 詢問窗口（可選觸發，或回合開始的主動技能） */
  | { at: 'offer'; trig: TrigCtx };

/** 一組合法參數：legal 會把它展開成 play／skill 指令 */
export interface ArgSet {
  targets?: SeatId[];
  ref?: string;
  opt?: string;
  cards?: string[];
}

export interface ImplMeta {
  tags: Array<'harm' | 'help' | 'info' | 'draw' | 'xmit' | 'defense'>;
  targetsHarm?: boolean;
}

/** 效果結算時的脈絡：需要玩家選擇時用 ask，接續寫成 fx 流程步驟（可 JSON 往返） */
export interface FxCtx {
  s: FState;
  ev: FEvent[];
  act: Act;
  /** 'card:<effect>' 或 'skill:<effect>' */
  impl: string;
  phase: number;
  data: Json;
  answer: Array<string | number> | null;
  trig: TrigCtx | null;
  /** 放在結算堆疊上的項目編號（不可回應、直接結算的為 null） */
  itemId: number | null;
  /** 項目 metadata（refItem、xmitId、knownBy）：所有牌都有（含不可回應的牌，A6）；技能只有放上堆疊的，或設了 refTop／bindsXmit 的 */
  item: StackItem | null;
  /** 問 seat 一個問題；答案回來後以 nextPhase 重新呼叫 resolve。呼叫後 resolve 應立刻 return */
  ask(seat: SeatId, q: Question, nextPhase: number, data?: Json): void;
  /** 在目前效果之後、其他步驟之前執行的流程步驟 */
  push(...steps: Step[]): void;
  /** 這次使用的牌移出遊戲（探口風、委託）而不是進棄牌堆；knownBy 省略時沿用面朝下使用的 knownBy */
  exileCard(knownBy?: SeatId[]): void;
  /**
   * 面朝下使用的牌：讓 seat 也知道是哪張（c23.k2 先檢視）。itemId 省略＝這次結算的牌；
   * 給 itemId 時找結算堆疊上的那一項。不是面朝下使用的牌時不做任何事
   */
  addKnower(seat: SeatId, itemId?: number): void;
  /** 結算失敗：已付的代價不退，牌照常進棄牌堆 */
  fizzle(reason: string): void;
}

export interface CardImpl {
  effect: CardEffectId;
  /** 尚未實作的存根：legal 不列出、結算時不生效 */
  todo: boolean;
  meta?: ImplMeta;
  /** 宣告時的合法參數（只吃 view） */
  args(v: FView, seat: SeatId, at: At): ArgSet[];
  /** 放上堆疊時是否綁定目前的傳遞 */
  bindsXmit: boolean;
  /** 作廢類：放上堆疊時目標固定為最上層項目（D-RULE-23） */
  refTop?: boolean;
  /** 結算時目標與條件是否仍成立；不成立就結算失敗 */
  valid(s: FState, act: Act): boolean;
  resolve(ctx: FxCtx): void;
  /** 這張牌被「收下」當情報時的效果（布告） */
  onReceivedAsIntel?(ctx: FxCtx): void;
  /**
   * 面朝下使用（探口風）：回傳知道是哪張牌的座位（通常是使用者與目標）。有實作時核心會：
   * play 事件、view.stack、flow 中的 act 對其他 viewer 遮蔽 card；cardUsed／cardResolved 的 trig 帶 card: null、cls: []；
   * 結算、作廢、中止回合時牌一律移出遊戲（不進公開的棄牌堆）。
   */
  hiddenPlay?(act: Act): SeatId[];
}

export interface Alias {
  /** 哪些手牌（或情報區的牌）可以被當成 as */
  accept(token: string): boolean;
  from: 'hand' | 'area';
  as: CardEffectId;
  skill: string;
  unvoidable?: boolean;
  /** 不限回合 */
  anyTurn?: boolean;
}

/** 延伸的使用時機（c16.b1、c16.k1）：anyTurn＝這些時機不受牌的回合限制 */
export interface ExtraTiming {
  slots: Timing;
  anyTurn?: boolean;
}

export interface DrawPhaseAlt {
  /** 選擇後寫進 turnFlags 的值：'drawAlt:<id>'，抽牌張數與回合結束效果由同一技能的其他掛鉤讀取 */
  id: string;
  skill: string;
}

/** 修飾器掛鉤的第一個參數：誰擁有這個技能、現在的規則狀態（FState 或 view 都可以） */
export interface ModCtx {
  s: ViewLike;
  owner: SeatId;
  skill: SkillDef;
}

/**
 * 修飾器（查詢掛鉤）：核心在固定的規則查詢點詢問所有生效中的修飾器，合併規則寫在 mods.ts 的查詢函式。
 * 與設計稿的差異：每個掛鉤多一個 `m: ModCtx`（技能擁有者），否則實作者不知道是誰的技能。
 * 紅線：影響他人合法指令的掛鉤（canTarget、extraTiming 對他人），擁有者的人物必須是公開的。
 */
export interface ModHooks {
  drawCount?(m: ModCtx, drawer: SeatId, base: number): number;
  drawPhase?(m: ModCtx, drawer: SeatId): DrawPhaseAlt[];
  canTarget?(m: ModCtx, effect: string, by: SeatId, target: SeatId): boolean;
  aliases?(m: ModCtx, seat: SeatId): Alias[];
  extraTiming?(m: ModCtx, seat: SeatId, effect: string): ExtraTiming | null;
  /** 這次使用可多指定的目標數（c07.b1）；各修飾器相加 */
  extraTargets?(m: ModCtx, effect: string, by: SeatId): number;
  /** 被身分動作表指定時可任選動作（c01.k2） */
  idActionChoice?(m: ModCtx, seat: SeatId, card: string): boolean;
  /** 經典：這個座位出局判定之前先判勝利（c15.k2「先判勝利、最後才判出局」） */
  winBeforeElim?(m: ModCtx, seat: SeatId): boolean;
  unrespondable?(m: ModCtx, act: Act): boolean;
  unvoidable?(m: ModCtx, act: Act): boolean;
  xmitImmune?(m: ModCtx, x: Pick<Xmit, 'sender' | 'immune'>, effect: string): boolean;
  transmitModes?(m: ModCtx, seat: SeatId, card: string): Mode[] | null;
  elimSuppressed?(m: ModCtx, seat: SeatId): boolean;
  hideIdentityOnElim?(m: ModCtx, seat: SeatId): boolean;
  genderOverride?(m: ModCtx, seat: SeatId): Gender[] | null;
  cardOverride?(m: ModCtx, act: Act): string | null;
  /** 這個座位獲得情報時，獲得類觸發要先於勝負與出局判定（c15.k2） */
  triggersBeforeCheck?(m: ModCtx, seat: SeatId): boolean;
  /** 勝利者宣告勝利時可共同獲勝的座位（c16.k3）；空陣列＝沒有 */
  coWinCandidates?(m: ModCtx, seat: SeatId, winners: SeatId[]): SeatId[];
}

export interface SkillImpl {
  effect: SkillEffect;
  /** 尚未實作的存根：legal 不列出、觸發不生效 */
  todo: boolean;
  meta?: ImplMeta;
  /**
   * 訂閱的引擎事件；省略時依內容層的 triggers 轉接（events.ts 的 TRIGGER_MAP）。
   * 非觸發技（modifier、active）也可以用 on 掛上事件（B6）：預設強制執行，不算使用次數、不翻面、不送出技能宣告
   */
  on?: TrigId[];
  /** 非觸發技以 on 掛上的事件改成可選（走詢問窗口；發動時照一般宣告：記次數、限定技、翻面） */
  optional?: boolean;
  /**
   * 座位關係：覆寫內容層的 turn／actor／cards／intel 篩選（同一技能的不同事件可用不同關係，例如傳出時看自己、收下時看他人）。
   * 只吃公開資訊；蓋著座位的詢問也用它判斷
   */
  relation?(v: ViewLike, owner: SeatId, def: SkillDef, t: TrigCtx): boolean;
  /**
   * 觸發（與詢問窗口中的主動技能）的額外條件。只吃公開資訊（ViewLike）：引擎傳 FState、legal 傳 view，結果必須一致。
   * offerSeats（翻開的座位）、collectTriggers、legal 的 offer 指令、trigRun 開始結算時都會呼叫。
   */
  when?(v: ViewLike, seat: SeatId, t: TrigCtx): boolean;
  /** 主動技能（與可選觸發在 offer 中）的合法參數；只吃 view */
  args?(v: FView, seat: SeatId, at: At, def: SkillDef): ArgSet[];
  /** 作廢類（技能版）：目標固定為最上層項目 */
  refTop?: boolean;
  /** 綁定目前的傳遞：傳遞結束或重新傳遞（Xmit.id 改變）後結算失敗（與 CardImpl.bindsXmit 相同） */
  bindsXmit?: boolean;
  /** 'discard'：宣告時把 cmd.cards 從手牌棄掉當作代價 */
  pays?: 'discard';
  valid?(s: FState, act: Act, trig: TrigCtx | null): boolean;
  resolve?(ctx: FxCtx): void;
  mods?: ModHooks;
}

export type CardImplMap = Record<CardEffectId, CardImpl>;
export type SkillImplMap = Partial<Record<SkillEffect, SkillImpl>>;

/** 合併多個 map；key 重複就丟錯 */
export function mergeImpls<T>(maps: Array<Record<string, T>>): Record<string, T> {
  const out: Record<string, T> = {};
  for (const m of maps) {
    for (const [k, v] of Object.entries(m)) {
      if (k in out) throw new Error(`registry: duplicate key ${k}`);
      out[k] = v;
    }
  }
  return out;
}

/** 技能存根 */
export const todoSkill = (effect: SkillEffect): SkillImpl => ({ effect, todo: true });

/** 牌效果存根：legal 不列出、結算不生效 */
export const todoCard = (effect: CardEffectId): CardImpl => ({
  effect,
  todo: true,
  args: () => [],
  bindsXmit: false,
  valid: () => false,
  resolve: () => {},
});
