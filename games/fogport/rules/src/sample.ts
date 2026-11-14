import { BRISK_POOLS, CHARACTERS, CLASSIC_TABLES, DECKS, characterDef, type Faction } from '@fogport/content';
import { rngStateFromSeed, type Rng, type SeatId } from '@platform/game-sdk';
import { paramsById } from './params';
import type { Decision, FState, IdentityCard, PState } from './types';
import type { FView } from './types';

function takeN<T>(xs: T[], n: number): T[] {
  if (n > xs.length) throw new Error(`sampleWorld: need ${n}, have ${xs.length}`);
  return xs.splice(0, n);
}

/**
 * 依 view 抽一個與之一致的完整 state（GAME_MODULE §3 sampleWorld）。
 * 看不到的部分（他人手牌、牌堆、蓋著的情報與人物、未知身分）從剩餘可能中隨機填入。
 * 用途：高級電腦的資訊集搜尋，以及隱藏資訊的不可區分性測試。
 */
export function sampleWorld(v: FView, seat: SeatId, r: Rng): FState {
  const params = paramsById(v.rulesetId);

  // ─── 牌 ───
  const visible = new Set<string>();
  for (const p of v.players) {
    for (const c of p.hand) visible.add(c);
    for (const e of p.area) visible.add(e.card);
  }
  for (const c of v.discard) visible.add(c);
  for (const it of v.stack) if (it.card) visible.add(it.card);
  if (v.xmit?.card) visible.add(v.xmit.card);
  const unknown = r.shuffle(DECKS[params.key].map((c) => c.token).filter((c) => !visible.has(c)));

  const known: Record<string, SeatId[]> = {};
  const hands = v.players.map((p) => {
    const extra = takeN(unknown, p.handCount - p.hand.length);
    for (const c of p.hand) known[c] = p.seat === seat ? [seat] : [p.seat, seat].sort((a, b) => a - b);
    for (const c of extra) known[c] = [p.seat];
    return [...p.hand, ...extra];
  });
  let xmitCard: string | null = null;
  if (v.xmit) {
    xmitCard = v.xmit.card ?? takeN(unknown, 1)[0]!;
    // 蓋著的情報只有放進傳遞的人（origin，調包後就是調包者）知道；viewer 看得到才加上自己
    if (!v.xmit.faceUp) {
      const who = v.xmit.card ? [v.xmit.origin, seat] : [v.xmit.origin];
      known[xmitCard] = [...new Set(who)].sort((a, b) => a - b);
    }
  }
  if (unknown.length !== v.deckCount) throw new Error(`sampleWorld: deck ${unknown.length} != ${v.deckCount}`);
  // 全資訊的 view（賽後、全知）帶有牌堆順序，必須沿用
  const deck = v.deck ? [...v.deck] : unknown;

  // ─── 身分 ───
  const pool: Faction[] = (params.key === 'brisk' ? BRISK_POOLS[v.n] : CLASSIC_TABLES[v.n])!.slice();
  const allTokens = pool.map((_, i) => `i${i}`);
  const knownIds = v.players.map((p) => p.identity);
  const remainingFactions = pool.slice();
  for (const id of knownIds) {
    if (!id) continue;
    const i = remainingFactions.indexOf(id.faction);
    if (i >= 0) remainingFactions.splice(i, 1);
  }
  const usedTokens = new Set(knownIds.filter((x): x is IdentityCard => !!x).map((x) => x.token));
  const freeTokens = r.shuffle(allTokens.filter((t) => !usedTokens.has(t)));
  const factions = r.shuffle(remainingFactions);
  const identities = v.players.map((p) => p.identity ?? { token: freeTokens.shift()!, faction: factions.shift()! });
  const idDiscard: IdentityCard[] = v.idDiscard
    ? v.idDiscard.map((i) => ({ ...i }))
    : factions.map((faction) => ({ token: freeTokens.shift()!, faction }));

  // ─── 人物 ───
  const usedChars = new Set<string>();
  for (const p of v.players) {
    if (p.character) usedChars.add(p.character);
    for (const o of p.options ?? []) usedChars.add(o);
  }
  const charPool = r.shuffle(CHARACTERS.map((c) => c.id).filter((c) => !usedChars.has(c)));
  const pickPhase = v.decision?.k === 'pick';

  const players: PState[] = v.players.map((p, i) => {
    let character = p.character;
    let options = p.options ? [...p.options] : null;
    let pickFaceUp = p.pickFaceUp;
    if (!options) {
      if (p.picked && !character) character = charPool.shift()!;
      options = character ? [character, ...takeN(charPool, params.pick - 1)] : takeN(charPool, params.pick);
      if (pickPhase && p.picked && character) {
        pickFaceUp = params.characterHidden === 'choose' ? r.int(2) === 0 : !characterDef(character).classicHidden;
      }
    }
    return {
      seat: p.seat,
      identity: identities[i]!,
      idKnownBy: [...p.idKnownBy],
      idRevealed: p.idRevealed,
      options,
      character: p.picked ? character : null,
      pickFaceUp: pickPhase ? pickFaceUp : null,
      faceUp: p.faceUp,
      charPublic: p.charPublic,
      hand: hands[i]!,
      area: p.area.map((e) => ({ ...e })),
      alive: p.alive,
      out: p.out,
      turnUses: [...p.turnUses],
      gameUses: [...p.gameUses],
      rejectsThisTurn: p.rejectsThisTurn,
      elimBy: p.elimBy,
      missionMet: p.missionMet,
    };
  });

  let decision: Decision | null = null;
  const d = v.decision;
  if (d) {
    if (d.k === 'window') {
      decision = {
        k: 'window',
        id: d.id,
        point: d.point,
        actor: d.actor,
        seats: [...d.seats],
        subs: d.mine ? { [seat]: structuredClone(d.mine) } : {},
      };
    } else {
      decision = structuredClone(d) as Decision;
    }
  }

  const seedBytes = new Uint8Array(16);
  for (let i = 0; i < 16; i++) seedBytes[i] = r.u32() & 0xff;

  return {
    v: 1,
    ruleset: v.ruleset,
    rulesetId: v.rulesetId,
    options: { ...v.options },
    n: v.n,
    rng: rngStateFromSeed(seedBytes),
    turn: v.turn,
    active: v.active,
    first: v.first,
    deck,
    discard: [...v.discard],
    players,
    idDiscard,
    xmit: v.xmit ? { ...v.xmit, card: xmitCard!, must: [...v.xmit.must], skip: [...v.xmit.skip], declared: v.xmit.declared ? { ...v.xmit.declared } : null } : null,
    stack: v.stack.map((it) => ({ ...it, cards: [...it.cards] })),
    point: v.point ? { ...v.point } : null,
    decision,
    flow: structuredClone(v.flow),
    known,
    seq: v.seq,
    plays: v.plays,
    end: v.end ? structuredClone(v.end) : null,
  };
}
