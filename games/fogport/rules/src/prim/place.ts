import type { SeatId } from '@platform/game-sdk';
import { cardDef, type Mode } from '@fogport/content';
import { intelEffectStep, mkTrig } from '../events';
import { triggersBeforeCheck } from '../mods';
import type { CauseRef, FEvent, FState, Step } from '../types';
import { ensureDeck, isEncrypted, push, removeFromHand } from '../util';
import { takeBottom, takeFromLook } from './deck';

// 原語 1：直接收下／放置。統一的「放置情報」入口：從來源移除 → 面朝上放進情報區 → 事件 → 判定。
// 輕快的「直接收下」＝收下（觸發收下類技能）；經典的「放到面前」只觸發「獲得」類。

export type PlaceZone = 'hand' | 'deckTop' | 'deckBottom' | 'discard' | 'xmit' | 'area' | 'look';

export interface PlaceSrc {
  /** deckTop／deckBottom 不需要指定牌 */
  card?: string;
  from: PlaceZone;
  /** hand／area＝持有者；look＝檢視者（-1＝公開展示區） */
  owner?: SeatId;
}

export interface PlaceOpts {
  /** 放置者（親手） */
  by: SeatId;
  via: 'direct' | 'place';
  cause: CauseRef | null;
  /** 只有呼叫端要自己控制判定時機（例如迷霧：全部放完再判定一次）才設 */
  deferCheck?: boolean;
  /** 收下後的傳遞方式（c05.b1「以暗傳直接收下」）；省略＝牌面印的 */
  mode?: Mode;
}

function takeFrom(s: FState, src: PlaceSrc, ev: FEvent[]): string | null {
  switch (src.from) {
    case 'hand': {
      const p = s.players[src.owner!]!;
      if (!src.card || !p.hand.includes(src.card)) return null;
      removeFromHand(p, src.card);
      delete s.known[src.card];
      return src.card;
    }
    case 'deckTop':
      ensureDeck(s, 1, ev);
      return s.deck.pop() ?? null;
    case 'deckBottom':
      return takeBottom(s, ev);
    case 'discard': {
      const i = src.card ? s.discard.lastIndexOf(src.card) : -1;
      if (i < 0) return null;
      return s.discard.splice(i, 1)[0]!;
    }
    case 'xmit': {
      const x = s.xmit;
      if (!x || (src.card && x.card !== src.card)) return null;
      s.xmit = null;
      return x.card;
    }
    case 'area': {
      const p = s.players[src.owner!]!;
      const i = p.area.findIndex((e) => e.card === src.card);
      if (i < 0) return null;
      return p.area.splice(i, 1)[0]!.card;
    }
    case 'look':
      return src.card && takeFromLook(s, src.owner ?? -1, src.card) ? src.card : null;
  }
}

/** 來源是否可以被拿走：加密的情報不能從情報區移出 */
export function canTake(s: FState, src: PlaceSrc): boolean {
  if (src.from === 'area') return !!src.card && !isEncrypted(s, src.card) && s.players[src.owner!]!.area.some((e) => e.card === src.card);
  return true;
}

/**
 * 把牌放進 to 的情報區。任一張不可行（目標已出局、來源沒有那張牌、加密）就整批不做並送出 fizzle，回傳 false。
 * 成功時推入：收下事件（直接收下）、獲得事件，以及一次判定（deferCheck 時由呼叫端判定）。
 */
export function placeIntel(s: FState, to: SeatId, cards: PlaceSrc[], o: PlaceOpts, ev: FEvent[]): boolean {
  const dest = s.players[to]!;
  const fail = (reason: string): false => {
    ev.push({ t: 'fizzle', item: null, skill: null, reason });
    return false;
  };
  if (!dest.alive) return fail('target-out');
  for (const src of cards) {
    if (src.from === 'area' && isEncrypted(s, src.card!)) return fail('encrypted');
    if (src.from === 'hand' && !s.players[src.owner!]!.hand.includes(src.card ?? '')) return fail('ref-gone');
    if (src.from === 'area' && !canTake(s, src)) return fail('ref-gone');
  }
  const placed: string[] = [];
  for (const src of cards) {
    const c = takeFrom(s, src, ev);
    if (c === null) continue;
    placed.push(c);
    const cls = cardDef(c).intel.classes;
    dest.area.push({ card: c, mode: o.mode ?? cardDef(c).intel.mode, origin: o.by, sender: o.by, via: o.via, cause: o.cause, turn: s.turn });
    if (cls.includes('forgery')) dest.gainedThisTurn.push(c);
    delete s.known[c];
  }
  if (!placed.length) return fail('ref-gone');
  ev.push({ t: 'place', seat: to, cards: placed, by: o.by, via: o.via, cause: o.cause });

  const emits: Step[] = [];
  if (o.via === 'direct')
    for (const c of placed)
      emits.push({
        s: 'emit',
        trig: mkTrig('received', { seat: to, card: c, cards: [c], sender: o.by, origin: o.by, by: o.by, via: 'direct', cls: cardDef(c).intel.classes }),
      });
  emits.push({
    s: 'emit',
    trig: mkTrig('gained', { seat: to, by: o.by, cards: placed, card: placed[0]!, via: o.via, cls: [...new Set(placed.flatMap((c) => cardDef(c).intel.classes))] }),
  });
  const check: Step = { s: 'check', by: o.by === to ? null : o.by, cause: o.cause ?? { kind: 'rule', seat: o.by, id: null } };
  // 直接收下（＝收下）也套用收下當情報的牌效果（布告）
  const intel = o.via === 'direct' ? placed.map((c) => intelEffectStep(to, c)).filter((x): x is Step => !!x) : [];
  if (o.deferCheck) push(s, ...intel, ...emits);
  else if (triggersBeforeCheck(s, to)) push(s, ...emits, check, ...intel);
  else push(s, check, ...intel, ...emits);
  return true;
}

/** 偽報（含經典的青＋偽、琥＋偽） */
export const isForgeryCard = (token: string): boolean => cardDef(token).intel.classes.includes('forgery');

/** 某個來源中可當偽報放置的牌 */
export function forgeryOptions(s: FState, zone: 'hand' | 'discard' | 'look', owner: SeatId): string[] {
  const pool = zone === 'hand' ? s.players[owner]!.hand : zone === 'discard' ? s.discard : (s.looks.find((l) => l.seat === owner)?.cards ?? []);
  return [...new Set(pool.filter(isForgeryCard))];
}

/**
 * 原語 2：放偽報給他人（多張視為同時放置，只判定一次）。選牌由呼叫端的 ask 完成，這裡只負責放置。
 * 來源張數不足時能放幾張就放幾張：呼叫端傳入的 cards 已經是選好的牌。
 */
export function placeForgeries(
  s: FState,
  to: SeatId,
  cards: string[],
  zone: 'hand' | 'discard' | 'look',
  owner: SeatId,
  o: PlaceOpts,
  ev: FEvent[],
): boolean {
  const legal = cards.filter(isForgeryCard);
  if (!legal.length) return false;
  return placeIntel(s, to, legal.map((card) => ({ card, from: zone, owner })), o, ev);
}
