import type { MissionId } from '@fogport/content';
import type { Outcome, SeatId } from '@platform/game-sdk';
import type { EndState, FEvent, FState, PState } from './types';
import { aliveSeats, charOf, counts, P, passiveOn, push } from './util';

/** 機密任務是否達成（CONTENT.md §6） */
export function missionMet(s: FState, p: PState): boolean {
  const c = charOf(p);
  if (!c) return false;
  const k = counts(p.area);
  const m: MissionId = c.mission;
  switch (m) {
    case 'mixed':
      return k.tide >= 1 && k.amber >= 1 && k.forgery >= 2;
    case 'open3':
      return p.area.filter((e) => e.mode === 'open').length >= 3;
    case 'courier3':
      return p.area.filter((e) => e.mode === 'courier').length >= 3;
    case 'senders4':
      return new Set(p.area.map((e) => e.sender)).size >= 4;
    case 'clean5':
      return k.total >= 5 && k.forgery === 0;
    case 'hand7':
      return p.missionMet;
    case 'elimBy':
      return p.elimBy >= 1;
    case 'compound2':
      return k.compound >= 2;
    case 'balance':
      return k.tide === k.amber && k.amber === k.forgery && k.tide >= 2;
    case 'outlast':
      return p.alive && aliveSeats(s).length <= Math.floor(s.n / 2);
    case 'forgeryPair':
      return s.players.filter((o) => o.seat !== p.seat && counts(o.area).forgery >= 2).length >= 2;
    case 'selfSend':
      return p.area.filter((e) => e.sender === p.seat).length >= 2;
    case 'pairs':
      return k.tide >= 2 && k.amber >= 2;
  }
}

function drifterWinners(s: FState): SeatId[] {
  const params = P(s);
  return s.players
    .filter((p) => p.alive && p.identity.faction === 'drifter')
    .filter((p) => missionMet(s, p) || (params.drifterTrueWin !== null && counts(p.area).trueCards >= params.drifterTrueWin))
    .map((p) => p.seat);
}

function factionWinners(s: FState): SeatId[] {
  const won = new Set<string>();
  for (const p of s.players) {
    if (!p.alive) continue;
    const f = p.identity.faction;
    if (f === 'drifter') continue;
    if (counts(p.area)[f] >= 3) won.add(f);
  }
  // R-WIN-02：全隊獲勝，已出局的成員也算
  return s.players.filter((p) => won.has(p.identity.faction)).map((p) => p.seat);
}

export function buildOutcome(s: FState, winners: SeatId[], reason: EndState['reason']): Outcome {
  const stats: Outcome['stats'] = {};
  for (const p of s.players) {
    const k = counts(p.area);
    stats[p.seat] = {
      faction: p.identity.faction,
      character: p.character ?? '',
      eliminated: p.out ? 1 : 0,
      intel: k.total,
      forgery: k.forgery,
    };
  }
  return {
    seats: s.players.map((p) => ({
      seat: p.seat,
      result: reason === 'cap' ? 'draw' : winners.includes(p.seat) ? 'win' : 'loss',
      team: p.identity.faction === 'drifter' ? `drifter:${p.seat}` : p.identity.faction,
    })),
    stats,
    summaryKey: `fogport.end.${reason}`,
  };
}

export function endGame(s: FState, winners: SeatId[], reason: EndState['reason'], ev: FEvent[]): void {
  const sorted = [...winners].sort((a, b) => a - b);
  s.end = { outcome: buildOutcome(s, sorted, reason), reason, winners: sorted };
  s.decision = null;
  s.flow = [];
  ev.push({ t: 'end', reason, winners: sorted });
}

function revealPlayer(p: PState): void {
  p.idRevealed = true;
  if (p.character) {
    p.faceUp = true;
    p.charPublic = true;
  }
}

export function eliminate(s: FState, seat: SeatId, by: SeatId | null, ev: FEvent[]): void {
  const p = s.players[seat]!;
  p.alive = false;
  p.out = 'eliminated';
  revealPlayer(p);
  const attributed = by !== null && by !== seat ? by : null;
  if (attributed !== null) s.players[attributed]!.elimBy++;
  ev.push({ t: 'eliminated', seat, identity: { ...p.identity }, character: p.character, by: attributed });
}

export function knockOut(s: FState, seat: SeatId, ev: FEvent[]): void {
  const p = s.players[seat]!;
  p.alive = false;
  p.out = 'knocked-out';
  revealPlayer(p);
  ev.push({ t: 'knocked-out', seat, identity: { ...p.identity }, character: p.character });
  push(s, { s: 'cleanup', seat, phase: 1 });
}

/**
 * R-WIN-01：情報區有變化時立刻判定勝負與出局。
 * 輕快勝利優先（R-WIN-04），獨立者的宣告壓過同時成立的組織勝利（R-WIN-06）；經典先判出局。
 */
export function runCheck(s: FState, by: SeatId | null, ev: FEvent[]): void {
  const params = P(s);
  const tryWins = (): boolean => {
    const d = drifterWinners(s);
    if (d.length) {
      endGame(s, d, 'drifter', ev);
      return true;
    }
    const f = factionWinners(s);
    if (f.length) {
      endGame(s, f, 'faction', ev);
      return true;
    }
    return false;
  };

  if (params.winFirst && tryWins()) return;

  const doomed = s.players.filter((p) => p.alive && counts(p.area).forgery >= 3).map((p) => p.seat);
  if (doomed.length) {
    const activeDies = doomed.includes(s.active);
    for (const seat of doomed) eliminate(s, seat, by, ev);
    // 執行順序：出局技能與棄牌 → 致哀類 → 重新判定 →（行動者出局時）中止本回合
    const steps: Parameters<typeof push>[1][] = [];
    for (const seat of doomed) steps.push({ s: 'cleanup', seat, phase: 0 });
    for (const seat of doomed)
      for (const o of s.players) if (o.alive && passiveOn(o, 'mourn')) steps.push({ s: 'mourn', seat: o.seat });
    steps.push({ s: 'check', by: null });
    if (activeDies) steps.push({ s: 'abort-turn' });
    push(s, ...steps);
    return;
  }

  if (!params.winFirst && tryWins()) return;

  const alive = aliveSeats(s);
  if (params.lastSurvivorWins && alive.length === 1) endGame(s, alive, 'last', ev);
  else if (alive.length === 0) endGame(s, [], 'cap', ev);
}
