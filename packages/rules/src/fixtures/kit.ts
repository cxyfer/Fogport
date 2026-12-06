import { CHARACTERS, DECKS, characterDef, type ActionId, type SkillEffect, type CardDef, type Faction, type IntelClass, type Mode, type RulesetKey } from '@fogport/content';
import { SPECTATOR, canonical, seatViewer, type Rng, type SeatId, type SeatInit } from '@platform/game-sdk';
import { checkRedaction, seedBytes } from '@platform/game-sdk/testing';
import { CARD_IMPLS } from '../cards/index';
import { run } from '../engine';
import { clearHiddenCache } from '../events';
import type { CardImpl, SkillImpl } from '../registry';
import { SKILL_IMPLS } from '../skills/index';
import { fogport } from '../module';
import { PARAMS } from '../params';
import { sampleWorld } from '../sample';
import { traits } from '../prim/traits';
import type { AreaEntry, FCmd, FEvent, FState, Gender } from '../types';
import { view } from '../view';

// fixture kit（ENGINE_DESIGN §7.1）：建立指定牌面的對局，並提供測試用的指令 helper。
// 預設所有座位都沒有人物（character=null、options=[]）：新內容的 25 位人物都有會干擾的技能，
// 測試要什麼人物就明確指定。無人物座位只存在於測試，fuzz 不會產生。

export interface AreaInit {
  card: string;
  mode?: Mode;
  sender?: SeatId;
  origin?: SeatId;
  via?: AreaEntry['via'];
}

export interface KitOptions {
  ruleset: RulesetKey;
  n: number;
  /** 預設依座位輪流青、琥，沒有游離者 */
  factions?: Faction[];
  /** null＝這個座位沒有人物（測試接縫） */
  chars?: Array<string | null>;
  /** 輕快選人物時的蓋／開；經典依人物設定；固定人物一律翻開 */
  faceUp?: boolean[];
  genders?: Array<Gender | null>;
  /** 開局後每位的手牌（取代發牌） */
  hands?: string[][];
  /** 接下來依序抽到的牌（第一個最先抽） */
  deckTop?: string[];
  /** 牌庫最底的牌（第一個是最底） */
  deckBottom?: string[];
  discard?: string[];
  areas?: AreaInit[][];
  bonds?: Array<{ kind: 'nemesis' | 'employer'; seat: SeatId } | null>;
  extraMission?: Array<string | null>;
  first?: SeatId;
  options?: { revealToEliminated?: boolean };
}

type Pred = (c: CardDef) => boolean;

/** 依條件挑牌，同一個 picker 不會重複挑同一張 */
export function picker(key: RulesetKey) {
  const used = new Set<string>();
  return (pred: Pred = () => true): string => {
    const c = DECKS[key].find((x) => !used.has(x.token) && pred(x));
    if (!c) throw new Error(`picker(${key}): no card matches`);
    used.add(c.token);
    return c.token;
  };
}

// ─── picker 條件（依 traits 篩選） ───
export const single =
  (cls: IntelClass): Pred =>
  (c) =>
    c.intel.classes.length === 1 && c.intel.classes[0] === cls && !c.intel.markers.includes('encrypted');
export const sealedCw: Pred = (c) => c.intel.mode === 'sealed' && c.intel.dir === 'cw';
export const and =
  (...ps: Pred[]): Pred =>
  (c) =>
    ps.every((p) => p(c));
export const effect =
  (a: ActionId): Pred =>
  (c) =>
    c.action === a;
export const isForgery: Pred = (c) => c.intel.classes.includes('forgery');
export const hasColor =
  (cls: IntelClass): Pred =>
  (c) =>
    c.intel.classes.includes(cls);
export const encrypted: Pred = (c) => traits(c.token, 'brisk').encrypted;
/** 不會在 fixture 中被意外打出的填充牌：兩個規則組都有、本核心沒有實作的牌效果 */
export const filler: Pred = effect('resupply');

