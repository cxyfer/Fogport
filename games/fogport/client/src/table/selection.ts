import type { Dir, Mode } from '@fogport/content';
import type { FCmd } from '@fogport/rules';
import type { SeatId } from '@platform/game-sdk';

/**
 * 由合法指令清單驅動的操作流程（D-UI-03）：
 * 玩家逐步選定「牌或技能 → 選項／目標／情報／方向／傳遞方式／支付的牌」，每一步都只留下仍然合法的指令，
 * 剩一個時才能送出。UI 不自己判斷規則，所以規則怎麼改都不會讓畫面允許非法操作。
 */
export interface Draft {
  t?: FCmd['t'];
  card?: string;
  skill?: string;
  /** 已選的目標（多目標技能逐個累加） */
  targets?: SeatId[];
  ref?: string;
  dir?: Dir;
  mode?: Mode;
  opt?: string;
  /** 技能要支付的手牌（逐張選） */
  cards?: string[];
}

export type Need =
  | { kind: 'none' }
  | { kind: 'ready'; cmd: FCmd }
  | { kind: 'ref'; options: Array<{ target: SeatId; ref: string }> }
  | { kind: 'target'; seats: SeatId[] }
  | { kind: 'dir'; dirs: Dir[] }
  | { kind: 'mode'; modes: Mode[] }
  | { kind: 'opt'; options: string[] }
  | { kind: 'cards'; count: number; options: string[] }
  | { kind: 'choose'; cmds: FCmd[] };

interface Loose {
  t: string;
  card?: string;
  skill?: string;
  targets?: number[];
  ref?: string;
  dir?: string;
  mode?: string;
  opt?: string;
  cards?: string[];
}

const loose = (c: FCmd) => c as unknown as Loose;

const targetList = (c: Loose): number[] => c.targets ?? [];

export function compatible(cmd: FCmd, d: Draft): boolean {
  const c = loose(cmd);
  if (d.t !== undefined && c.t !== d.t) return false;
  for (const k of ['card', 'skill', 'ref', 'dir', 'mode', 'opt'] as const) {
    if (d[k] !== undefined && c[k] !== d[k]) return false;
  }
  if (d.targets?.length && !d.targets.every((t) => targetList(c).includes(t))) return false;
  if (d.cards?.length) {
    if (!c.cards) return false;
    if (!d.cards.every((x) => c.cards!.includes(x))) return false;
  }
  return true;
}

export function candidates(legal: FCmd[], d: Draft): FCmd[] {
  return legal.filter((c) => compatible(c, d));
}

const distinct = <T>(xs: T[]): T[] => [...new Set(xs)];

/**
 * 根據目前草稿，決定下一步要玩家選什麼。順序：
 * 情報（ref，通常同時決定目標）→ 選項（opt）→ 傳遞方式（mode）→ 目標（targets）→ 方向（dir）→ 支付牌（cards）。
 */
export function refine(legal: FCmd[], d: Draft): Need {
  const cs = candidates(legal, d);
  if (!cs.length) return { kind: 'none' };
  if (cs.length === 1) return { kind: 'ready', cmd: cs[0]! };
  const L = cs.map(loose);

  // 情報（ref）決定了目標座位，所以先問情報
  const refs = distinct(L.map((c) => c.ref).filter((x): x is string => x !== undefined));
  if (refs.length > 1) {
    const seen = new Set<string>();
    const options: Array<{ target: SeatId; ref: string }> = [];
    for (const c of L) {
      if (c.ref === undefined) continue;
      const target = targetList(c)[0] ?? -1;
      const key = `${target}|${c.ref}`;
      if (seen.has(key)) continue;
      seen.add(key);
      options.push({ target, ref: c.ref });
    }
    return { kind: 'ref', options };
  }

  // 選項先於目標：例如「全體」與「指定一人」兩種 opt 的目標欄位不同
  const opts = distinct(L.map((c) => c.opt).filter((x): x is string => x !== undefined));
  if (opts.length > 1) return { kind: 'opt', options: opts };

  const modes = distinct(L.map((c) => c.mode).filter((x): x is Mode => x === 'sealed' || x === 'open' || x === 'courier'));
  if (modes.length > 1) return { kind: 'mode', modes };

  const picked = new Set(d.targets ?? []);
  const allHaveTargets = L.every((c) => targetList(c).length > 0);
  const targetSeats = distinct(L.flatMap(targetList)).filter((s) => !picked.has(s));
  if (allHaveTargets && targetSeats.length > 0) return { kind: 'target', seats: targetSeats.sort((a, b) => a - b) };

  const dirs = distinct(L.map((c) => c.dir).filter((x): x is Dir => x === 'cw' || x === 'ccw'));
  if (dirs.length > 1) return { kind: 'dir', dirs };

  const pays = L.filter((c) => c.cards);
  if (pays.length === L.length && pays.length > 1) {
    const count = pays[0]!.cards!.length;
    const options = distinct(pays.flatMap((c) => c.cards!)).filter((x) => !d.cards?.includes(x));
    return { kind: 'cards', count: count - (d.cards?.length ?? 0), options };
  }
  return { kind: 'choose', cmds: cs };
}

/** 這張手牌是否出現在任何合法指令裡（手牌高亮） */
export function cardUsable(legal: FCmd[], card: string): boolean {
  return legal.some((c) => loose(c).card === card);
}

/** 不需要選牌的指令（按鈕列）：結束、翻開、略過、收下、拒收 */
export function simpleCommands(legal: FCmd[]): FCmd[] {
  return legal.filter((c) => c.t === 'end' || c.t === 'reveal' || c.t === 'pass' || c.t === 'accept' || c.t === 'reject');
}

/**
 * 草稿還是空的時候，沒有牌、技能可以點的其他指令（例如開始時的選項）：直接列成按鈕。
 * 牌與技能類的指令不放在這裡，避免同一個操作出現兩次；choose／discard 有自己的面板。
 */
export function looseCommands(legal: FCmd[]): FCmd[] {
  const simple = new Set(simpleCommands(legal));
  return legal.filter((c) => {
    const l = loose(c);
    return !simple.has(c) && c.t !== 'choose' && c.t !== 'discard' && c.t !== 'pick' && l.card === undefined && l.skill === undefined;
  });
}

export function skillIds(legal: FCmd[]): string[] {
  return distinct(legal.filter((c): c is Extract<FCmd, { t: 'skill' }> => c.t === 'skill').map((c) => c.skill));
}

/** 點一張手牌時的草稿：如果正在選技能的支付牌，就加進 cards */
export function clickCard(legal: FCmd[], d: Draft, card: string): Draft {
  const need = refine(legal, d);
  if (need.kind === 'cards' && need.options.includes(card)) return { ...d, cards: [...(d.cards ?? []), card] };
  if (d.card === card) return {};
  if (!cardUsable(legal, card)) return d;
  return { card };
}

/** 點一個座位時的草稿：多目標技能可以繼續點下一個 */
export function clickSeat(legal: FCmd[], d: Draft, seat: SeatId): Draft | null {
  const need = refine(legal, d);
  if (need.kind === 'target' && need.seats.includes(seat)) return { ...d, targets: [...(d.targets ?? []), seat] };
  return null;
}
