import { CHARACTERS, characterDef, type IntelClass, type MissionId, type Mode, type RulesetKey } from '@fogport/content';
import { PARAMS, counts, type AreaEntry, type FView } from '@fogport/rules';
import type { SeatId } from '@platform/game-sdk';

export interface IntelMeta {
  mode?: Mode;
  sender?: SeatId;
  origin?: SeatId;
}

export interface AreaStats {
  tide: number;
  amber: number;
  forgery: number;
  compound: number;
  trueCards: number;
  total: number;
  open: number;
  courier: number;
  senders: Set<SeatId>;
  selfSent: number;
}

export interface PlayerSnapshot {
  seat: SeatId;
  alive: boolean;
  area: AreaEntry[];
  character: string | null;
  elimBy: number;
  missionMet: boolean;
  handCount: number;
}

export function missionOf(v: FView, seat: SeatId): MissionId | null {
  const ch = v.players[seat]?.character;
  return ch ? characterDef(ch).mission : null;
}

export function areaStats(area: AreaEntry[], me: SeatId): AreaStats {
  const k = counts(area);
  let open = 0;
  let courier = 0;
  let selfSent = 0;
  const senders = new Set<SeatId>();
  for (const e of area) {
    if (e.mode === 'open') open++;
    else if (e.mode === 'courier') courier++;
    if (e.sender === me) selfSent++;
    senders.add(e.sender);
  }
  return { ...k, open, courier, senders, selfSent };
}

export function withAddedIntel(
  st: AreaStats,
  classes: IntelClass[],
  mode: Mode,
  sender: SeatId | undefined,
  me: SeatId,
): AreaStats {
  const senders = sender !== undefined && !st.senders.has(sender) ? new Set([...st.senders, sender]) : st.senders;
  return {
    tide: st.tide + (classes.includes('tide') ? 1 : 0),
    amber: st.amber + (classes.includes('amber') ? 1 : 0),
    forgery: st.forgery + (classes.includes('forgery') ? 1 : 0),
    compound: st.compound + (classes.length > 1 ? 1 : 0),
    trueCards: st.trueCards + (classes.includes('tide') || classes.includes('amber') ? 1 : 0),
    total: st.total + 1,
    open: st.open + (mode === 'open' ? 1 : 0),
    courier: st.courier + (mode === 'courier' ? 1 : 0),
    senders,
    selfSent: st.selfSent + (sender === me ? 1 : 0),
  };
}

export function withRemovedCard(area: AreaEntry[], token: string, me: SeatId): AreaStats {
  const idx = area.findIndex((e) => e.card === token);
  if (idx < 0) return areaStats(area, me);
  const next = area.filter((_, i) => i !== idx);
  return areaStats(next, me);
}