/** 建立指定牌面的對局，執行到先手玩家的出牌階段（已抽完回合開始的牌） */
export function start(o: KitOptions): FState {
  const params = PARAMS[o.ruleset];
  const seats: SeatInit[] | undefined = o.genders?.map((gender): SeatInit => (gender ? { attributes: { gender } } : { attributes: {} }));
  let s = structuredClone(fogport.setup(params.id, o.options ?? {}, o.n, seedBytes(1), seats));
  const chars = o.chars ?? [];
  const hands = o.hands ?? [];
  const deckTop = o.deckTop ?? [];
  const deckBottom = o.deckBottom ?? [];
  const discard = o.discard ?? [];
  const areas = o.areas ?? [];
  const placed = [...hands.flat(), ...deckTop, ...deckBottom, ...discard, ...areas.flat().map((a) => a.card)];
  if (new Set(placed).size !== placed.length) throw new Error('kit: duplicate card');
  const used = new Set(placed);
  const rest = DECKS[o.ruleset].map((c) => c.token).filter((t) => !used.has(t));
  s.deck = [...deckBottom, ...rest, ...[...deckTop].reverse()];
  s.discard = [...discard];
  s.known = {};
  s.first = o.first ?? 0;
  const taken = new Set(chars.filter((c): c is string => !!c));
  const spare = CHARACTERS.map((c) => c.id as string).filter((c) => !taken.has(c));
  for (const p of s.players) {
    p.identity = { ...p.identity, faction: o.factions?.[p.seat] ?? (p.seat % 2 === 0 ? 'tide' : 'amber') };
    p.hand = [...(hands[p.seat] ?? [])];
    for (const c of p.hand) s.known[c] = [p.seat];
    p.area = (areas[p.seat] ?? []).map((a) => ({
      card: a.card,
      mode: a.mode ?? 'sealed',
      origin: a.origin ?? a.sender ?? (p.seat + 1) % o.n,
      sender: a.sender ?? (p.seat + 1) % o.n,
      via: a.via ?? 'xmit',
      cause: null,
      turn: 0,
    }));
    p.bond = o.bonds?.[p.seat] ?? null;
    p.extraMission = o.extraMission?.[p.seat] ?? null;
    const ch = chars[p.seat] ?? null;
    if (ch) {
      const extra: string[] = [];
      while (extra.length < params.pick - 1) extra.push(spare.shift()!);
      p.options = [ch, ...extra];
    } else {
      p.character = null;
      p.options = [];
    }
  }
  // 沒有人物的座位不參與選人物
  const d = s.decision as { k: 'pick'; waiting: SeatId[] };
  d.waiting = d.waiting.filter((seat) => !!chars[seat]);
  if (!d.waiting.length) {
    s.decision = null;
    s.flow = [{ s: 'pick-done' }];
    run(s, []);
    return s;
  }
  for (const p of s.players) {
    const ch = chars[p.seat];
    if (!ch) continue;
    const def = characterDef(ch);
    const faceUp = o.ruleset === 'brisk' ? def.briskForm === 'fixed' || (o.faceUp?.[p.seat] ?? false) : !def.classicHidden;
    s = act(s, p.seat, { t: 'pick', character: ch, faceUp });
  }
  return s;
}

const lastEvents = new WeakMap<object, FEvent[]>();

/** 套用指令；被拒絕就拋錯並列出合法指令 */
export function act(s: FState, seat: SeatId, cmd: FCmd): FState {
  // 輕快的「選牌之前」回應點（preXmit）：測試直接下 transmit 時先全員略過
  if (cmd.t === 'transmit' && s.decision?.k === 'window' && s.decision.point === 'preXmit') s = passAll(s);
  const r = fogport.apply(s, seat, cmd);
  if (!r.ok) {
    const legal = fogport.legal(view(s, seatViewer(seat)), seat);
    throw new Error(
      `act: seat ${seat} ${canonical(cmd)} → ${r.code}; decision ${canonical(s.decision)}\nlegal:\n  ${legal.map((c) => canonical(c)).join('\n  ')}`,
    );
  }
  lastEvents.set(r.state, r.events);
  return r.state;
}

export function eventsOf(s: FState): FEvent[] {
  return lastEvents.get(s) ?? [];
}

