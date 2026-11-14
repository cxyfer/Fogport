import { DECKS, characterDef, type CardDef, type Faction, type Mode, type RulesetKey } from '@fogport/content';
import { canonical, seatViewer, type SeatId } from '@platform/game-sdk';
import { seedBytes } from '@platform/game-sdk/testing';
import { fogport } from '../module';
import { PARAMS } from '../params';
import type { FCmd, FEvent, FState } from '../types';
import { view } from '../view';

/** fixture 預設人物：開局蓋著、被動技能不生效，避免干擾規則測試 */
const QUIET_CHARS = ['h01', 'h03', 'h05', 'h09', 'h10', 'h13', 'h15', 'h17', 'h19'];

export interface KitOptions {
  ruleset: RulesetKey;
  n: number;
  /** 預設依座位輪流青、琥，沒有游離者 */
  factions?: Faction[];
  chars?: string[];
  /** 輕快選人物時的蓋／開；經典依人物設定 */
  faceUp?: boolean[];
  /** 開局後每位的手牌（取代發牌） */
  hands?: string[][];
  /** 接下來依序抽到的牌（第一個最先抽） */
  deckTop?: string[];
  areas?: Array<Array<{ card: string; mode?: Mode; sender?: SeatId }>>;
  first?: SeatId;
  options?: { revealToEliminated?: boolean };
}

/** 依條件挑牌，同一個 picker 不會重複挑同一張 */
export function picker(key: RulesetKey) {
  const used = new Set<string>();
  return (pred: (c: CardDef) => boolean = () => true): string => {
    const c = DECKS[key].find((x) => !used.has(x.token) && pred(x));
    if (!c) throw new Error(`picker(${key}): no card matches`);
    used.add(c.token);
    return c.token;
  };
}

/** 建立指定牌面的對局，執行到先手玩家的出牌階段（已抽完回合開始的牌） */
export function start(o: KitOptions): FState {
  const params = PARAMS[o.ruleset];
  let s = fogport.setup(params.id, o.options ?? {}, o.n, seedBytes(1));
  s = structuredClone(s);
  const chars = o.chars ?? QUIET_CHARS.slice(0, o.n);
  const hands = o.hands ?? [];
  const deckTop = o.deckTop ?? [];
  const areas = o.areas ?? [];
  const used = new Set([...hands.flat(), ...deckTop, ...areas.flat().map((a) => a.card)]);
  if (used.size !== hands.flat().length + deckTop.length + areas.flat().length) throw new Error('kit: duplicate card');
  const rest = DECKS[o.ruleset].map((c) => c.token).filter((t) => !used.has(t));
  s.deck = [...rest, ...[...deckTop].reverse()];
  s.discard = [];
  s.known = {};
  s.first = o.first ?? 0;
  const taken = new Set(chars);
  const spare = QUIET_CHARS.concat(Array.from({ length: 21 }, (_, i) => `h${String(i + 1).padStart(2, '0')}`)).filter(
    (c) => !taken.has(c),
  );
  for (const p of s.players) {
    p.identity = { ...p.identity, faction: o.factions?.[p.seat] ?? (p.seat % 2 === 0 ? 'tide' : 'amber') };
    p.hand = [...(hands[p.seat] ?? [])];
    for (const c of p.hand) s.known[c] = [p.seat];
    p.area = (areas[p.seat] ?? []).map((a) => ({
      card: a.card,
      mode: a.mode ?? 'sealed',
      origin: a.sender ?? (p.seat + 1) % o.n,
      sender: a.sender ?? (p.seat + 1) % o.n,
    }));
    const extra: string[] = [];
    while (extra.length < params.pick - 1) extra.push(spare.shift()!);
    p.options = [chars[p.seat]!, ...extra];
  }
  for (const p of s.players) {
    const ch = chars[p.seat]!;
    const faceUp = o.ruleset === 'brisk' ? (o.faceUp?.[p.seat] ?? false) : !characterDef(ch).classicHidden;
    s = act(s, p.seat, { t: 'pick', character: ch, faceUp });
  }
  return s;
}

export interface Acted extends FState {
  /** 最近一次 act 的事件 */
  readonly __events?: FEvent[];
}

const lastEvents = new WeakMap<object, FEvent[]>();

/** 套用指令；被拒絕就拋錯並列出合法指令 */
export function act(s: FState, seat: SeatId, cmd: FCmd): FState {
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

/** 某個窗口中，指定座位提交回應，其餘全部略過 */
export function respond(s: FState, subs: Array<[SeatId, FCmd]>, events?: FEvent[]): FState {
  if (s.decision?.k !== 'window') throw new Error(`respond: not a window (${s.decision?.k})`);
  const d = s.decision;
  const id = d.id;
  for (const [seat, cmd] of subs) {
    s = act(s, seat, cmd);
    events?.push(...eventsOf(s));
  }
  while (s.decision?.k === 'window' && s.decision.id === id) {
    const cur = s.decision;
    const seat = cur.seats.find((x) => !cur.subs[x])!;
    s = act(s, seat, { t: 'pass' });
    events?.push(...eventsOf(s));
  }
  return s;
}

export const legalFor = (s: FState, seat: SeatId) => fogport.legal(view(s, seatViewer(seat)), seat);
export const hasLegal = (s: FState, seat: SeatId, cmd: FCmd) =>
  legalFor(s, seat).some((c) => canonical(c) === canonical(cmd));
