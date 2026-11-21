import { cardDef, characterDef, type CardDef, type CharacterDef, type Dir } from '@fogport/content';
import { makeRng, type SeatId } from '@platform/game-sdk';
import { paramsById, type RulesetParams } from './params';
import type { FEvent, FState, PState, Step } from './types';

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

export function nextAlive(s: { n: number; players: ReadonlyArray<{ alive: boolean }> }, from: SeatId, dir: Dir = 'cw'): SeatId {
  for (const x of seatsFrom(from, dir, s.n)) if (s.players[x]!.alive) return x;
  return from;
}

/** 手牌張數（公開）：FState 讀 hand，FView 讀 handCount；SkillImpl.when 等只吃 ViewLike 的地方使用 */
export function handCountOf(v: { players: ReadonlyArray<object> }, seat: SeatId): number {
  const p = v.players[seat] as { hand?: string[]; handCount?: number } | undefined;
  return p?.handCount ?? p?.hand?.length ?? 0;
}

export function aliveSeats(s: { players: ReadonlyArray<{ alive: boolean; seat: SeatId }> }): SeatId[] {
  return s.players.filter((p) => p.alive).map((p) => p.seat);
}

/** 存活玩家之間的相鄰關係 */
export function adjacent(s: { n: number; players: ReadonlyArray<{ alive: boolean }> }, a: SeatId, b: SeatId): boolean {
  if (a === b) return false;
  return nextAlive(s, a, 'cw') === b || nextAlive(s, a, 'ccw') === b;
}

export function counts(area: ReadonlyArray<{ card: string }>) {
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

/** 牌庫不足 n 張時把棄牌堆洗入（D-RULE-20）；洗完仍不足就有多少算多少。要先洗牌、再檢視 */
export function ensureDeck(s: FState, n: number, ev: FEvent[]): void {
  if (s.deck.length >= n || !s.discard.length) return;
  // 牌庫還有牌時，棄牌堆洗好放在底下（陣列前端），原牌庫留在上面
  const shuffled = rng(s).shuffle(s.discard);
  s.discard = [];
  for (const c of shuffled) delete s.known[c];
  s.deck = [...shuffled, ...s.deck];
  ev.push({ t: 'reshuffle', count: shuffled.length });
}

/** 抽牌：牌堆不足就把棄牌堆洗回去；兩者都空就少抽 */
export function drawCards(s: FState, seat: SeatId, n: number, ev: FEvent[]): string[] {
  const p = s.players[seat]!;
  const got: string[] = [];
  for (let i = 0; i < n; i++) {
    if (!s.deck.length) ensureDeck(s, 1, ev);
    if (!s.deck.length) break;
    const c = s.deck.pop()!;
    p.hand.push(c);
    // 抽牌者一定知道這張；先前看過牌庫頂的人（沒有洗過牌）也記得，所以是聯集不是覆蓋
    s.known[c] = union(s.known[c] ?? [], [seat]);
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

/** 牌移出遊戲（探口風、委託）：只有 knownBy 知道是哪張 */
export function exileCard(s: FState, token: string, knownBy: SeatId[], ev: FEvent[]): void {
  delete s.known[token];
  const k = [...new Set(knownBy)].sort((a, b) => a - b);
  s.exile.push({ card: token, knownBy: k });
  ev.push({ t: 'exile', card: token, knownBy: [...k] });
}

/** 使用過的牌離開堆疊：面朝下使用的牌移出遊戲（不進公開的棄牌堆，B4），其餘進棄牌堆 */
export function retireCard(s: FState, item: { card: string | null; knownBy?: SeatId[] }, ev: FEvent[]): void {
  if (!item.card) return;
  if (item.knownBy) exileCard(s, item.card, item.knownBy, ev);
  else toDiscard(s, item.card);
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

/** 本回合的回合玩家不在 flow 之外，這裡只提供一個空的事件陣列給純函式使用時的預設值 */
export const noEvents = (): FEvent[] => [];