/** 收集一連串 act 的事件 */
export function collect(s: FState, steps: Array<[SeatId, FCmd]>): { state: FState; events: FEvent[] } {
  const events: FEvent[] = [];
  for (const [seat, cmd] of steps) {
    s = act(s, seat, cmd);
    events.push(...eventsOf(s));
  }
  return { state: s, events };
}

/** 發動技能 */
export const skill = (s: FState, seat: SeatId, id: string, args: Omit<Extract<FCmd, { t: 'skill' }>, 't' | 'skill'> = {}): FState =>
  act(s, seat, { t: 'skill', skill: id, ...args });

/** 回答 choose／setup */
export const choose = (s: FState, seat: SeatId, pick: Array<string | number>): FState => act(s, seat, { t: 'choose', pick });

/** 目前是回應窗口時，所有尚未提交的座位依序略過，直到不是窗口為止 */
export function passAll(s: FState, events?: FEvent[]): FState {
  let guard = 0;
  while (s.decision?.k === 'window') {
    const d = s.decision;
    const seat = d.seats.find((x) => !d.subs[x])!;
    s = act(s, seat, { t: 'pass' });
    events?.push(...eventsOf(s));
    if (++guard > 50) throw new Error('passAll: runaway');
  }
  return s;
}

/** 某個窗口（window 或 offer）中，指定座位提交指令，其餘全部略過 */
export function respond(s: FState, subs: Array<[SeatId, FCmd]>, events?: FEvent[]): FState {
  const kind = s.decision?.k;
  if (kind !== 'window' && kind !== 'offer') throw new Error(`respond: not a window (${kind})`);
  const id = (s.decision as { id: string }).id;
  const open = () => {
    const cur = s.decision;
    return cur && (cur.k === 'window' || cur.k === 'offer') && cur.id === id ? cur : null;
  };
  for (const [seat, cmd] of subs) {
    s = act(s, seat, cmd);
    events?.push(...eventsOf(s));
  }
  for (let cur = open(); cur; cur = open()) {
    const seat = cur.seats.find((x) => !cur.subs[x])!;
    s = act(s, seat, { t: 'pass' });
    events?.push(...eventsOf(s));
  }
  return s;
}

/** offer 窗口：指定誰發動什麼，其他人略過 */
export const offerAll = (s: FState, decisions: Array<[SeatId, FCmd]>, events?: FEvent[]): FState => {
  if (s.decision?.k !== 'offer') throw new Error(`offerAll: not an offer (${s.decision?.k})`);
  return respond(s, decisions, events);
};

/** 依逾時預設一直往下走，直到條件成立（或對局結束、超過步數） */
export function stepUntil(s: FState, pred: (s: FState) => boolean, maxSteps = 200): FState {
  for (let i = 0; i < maxSteps && !pred(s) && !s.end; i++) {
    const p = fogport.pending(s)[0];
    if (!p) break;
    s = act(s, p.seat, fogport.onTimeout(s, p));
  }
  return s;
}

/**
 * 蓋著人物的技能 id 出現在任何 viewer（含觀戰者）收到的事件裡就算洩漏。
 * SDK 的事件檢查會把「觀戰者也收到的 token」視為這批事件中公開（D-SDK-03），抓不到 B2 這種對所有人公開的洩漏；
 * 技能 id 沒有「先公開、又藏回去」的合法情況（人物一旦公開就不再列為隱藏），所以這裡不套用那條例外。
 */
export function skillLeaks(m: typeof fogport, s: FState, events: FEvent[]): Array<{ viewer: string; factId: string }> {
  const out: Array<{ viewer: string; factId: string }> = [];
  const facts = m.hiddenFacts(s).filter((f) => f.id.startsWith('skill:'));
  if (!facts.length || !events.length) return out;
  const viewers = [SPECTATOR, ...Array.from({ length: s.n }, (_, i) => seatViewer(i))];
  for (const v of viewers) {
    const json = JSON.stringify(events.map((e) => m.redact(e, v)).filter((e) => e !== null));
    for (const f of facts) {
      if (v.kind === 'seat' && f.visibleTo.includes(v.seat)) continue;
      if (json.includes(JSON.stringify(f.token))) out.push({ viewer: v.kind === 'seat' ? `seat:${v.seat}` : v.kind, factId: f.id });
    }
  }
  return out;
}

