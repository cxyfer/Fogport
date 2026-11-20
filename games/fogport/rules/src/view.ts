import type { HiddenFact, SeatId, Viewer } from '@platform/game-sdk';
import type { DView, FEvent, FState, FView, PView } from './types';
import { allSeats, union } from './util';

function viewerSeat(v: Viewer): SeatId | null {
  return v.kind === 'seat' ? v.seat : null;
}

/** 這位 viewer 是否看得到全部資訊：全知、賽後，或規則組允許時的出局者（P-SEC-03） */
export function seesAll(s: FState, viewer: Viewer): boolean {
  if (viewer.kind === 'omniscient' || s.end) return true;
  const seat = viewerSeat(viewer);
  return seat !== null && s.options.revealToEliminated && !s.players[seat]!.alive;
}

export function view(s: FState, viewer: Viewer): FView {
  const seat = viewerSeat(viewer);
  const full = seesAll(s, viewer);
  const knows = (token: string) => full || (seat !== null && (s.known[token] ?? []).includes(seat));

  const players: PView[] = s.players.map((p) => {
    const self = seat === p.seat;
    const idVisible = full || self || p.idRevealed || (seat !== null && p.idKnownBy.includes(seat));
    return {
      seat: p.seat,
      alive: p.alive,
      out: p.out,
      handCount: p.hand.length,
      hand: self || full ? [...p.hand] : p.hand.filter(knows),
      identity: idVisible ? { ...p.identity } : null,
      idKnownBy: [...p.idKnownBy],
      idRevealed: p.idRevealed,
      options: self || full ? [...p.options] : null,
      character: self || full || p.charPublic ? p.character : null,
      picked: p.character !== null,
      pickFaceUp: self || full ? p.pickFaceUp : null,
      faceUp: p.faceUp,
      charPublic: p.charPublic,
      area: p.area.map((e) => ({ ...e })),
      turnUses: [...p.turnUses],
      gameUses: [...p.gameUses],
      rejectsThisTurn: p.rejectsThisTurn,
      elimBy: p.elimBy,
      // 目前只有 hand7 會設這個旗標，不分陣營：人物蓋著時，旗標等於洩漏「它是 hand7 人物」，
      // 而遊戲仍在進行還代表它不是游離者（游離者達成會立刻獲勝）。所以只在人物公開時給他人看
      missionMet: self || full || p.charPublic ? p.missionMet : false,
    };
  });

  let decision: DView | null = null;
  const d = s.decision;
  if (d) {
    if (d.k === 'window') {
      decision = {
        k: 'window',
        id: d.id,
        point: d.point,
        actor: d.actor,
        seats: [...d.seats],
        mine: seat !== null && d.subs[seat] ? structuredClone(d.subs[seat]!) : null,
      };
    } else if (d.k === 'pick') {
      decision = { k: 'pick', waiting: [...d.waiting] };
    } else {
      decision = { ...d };
    }
  }

  const x = s.xmit;
  return {
    ruleset: s.ruleset,
    rulesetId: s.rulesetId,
    options: { ...s.options },
    n: s.n,
    viewer,
    seat,
    turn: s.turn,
    active: s.active,
    first: s.first,
    deckCount: s.deck.length,
    discard: [...s.discard],
    players,
    idDiscardCount: s.idDiscard.length,
    idDiscard: full ? s.idDiscard.map((i) => ({ ...i })) : null,
    xmit: x
      ? {
          ...x,
          card: x.faceUp || knows(x.card) ? x.card : null,
          must: [...x.must],
          skip: [...x.skip],
          declared: x.declared ? { ...x.declared } : null,
        }
      : null,
    stack: s.stack.map((it) => ({ ...it, cards: [...it.cards] })),
    point: s.point ? { ...s.point } : null,
    decision,
    flow: structuredClone(s.flow),
    seq: s.seq,
    plays: s.plays,
    end: s.end ? structuredClone(s.end) : null,
    full,
    deck: full ? [...s.deck] : null,
  };
}

/** 依 viewer 過濾事件中的隱藏內容 */
export function redact(e: FEvent, viewer: Viewer): FEvent | null {
  if (viewer.kind === 'omniscient') return e;
  const seat = viewerSeat(viewer);
  const is = (...xs: SeatId[]) => seat !== null && xs.includes(seat);
  switch (e.t) {
    case 'picked':
      return is(e.seat) ? e : { ...e, character: null };
    case 'draw':
      return is(e.seat) ? e : { ...e, cards: [] };
    case 'transmit':
      return e.mode === 'open' || is(e.seat) ? e : { ...e, card: null };
    case 'peek':
      return is(e.seat) ? e : { ...e, card: null };
    case 'id-seen':
      return is(e.seat) ? e : { ...e, identity: null };
    case 'hand-seen':
      return is(e.seat) ? e : { ...e, cards: [] };
    case 'give':
      return is(e.from, e.to) ? e : { ...e, card: null };
    case 'take':
      return is(e.seat, e.from) ? e : { ...e, card: null };
    case 'swap': {
      if (e.faceUp) return e;
      return {
        ...e,
        card: is(e.seat) ? e.card : null,
        out: is(e.seat, ...e.outTo) ? e.out : null,
      };
    }
    default:
      return e;
  }
}

/** SDK-INV-06 用：列出每項隱藏資訊與可以看到它的座位（D-SDK-01） */
export function hiddenFacts(s: FState): HiddenFact[] {
  if (s.end) return [];
  const dead = s.options.revealToEliminated ? s.players.filter((p) => !p.alive).map((p) => p.seat) : [];
  const vis = (xs: SeatId[]) => union(xs, dead);
  const facts: HiddenFact[] = [];
  for (const p of s.players) {
    if (!p.idRevealed) facts.push({ id: `id:${p.seat}`, token: p.identity.token, visibleTo: vis([p.seat, ...p.idKnownBy]) });
    for (const c of p.hand) facts.push({ id: `hand:${p.seat}:${c}`, token: c, visibleTo: vis(s.known[c] ?? [p.seat]) });
    for (const o of p.options) {
      if (o === p.character && p.charPublic) continue;
      facts.push({ id: `option:${p.seat}:${o}`, token: o, visibleTo: vis([p.seat]) });
    }
  }
  const x = s.xmit;
  if (x && !x.faceUp) facts.push({ id: 'xmit', token: x.card, visibleTo: vis(s.known[x.card] ?? []) });
  s.idDiscard.forEach((i, k) => facts.push({ id: `id-discard:${k}`, token: i.token, visibleTo: vis([]) }));
  return facts;
}

export { allSeats };
