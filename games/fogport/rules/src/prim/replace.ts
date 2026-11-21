import type { Mode } from '@fogport/content';
import { cardDef } from '@fogport/content';
import type { SeatId } from '@platform/game-sdk';
import type { FEvent, FState } from '../types';
import { allSeats, ensureDeck, isEncrypted, push, removeFromHand, toDiscard, union } from '../util';
import { restartXmit } from './back';

// 原語 3：替換情報（傳遞中的、情報區的、與牌庫頂的）。

export interface ReplaceOpts {
  /** 替換者：成為責任歸屬（D-RULE-15） */
  by: SeatId;
  /** 換上後的朝向；省略＝維持 */
  faceUp?: boolean;
  /** 換上後的傳遞方式；省略＝維持（輕快換單改成明傳） */
  mode?: Mode;
  /** 方向維持不變；false＝改用換上那張牌的印刷方向 */
  keepDir: boolean;
  /** true＝重新傳遞：Xmit.id 遞增，從傳出者開始（由後續步驟接手） */
  restart: boolean;
  /** 換下的牌去哪：手牌（替換者）、棄牌堆、牌庫底 */
  outTo: 'hand' | 'discard' | 'deckBottom';
}

/** 放進牌庫的牌：記下知道它的人（空＝沒有人），回傳同一份名單 */
function setDeckKnown(s: FState, token: string, who: SeatId[]): SeatId[] {
  const k = [...new Set(who)].sort((a, b) => a - b);
  if (k.length) s.known[token] = k;
  else delete s.known[token];
  return [...k];
}

/** 傳遞中的情報換成替換者手上的 inCard。回傳 false 並送出 fizzle＝沒有傳遞或牌不在手上 */
export function replaceXmit(s: FState, inCard: string, o: ReplaceOpts, ev: FEvent[]): boolean {
  const x = s.xmit;
  const p = s.players[o.by]!;
  if (!x || !p.hand.includes(inCard)) {
    ev.push({ t: 'fizzle', item: null, skill: null, reason: x ? 'ref-gone' : 'xmit-gone' });
    return false;
  }
  const out = x.card;
  const before = s.known[out] ?? [];
  const wasFaceUp = x.faceUp;
  removeFromHand(p, inCard);
  x.card = inCard;
  x.origin = o.by;
  if (o.mode) x.mode = o.mode;
  if (o.faceUp !== undefined) x.faceUp = o.faceUp;
  else if (o.mode === 'open') x.faceUp = true;
  if (!o.keepDir) x.dir = cardDef(inCard).intel.dir;
  if (x.faceUp) delete s.known[inCard];
  else s.known[inCard] = [o.by];

  // 換下的牌：公開過（明的）大家都知道；否則只有原本知道的人（進替換者手牌時再加上替換者）
  let outTo: SeatId[];
  if (o.outTo === 'hand') {
    p.hand.push(out);
    s.known[out] = wasFaceUp ? allSeats(s) : union(before, [o.by]);
    outTo = s.known[out]!;
  } else if (o.outTo === 'discard') {
    toDiscard(s, out);
    outTo = allSeats(s);
  } else {
    s.deck.unshift(out);
    outTo = setDeckKnown(s, out, wasFaceUp ? allSeats(s) : before);
  }
  ev.push({ t: 'replace', zone: 'xmit', seat: o.by, out, in: inCard, faceUp: x.faceUp, outTo, outPublic: wasFaceUp || o.outTo === 'discard' });
  if (o.restart) restartXmit(s, ev);
  return true;
}

/**
 * 情報區換位：兩張都不能是加密牌；不算收下，不觸發收下／獲得，但要重新判定。
 * 連同來源、責任歸屬一起換位。
 */
export function swapArea(
  s: FState,
  a: { seat: SeatId; card: string },
  b: { seat: SeatId; card: string },
  by: SeatId,
  ev: FEvent[],
): boolean {
  const pa = s.players[a.seat]!;
  const pb = s.players[b.seat]!;
  const ia = pa.area.findIndex((e) => e.card === a.card);
  const ib = pb.area.findIndex((e) => e.card === b.card);
  if (ia < 0 || ib < 0 || !pa.alive || !pb.alive || isEncrypted(s, a.card) || isEncrypted(s, b.card)) {
    ev.push({ t: 'fizzle', item: null, skill: null, reason: ia < 0 || ib < 0 ? 'ref-gone' : 'encrypted' });
    return false;
  }
  const ea = pa.area[ia]!;
  const eb = pb.area[ib]!;
  pa.area[ia] = eb;
  pb.area[ib] = ea;
  ev.push({ t: 'area-move', from: a.seat, to: b.seat, card: a.card, toZone: 'area' }, { t: 'area-move', from: b.seat, to: a.seat, card: b.card, toZone: 'area' });
  push(s, { s: 'check', by, cause: { kind: 'rule', seat: by, id: null } });
  return true;
}

/** 傳遞中的情報與牌庫頂互換（保持朝向）。責任歸屬改成替換者 */
export function swapXmitWithDeckTop(s: FState, by: SeatId, ev: FEvent[]): boolean {
  const x = s.xmit;
  if (!x) {
    ev.push({ t: 'fizzle', item: null, skill: null, reason: 'xmit-gone' });
    return false;
  }
  if (!s.deck.length && !s.discard.length) {
    ev.push({ t: 'fizzle', item: null, skill: null, reason: 'cond' });
    return false;
  }
  // 先洗牌再換，避免換入的牌之後又被洗回棄牌堆
  ensureDeck(s, 1, ev);
  const top = s.deck.pop()!;
  const out = x.card;
  const before = s.known[out] ?? [];
  s.deck.push(out);
  // 換到牌庫頂的牌：明的大家都知道；暗的只有原本知道的人
  const outTo = setDeckKnown(s, out, x.faceUp ? allSeats(s) : before);
  x.card = top;
  x.origin = by;
  // 換上的牌：暗的由替換者知道（之前檢視過牌庫頂的人也仍知道）
  if (x.faceUp) delete s.known[top];
  else s.known[top] = union(s.known[top] ?? [], [by]);
  ev.push({ t: 'replace', zone: 'xmit', seat: by, out, in: top, faceUp: x.faceUp, outTo, outPublic: x.faceUp });
  return true;
}