/** 對每個座位與觀戰者跑一次 SDK 的隱藏資訊掃描（SDK-INV-06）＋技能 id 的嚴格事件檢查；有洩漏就拋錯。m 可換成故意改壞的模組，用來驗證偵測能力 */
export function findLeaks(s: FState, events: FEvent[] = [], m: typeof fogport = fogport) {
  return [...checkRedaction(m, s, { seatCount: s.n, events }), ...skillLeaks(m, s, events)];
}

export function assertNoLeak(s: FState, events: FEvent[] = []): void {
  const leaks = findLeaks(s, events);
  if (leaks.length) throw new Error(`leak: ${JSON.stringify(leaks.slice(0, 5))}`);
}

export const legalFor = (s: FState, seat: SeatId) => fogport.legal(view(s, seatViewer(seat)), seat);
export const hasLegal = (s: FState, seat: SeatId, cmd: FCmd) => legalFor(s, seat).some((c) => canonical(c) === canonical(cmd));
/** 這個座位目前有沒有任何一個指定技能的 legal 指令 */
export const hasSkill = (s: FState, seat: SeatId, id: string) => legalFor(s, seat).some((c) => c.t === 'skill' && c.skill === id);

/**
 * 在 state 的副本上直接呼叫原語（f），再把它推入的流程步驟跑完（run）。
 * 用於原語單元測試：原語只改 state、推事件與流程，不開 decision，所以要在這裡把流程排乾。
 */
export function exec(s: FState, f: (t: FState, ev: FEvent[]) => void): { state: FState; events: FEvent[] } {
  const t = structuredClone(s);
  const events: FEvent[] = [];
  t.decision = null;
  f(t, events);
  run(t, events);
  return { state: t, events };
}

/**
 * B10：依 seat 的 view 抽一個世界，檢查它與 view 一致（不可區分性），
 * 並確認 view 中的合法指令在抽樣世界裡都能套用（抽樣後仍能繼續模擬）。回傳抽樣世界
 */
export function assertSampleContinues(s: FState, seat: SeatId, r: Rng, apply = 3): FState {
  const v = view(s, seatViewer(seat));
  const w = sampleWorld(v, seat, r);
  const again = canonical(view(w, seatViewer(seat)));
  if (canonical(v) !== again) throw new Error(`sampleWorld: view differs\n${canonical(v)}\n${again}`);
  for (const c of fogport.legal(v, seat).slice(0, apply)) {
    const res = fogport.apply(structuredClone(w), seat, c);
    if (!res.ok) throw new Error(`sampleWorld: ${canonical(c)} rejected (${res.code})`);
  }
  return w;
}

/** 原語推入的流程步驟（尚未執行），依執行順序由先到後 */
export const pendingSteps = (t: FState, n = 8) => [...t.flow].reverse().slice(0, n);

/**
 * 測試用：暫時替換（或新增）技能實作，回傳還原函式。用來驗證核心的訂閱、排序與管線，
 * 不必等批次實作；測試結束一定要呼叫還原函式。
 */
export function withSkillImpls(impls: Partial<Record<SkillEffect, SkillImpl>>): () => void {
  const table = SKILL_IMPLS as Record<string, SkillImpl | undefined>;
  const saved = Object.keys(impls).map((k) => [k, table[k]] as const);
  Object.assign(table, impls);
  clearHiddenCache();
  return () => {
    for (const [k, v] of saved) {
      if (v) table[k] = v;
      else delete table[k];
    }
    clearHiddenCache();
  };
}

/** 測試用：暫時替換牌效果實作（例如 2b 尚未實作的牌），回傳還原函式 */
export function withCardImpls(impls: Partial<Record<ActionId, Partial<CardImpl>>>): () => void {
  const table = CARD_IMPLS as Record<string, CardImpl>;
  const saved = Object.keys(impls).map((k) => [k, table[k]!] as const);
  for (const [k, v] of Object.entries(impls)) table[k] = { ...table[k]!, todo: false, ...v } as CardImpl;
  return () => {
    for (const [k, v] of saved) table[k] = v;
  };
}