/** 檢視快照中各位玩家的游離者任務進度分數（用於局面與局部變化評估） */
export function drifterMissionScore(
  ruleset: RulesetKey,
  n: number,
  meSeat: SeatId,
  players: PlayerSnapshot[],
  meAreaOverride?: AreaStats,
): { met: boolean; score: number } {
  const me = players[meSeat]!;
  if (!me.alive) return { met: false, score: -30 };
  const params = PARAMS[ruleset];
  const st = meAreaOverride ?? areaStats(me.area, meSeat);
  const mission = me.character ? characterDef(me.character).mission : null;

  const trueWin = params.drifterTrueWin !== null && st.trueCards >= params.drifterTrueWin;
  let mMet = false;
  switch (mission) {
    case 'mixed':
      mMet = st.tide >= 1 && st.amber >= 1 && st.forgery >= 2;
      break;
    case 'open3':
      mMet = st.open >= 3;
      break;
    case 'courier3':
      mMet = st.courier >= 3;
      break;
    case 'senders4':
      mMet = st.senders.size >= 4;
      break;
    case 'clean5':
      mMet = st.total >= 5 && st.forgery === 0;
      break;
    case 'hand7':
      mMet = me.missionMet;
      break;
    case 'elimBy':
      mMet = me.elimBy >= 1;
      break;
    case 'compound2':
      mMet = st.compound >= 2;
      break;
    case 'balance':
      mMet = st.tide === st.amber && st.amber === st.forgery && st.tide >= 2;
      break;
    case 'outlast':
      mMet = players.filter((p) => p.alive).length <= Math.floor(n / 2);
      break;
    case 'forgeryPair':
      mMet = players.filter((o) => o.seat !== meSeat && counts(o.area).forgery >= 2).length >= 2;
      break;
    case 'selfSend':
      mMet = st.selfSent >= 2;
      break;
    case 'pairs':
      mMet = st.tide >= 2 && st.amber >= 2;
      break;
  }

  // 經典：先判 3 偽報出局再判勝利；輕快：勝利優先
  if (!params.winFirst && st.forgery >= 3) return { met: false, score: -30 };
  if (mMet || trueWin) return { met: true, score: 25 };
  if (st.forgery >= 3) return { met: false, score: -30 };

  let mScore = 0;
  let forgeryPenalty = 0;
  const standardPenalty = () => (st.forgery === 1 ? 1.2 : st.forgery === 2 ? 4.8 : 0);

  switch (mission) {
    case 'mixed':
      mScore = 4 * Math.min(1, st.tide) + 4 * Math.min(1, st.amber) + 4 * Math.min(2, st.forgery);
      break;
    case 'open3':
      mScore = 5 * Math.min(3, st.open);
      forgeryPenalty = standardPenalty();
      break;
    case 'courier3':
      mScore = 5 * Math.min(3, st.courier);
      forgeryPenalty = standardPenalty();
      break;
    case 'senders4':
      mScore = 4 * Math.min(4, st.senders.size);
      forgeryPenalty = standardPenalty();
      break;
    case 'clean5':
      mScore = st.forgery === 0 ? 3.2 * Math.min(5, st.total) : 2.5 * Math.min(5, st.total - st.forgery) - 6 * st.forgery;
      break;
    case 'hand7':
      // 輕快受手牌上限 6 限制，幾乎無法靠自己達成 hand7，改由 trueCards 為主
      mScore = (ruleset === 'brisk' ? 0.5 : 2.2) * Math.min(7, me.handCount);
      forgeryPenalty = standardPenalty();
      break;
    case 'elimBy': {
      let pressure = 0;
      for (const o of players) {
        if (o.seat === meSeat || !o.alive) continue;
        const f = counts(o.area).forgery;
        pressure += f >= 2 ? 1.8 : f === 1 ? 0.7 : 0;
      }
      mScore = pressure;
      forgeryPenalty = standardPenalty();
      break;
    }
    case 'compound2': {
      mScore = 7 * Math.min(2, st.compound);
      if (ruleset === 'classic' && st.compound < 2) {
        // 經典所有複合牌都含偽報：非複合偽報會佔用唯二的安全偽報格
        const nonCompForg = Math.max(0, st.forgery - st.compound);
        mScore -= nonCompForg >= 2 && st.compound === 0 ? 12 : nonCompForg * 3.5;
      } else {
        forgeryPenalty = standardPenalty();
      }
      break;
    }
    case 'balance': {
      mScore = 3.5 * (Math.min(2, st.tide) + Math.min(2, st.amber) + Math.min(2, st.forgery));
      const over = Math.max(0, st.tide - 2) + Math.max(0, st.amber - 2) + Math.max(0, st.forgery - 2);
      mScore -= over * (ruleset === 'classic' ? 12 : 7);
      break;
    }
    case 'outlast': {
      const needed = Math.max(1, n - Math.floor(n / 2));
      const dead = players.filter((p) => !p.alive).length;
      let pressure = 0;
      for (const o of players) {
        if (o.seat === meSeat || !o.alive) continue;
        const f = counts(o.area).forgery;
        pressure += f >= 2 ? 1.5 : f === 1 ? 0.5 : 0;
      }
      mScore = 12 * Math.min(1, dead / needed) + pressure;
      forgeryPenalty = standardPenalty();
      break;
    }
    case 'forgeryPair': {
      let fp = 0;
      for (const o of players) {
        if (o.seat === meSeat) continue;
        const f = counts(o.area).forgery;
        fp += f >= 2 ? 7 : f === 1 ? 3 : 0;
      }
      mScore = fp;
      forgeryPenalty = standardPenalty();
      break;
    }
    case 'selfSend':
      mScore = 7 * Math.min(2, st.selfSent);
      forgeryPenalty = standardPenalty();
      break;
    case 'pairs':
      mScore = 4 * Math.min(2, st.tide) + 4 * Math.min(2, st.amber);
      forgeryPenalty = standardPenalty();
      break;
  }

  const trueWinScore =
    params.drifterTrueWin !== null
      ? 1.6 * Math.min(6, st.trueCards) + (st.trueCards >= 4 ? 1.5 * (st.trueCards - 3) : 0)
      : 0;
  const base = params.drifterTrueWin !== null ? Math.max(mScore, trueWinScore) + 0.25 * trueWinScore : mScore;
  return { met: false, score: base - forgeryPenalty };
}

