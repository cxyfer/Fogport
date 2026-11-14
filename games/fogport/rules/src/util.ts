import {
  cardDef,
  characterDef,
  passiveSkill,
  type CardDef,
  type CharacterDef,
  type Dir,
  type PassiveEffect,
} from '@fogport/content';
import { makeRng, type SeatId } from '@platform/game-sdk';
import { paramsById, type RulesetParams } from './params';
import type { AreaEntry, FEvent, FState, PState, Step } from './types';

export const P = (s: { rulesetId: string }): RulesetParams => paramsById(s.rulesetId);

export const card = (token: string): CardDef => cardDef(token);

export function charOf(p: { character: string | null }): CharacterDef | null {
  return p.character ? characterDef(p.character) : null;
}

export function allSeats(s: { n: number }): SeatId[] {
  return Array.from({ length: s.n }, (_, i) => i);
}

export function stepSeat(seat: SeatId, dir: Dir, n: number): SeatId {
  return dir === 'cw' ? (seat + 1) % n : (seat + n - 1) % n;
}

/** 從 from 的下一位開始，依方向列出所有座位，from 自己排最後 */
export function seatsFrom(from: SeatId, dir: Dir, n: number): SeatId[] {
  const out: SeatId[] = [];
  let x = from;
  for (let i = 0; i < n; i++) {
    x = stepSeat(x, dir, n);
    out.push(x);
  }
  return out;
}

export function nextAlive(s: { n: number; players: Array<{ alive: boolean }> }, from: SeatId, dir: Dir = 'cw'): SeatId {
  for (const x of seatsFrom(from, dir, s.n)) if (s.players[x]!.alive) return x;
  return from;
}

export function aliveSeats(s: { players: Array<{ alive: boolean; seat: SeatId }> }): SeatId[] {
  return s.players.filter((p) => p.alive).map((p) => p.seat);
}

/** 存活玩家之間的相鄰關係 */
export function adjacent(s: { n: number; players: Array<{ alive: boolean }> }, a: SeatId, b: SeatId): boolean {
  if (a === b) return false;
  return nextAlive(s, a, 'cw') === b || nextAlive(s, a, 'ccw') === b;
}

/** 被動技能只在人物翻開、而且玩家存活時生效（D-RULE-05） */
export function passiveOn(p: PState, effect: PassiveEffect): boolean {
  if (!p.alive || !p.faceUp) return false;
  const c = charOf(p);
  return !!c && passiveSkill(c)?.effect === effect;
}

export function counts(area: AreaEntry[]) {
  let tide = 0;
  let amber = 0;
  let forgery = 0;
  let compound = 0;
  let trueCards = 0;
  for (const e of area) {
    const cls = card(e.card).intel.classes;
    if (cls.includes('tide')) tide++;
    if (cls.includes('amber')) amber++;
    if (cls.includes('forgery')) forgery++;
    if (cls.length > 1) compound++;
    if (cls.includes('tide') || cls.includes('amber')) trueCards++;
  }
  return { tide, amber, forgery, compound, trueCards, total: area.length };
}

export function isEncrypted(s: { rulesetId: string }, token: string): boolean {
  return P(s).markers && card(token).intel.markers.includes('encrypted');
}

export function push(s: FState, ...steps: Step[]): void {
  // 依參數順序執行：最先執行的放在陣列最後
  for (let i = steps.length - 1; i >= 0; i--) s.flow.push(steps[i]!);
}

export function rng(s: FState) {
  return makeRng(s.rng);
}

/** 抽牌：牌堆空了就把棄牌堆洗回去；兩者都空就少抽 */
export function drawCards(s: FState, seat: SeatId, n: number, ev: FEvent[]): string[] {
  const p = s.players[seat]!;
  const got: string[] = [];
  for (let i = 0; i < n; i++) {
    if (!s.deck.length) {
      if (!s.discard.length) break;
      s.deck = rng(s).shuffle(s.discard);
      s.discard = [];
      ev.push({ t: 'reshuffle', count: s.deck.length });
    }
    const c = s.deck.pop()!;
    p.hand.push(c);
    s.known[c] = [seat];
    got.push(c);
  }
  if (got.length) ev.push({ t: 'draw', seat, count: got.length, cards: got });
  return got;
}

export function removeFromHand(p: PState, token: string): void {
  const i = p.hand.indexOf(token);
  if (i < 0) throw new Error(`card ${token} not in hand of ${p.seat}`);
  p.hand.splice(i, 1);
}

export function toDiscard(s: FState, token: string): void {
  delete s.known[token];
  s.discard.push(token);
}

/** 手牌移到另一人手上；knownTo＝之後知道這張牌在哪的座位 */
export function moveCard(s: FState, from: SeatId, to: SeatId, token: string, knownTo: SeatId[]): void {
  removeFromHand(s.players[from]!, token);
  s.players[to]!.hand.push(token);
  s.known[token] = [...new Set(knownTo)].sort((a, b) => a - b);
}

export function union(a: SeatId[], b: SeatId[]): SeatId[] {
  return [...new Set([...a, ...b])].sort((x, y) => x - y);
}
