import type { Dir } from '@fogport/content';
import type { FCmd } from '@fogport/rules';
import type { SeatId } from '@platform/game-sdk';

/**
 * 由合法指令清單驅動的操作流程（D-UI-03）：
 * 玩家逐步選定「牌或技能 → 目標／情報／方向／支付的牌」，每一步都只留下仍然合法的指令，
 * 剩一個時才能送出。UI 不自己判斷規則，所以規則怎麼改都不會讓畫面允許非法操作。
 */
export interface Draft {
  t?: FCmd['t'];
  card?: string;
  skill?: string;
  target?: SeatId;
  ref?: string;
  dir?: Dir;
  /** 技能要支付的手牌（逐張選） */
  cards?: string[];
}

export type Need =
  | { kind: 'none' }
  | { kind: 'ready'; cmd: FCmd }
  | { kind: 'ref'; options: Array<{ target: SeatId; ref: string }> }
  | { kind: 'target'; seats: SeatId[] }
  | { kind: 'dir'; dirs: Dir[] }
  | { kind: 'cards'; count: number; options: string[] }
  | { kind: 'choose'; cmds: FCmd[] };

type Loose = Partial<Record<'card' | 'skill' | 'target' | 'ref' | 'dir', string | number>> & { t: string; cards?: string[] };

const loose = (c: FCmd) => c as unknown as Loose;

export function compatible(cmd: FCmd, d: Draft): boolean {
  const c = loose(cmd);
  if (d.t !== undefined && c.t !== d.t) return false;
  for (const k of ['card', 'skill', 'target', 'ref', 'dir'] as const) {
    if (d[k] !== undefined && c[k] !== d[k]) return false;
  }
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

/** 根據目前草稿，決定下一步要玩家選什麼 */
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
      const key = `${c.target}|${c.ref}`;
      if (seen.has(key)) continue;
      seen.add(key);
      options.push({ target: (c.target as number | undefined) ?? -1, ref: c.ref as string });
    }
    return { kind: 'ref', options };
  }
  const targets = distinct(L.map((c) => c.target).filter((x): x is number => typeof x === 'number'));
  if (targets.length > 1) return { kind: 'target', seats: targets.sort((a, b) => a - b) };
  const dirs = distinct(L.map((c) => c.dir).filter((x): x is Dir => x === 'cw' || x === 'ccw'));
  if (dirs.length > 1) return { kind: 'dir', dirs };
  const pays = L.filter((c) => c.cards);
  if (pays.length > 1) {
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
 * 草稿還是空的時候，沒有牌、技能可以點、也不是簡單指令的其他指令（例如指定繼承者）：直接列成按鈕。
 * 牌與技能類的指令不放在這裡，避免同一個操作出現兩次。
 */
export function looseCommands(legal: FCmd[]): FCmd[] {
  const simple = new Set(simpleCommands(legal));
  return legal.filter((c) => {
    const l = loose(c);
    return !simple.has(c) && c.t !== 'pick' && l.card === undefined && l.skill === undefined;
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

export function clickSeat(legal: FCmd[], d: Draft, seat: SeatId): Draft | null {
  const need = refine(legal, d);
  if (need.kind === 'target' && need.seats.includes(seat)) return { ...d, target: seat };
  return null;
}