export function viewSnapshots(v: FView): PlayerSnapshot[] {
  return v.players.map((p) => ({
    seat: p.seat,
    alive: p.alive,
    area: p.area,
    character: p.character,
    elimBy: p.elimBy,
    missionMet: p.missionMet,
    handCount: p.handCount,
  }));
}


export interface MissionCand {
  mission: MissionId;
  /** 代表這個任務的人物 id（drifterMissionScore 以人物決定任務） */
  character: string;
  weight: number;
}

interface CandInfo {
  cands: MissionCand[];
  /** 候選任務的權重中，目前「尚未成立」的比例（0–1）；q 若是游離者，任務成立時對局早已結束 */
  unmet: number;
}

const candCache = new WeakMap<FView, Map<SeatId, CandInfo>>();

function candInfo(v: FView, q: SeatId): CandInfo {
  let perView = candCache.get(v);
  if (!perView) {
    perView = new Map();
    candCache.set(v, perView);
  }
  const hit = perView.get(q);
  if (hit) return hit;

  const known = v.players[q]!.character;
  let out: MissionCand[];
  if (known) {
    out = [{ mission: characterDef(known).mission, character: known, weight: 1 }];
  } else {
    const taken = new Set<string>();
    for (const p of v.players) if (p.seat !== q && p.character) taken.add(p.character);
    const mine = v.seat !== null ? v.players[v.seat]?.options : null;
    if (mine) for (const o of mine) taken.add(o);
    let pool = CHARACTERS.filter((c) => !taken.has(c.id));
    if (v.ruleset === 'classic') pool = pool.filter((c) => c.classicHidden);
    // 人數不足 4 人時 senders4 不可能達成（蓋著的人物不列入候選；人物公開時仍保留，輕快還有 true6）
    if (v.n < 4) pool = pool.filter((c) => c.mission !== 'senders4');
    if (!pool.length) pool = CHARACTERS.slice();
    const by = new Map<MissionId, MissionCand>();
    for (const c of pool) {
      const cur = by.get(c.mission);
      if (cur) cur.weight++;
      else by.set(c.mission, { mission: c.mission, character: c.id, weight: 1 });
    }
    out = [...by.values()];
  }

  // 存活的游離者任務一成立就獲勝：已成立的候選任務（含輕快 true6）代表 q 不是它，從候選排除
  let info: CandInfo = { cands: out, unmet: 1 };
  if (v.players[q]!.alive) {
    const snaps = viewSnapshots(v);
    const live = out.filter((c) => !drifterMissionScore(v.ruleset, v.n, q, snapshotsWithChar(snaps, q, c.character)).met);
    const total = out.reduce((t, c) => t + c.weight, 0);
    const liveW = live.reduce((t, c) => t + c.weight, 0);
    info = { cands: live, unmet: total ? liveW / total : 1 };
  }
  perView.set(q, info);
  return info;
}

/**
 * 座位 q 可能的機密任務與權重，只用 view 看得到的資訊：
 * 人物已公開就是單一任務；蓋著的人物則從全部人物中扣掉「別人已公開的」與「我自己的候選」
 * （每個座位的候選互不重複），經典蓋著的人物只可能是開局蓋著的那幾位。
 * 對局還在進行卻已經成立的任務不算（q 若是游離者早已獲勝）；全部都成立時回傳空陣列。
 */
export function missionCandidates(v: FView, q: SeatId): MissionCand[] {
  return candInfo(v, q).cands;
}

/** 座位 q 的候選任務目前尚未成立的權重比例；愈低代表「q 是游離者」愈不可能（0＝每個候選都已成立） */
export function unmetShare(v: FView, q: SeatId): number {
  return candInfo(v, q).unmet;
}

/** 把座位 q 的人物換成指定的人物（候選任務評估用） */
export function snapshotsWithChar(players: PlayerSnapshot[], q: SeatId, character: string): PlayerSnapshot[] {
  return players.map((p) => (p.seat === q ? { ...p, character } : p));
}
