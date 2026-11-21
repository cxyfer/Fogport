import { BRISK_POOLS, CHARACTERS, CLASSIC_TABLES, DECKS, characterDef, missionOf, type CharacterId, type Faction } from '@fogport/content';
import { rngStateFromSeed, type Rng, type SeatId } from '@platform/game-sdk';
import { paramsById } from './params';
import type { Decision, FState, IdentityCard, PState, Question, QuestionRedacted } from './types';
import type { FView } from './types';
import { union } from './util';

function takeN<T>(xs: T[], n: number): T[] {
  if (n > xs.length) throw new Error(`sampleWorld: need ${n}, have ${xs.length}`);
  return xs.splice(0, n);
}

/** 他人的 choose 只剩種類與張數：用手邊的牌、座位或固定字串重建一個「看起來一致」的問題（view 只會再遮蔽回同樣的三個欄位） */
function fakeQuestion(q: QuestionRedacted, chooser: SeatId, pool: string[], alive: SeatId[]): Question {
  const n = q.count;
  switch (q.q) {
    case 'cards': {
      const src = pool.length ? pool : ['?'];
      return { q: 'cards', zone: 'hand', owner: chooser, options: Array.from({ length: n }, (_, i) => src[i % src.length]!), pickMin: 1, pickMax: 1, done: false, label: q.label };
    }
    case 'seats':
      return { q: 'seats', options: Array.from({ length: n }, (_, i) => alive[i % alive.length]!), pickMin: 1, pickMax: 1, label: q.label };
    case 'color':
      return { q: 'color', options: (['tide', 'amber', 'forgery'] as const).slice(0, n) as Array<'tide' | 'amber' | 'forgery'>, label: q.label };
    case 'faction':
      return { q: 'faction', options: (['tide', 'amber', 'drifter'] as const).slice(0, n) as Faction[], label: q.label };
    default:
      return { q: 'option', options: Array.from({ length: n }, (_, i) => `o${i}`), label: q.label };
  }
}

/**
 * 依 view 抽一個與之一致的完整 state（GAME_MODULE §3 sampleWorld）。
 * 看不到的部分（他人手牌、牌堆、蓋著的情報與人物、未知身分、移出遊戲的牌、他人的檢視）從剩餘可能中隨機填入。
 * 用途：高級電腦的資訊集搜尋，以及隱藏資訊的不可區分性測試。
 * 近似（寫進 bots 文件）：flow 中被遮蔽的 fx.data 與他人的 trigRun 指令還原成 null；他人 choose 的選項只保證張數。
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
  for (const c of v.exile) if (c) visible.add(c);
  for (const l of v.looks) for (const c of l.cards) visible.add(c);
  const d0 = v.decision;
  if ((d0?.k === 'choose' || d0?.k === 'setup') && 'options' in d0.q && d0.q.q === 'cards') for (const c of d0.q.options) visible.add(c);
  const unknown = r.shuffle(DECKS[params.key].map((c) => c.token).filter((c) => !visible.has(c)));
  const unknownAll = [...unknown];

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
  // 移出遊戲的牌：看得到的人是自己；看不到的從未知牌補上，knownBy 為空
  const exile = v.exile.map((c) => {
    if (c) {
      known[c] = [seat];
      return { card: c, knownBy: [seat] };
    }
    return { card: takeN(unknown, 1)[0]!, knownBy: [] as SeatId[] };
  });
  // 自己的檢視：牌在檢視區，只有檢視者知道（seat -1＝公開展示）
  const looks = v.looks.map((l) => ({ ...l, cards: [...l.cards] }));
  for (const l of looks) for (const c of l.cards) known[c] = l.seat === -1 ? v.players.map((p) => p.seat) : union(known[c] ?? [], [l.seat]);
  // 全資訊的 view（賽後、全知）帶有牌堆順序，必須沿用
  let deck: string[];
  if (v.deck) deck = [...v.deck];
  else {
    if (unknown.length < v.deckCount) throw new Error(`sampleWorld: deck ${unknown.length} < ${v.deckCount}`);
    deck = unknown.splice(0, v.deckCount);
    // 多出來的牌：他人正在檢視的牌（不在牌堆、我看不到）。放進某個他人的檢視區，不影響我的 view
    if (unknown.length) {
      const other = (seat + 1) % v.n;
      looks.push({ seat: other, zone: 'deck', owner: null, cards: [...unknown] });
      for (const c of unknown) known[c] = [other];
      unknown.length = 0;
    }
  }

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
    : // 張數是公開資訊（view.idDiscardCount），內容在不知道時才由剩餘陣營補
      factions.splice(0, v.idDiscardCount).map((faction) => ({ token: freeTokens.shift()!, faction }));

  // ─── 人物 ───
  const usedChars = new Set<string>();
  for (const p of v.players) {
    if (p.character) usedChars.add(p.character);
    for (const o of p.options ?? []) usedChars.add(o);
    if (p.extraMission) usedChars.add(p.extraMission);
  }
  const charPool = r.shuffle(CHARACTERS.map((c) => c.id as string).filter((c) => !usedChars.has(c)));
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
      origIdentity: null,
      idTakenBy: p.idTakenBy,
      idKnownBy: [...p.idKnownBy],
      idRevealed: p.idRevealed,
      idRevealUsed: p.idRevealUsed,
      options,
      character: p.picked ? character : null,
      pickFaceUp: pickPhase ? pickFaceUp : null,
      faceUp: p.faceUp,
      charPublic: p.charPublic,
      gender: p.gender,
      hand: hands[i]!,
      area: p.area.map((e) => ({ ...e, cause: e.cause ? { ...e.cause } : null })),
      alive: p.alive,
      out: p.out,
      handEmptied: p.handCount === 0,
      turnUses: { ...p.turnUses },
      gameUses: [...p.gameUses],
      pointUses: p.pointUses.map((u) => ({ ...u })),
      rejectsThisTurn: p.rejectsThisTurn,
      bond: p.bond ? { ...p.bond } : null,
      borrowed: p.borrowed ? { ...p.borrowed } : null,
      lent: p.lent,
      extraMission: p.extraMission,
      turnFlags: [...p.turnFlags],
      gainedThisTurn: [...p.gainedThisTurn],
    };
  });

  const alive = v.players.filter((p) => p.alive).map((p) => p.seat);
  let decision: Decision | null = null;
  const d = v.decision;
  if (d) {
    if (d.k === 'window' || d.k === 'offer') {
      const subs = d.mine ? { [seat]: structuredClone(d.mine) } : {};
      decision = d.k === 'window' ? { k: 'window', id: d.id, point: d.point, actor: d.actor, seq: d.seq, seats: [...d.seats], subs } : { k: 'offer', id: d.id, trig: structuredClone(d.trig), seats: [...d.seats], subs };
    } else if (d.k === 'choose' || d.k === 'setup') {
      const then = structuredClone(d.then)!;
      const q = 'options' in d.q ? structuredClone(d.q) : fakeQuestion(d.q, d.seat, [...(hands[d.seat] ?? []), ...v.discard, ...unknownAll], alive);
      decision = { k: d.k, seat: d.seat, q, then };
    } else {
      decision = structuredClone(d) as Decision;
    }
  }

  // 額外任務（c21.b2 的借用型任務）：開局後抽到這類人物一定有額外任務（B10、§7.4）。
  // 從沒發給任何人的剩餘人物中抽，排除任務指定的名單與其他借用型人物。
  // 自己的額外任務在 view 裡（實作完成前可能是 null），沿用 view；只有他人的才抽
  // 全資訊的 view（賽後、全知）看得到所有人的額外任務，沿用即可
  if (v.turn > 0 && !v.full)
    for (const p of players) {
      if (p.seat === seat || p.extraMission || !p.character) continue;
      const m = missionOf(characterDef(p.character), v.ruleset);
      if (m?.spec.type !== 'borrowed') continue;
      const excludes = new Set<string>(m.spec.excludes ?? []);
      const i = charPool.findIndex((c) => !excludes.has(c) && missionOf(characterDef(c as CharacterId), 'brisk')?.spec.type !== 'borrowed');
      if (i >= 0) p.extraMission = charPool.splice(i, 1)[0]!;
    }

  const seedBytes = new Uint8Array(16);
  for (let i = 0; i < 16; i++) seedBytes[i] = r.u32() & 0xff;

  return {
    v: 2,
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
    xmit: v.xmit ? { ...structuredClone(v.xmit), card: xmitCard! } : null,
    stack: structuredClone(v.stack),
    point: v.point ? { ...v.point } : null,
    decision,
    flow: structuredClone(v.flow),
    known,
    seq: v.seq,
    plays: v.plays,
    turnEndStarted: false,
    end: v.end ? structuredClone(v.end) : null,
    exile,
    looks,
    // 看不到的出局陣營：用抽到的身分補上（view 只會再遮蔽回 null）
    elims: v.elims.map((e) => ({ ...structuredClone(e), faction: e.faction ?? identities[e.seat]!.faction })),
    rescues: v.rescues.map((r) => ({ ...r })),
    claims: structuredClone(v.claims),
    trigSeq: v.trigSeq,
    xmitLeft: v.xmitLeft,
    xmitConstraint: v.xmitConstraint ? { ...v.xmitConstraint } : null,
    turnLocks: [...v.turnLocks],
    xmitSeq: v.xmitSeq,
    xmitNth: v.xmitNth,
  };
}
