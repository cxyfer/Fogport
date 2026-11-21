import { characterDef, missionOf, type Faction, type MissionSpec } from '@fogport/content';
import type { SeatId } from '@platform/game-sdk';
import { isGender } from '../mods';
import type { Claim, FState, ViewLike } from '../types';
import { card, counts } from '../util';

// 機密任務判定器（ENGINE_DESIGN §6）。內容層的 MissionSpec 是判別聯集，這裡為每個 type 提供判定函式，
// 不依人物 id 寫判定。一般任務在 check 時用 met 判定；需要在輸贏管線改寫宣告的（genderWins、winDenied）
// 另外提供 hook。只對身分為游離者的玩家適用；額外任務（c21.b2）不分身分。
//
// 判定時機（§6.4）：
// - stage 0：collectClaims 用 missionClaimReason／evalSpec 收集基本宣告。genderWins 的「沒有該性別則自己獨活」
//   屬於這一類，所以 met 只處理 fallback；正常共同獲勝在 stage 2 由 hook 加入。
// - stage 2：hook 依座位順序改寫宣告。steal（c24）會把所有其他宣告標成 voidedBy；onClaim（c14／c25）
//   只掛在「未被否決、非共同獲勝、非 steal」的宣告上，因此與座位順序無關。

/** 額外任務（c21.b2）抽人物時排除的名單（K9）：不在引擎寫死判定，由內容的 borrowed.excludes 帶入 */
export const EXTRA_MISSION_EXCLUDE: readonly string[] = ['c20', 'c14', 'c06'];

export interface MissionImpl {
  type: MissionSpec['type'];
  todo: boolean;
  /** 一般判定：本人的任務是否成立 */
  met?(s: FState, seat: SeatId, spec: MissionSpec, rec: (spec: MissionSpec) => boolean): boolean;
  /** 宣告掛鉤（c14／c24／c25 類）：在優先順序判定之前改寫宣告清單 */
  hook?(s: FState, seat: SeatId, spec: MissionSpec, claims: Claim[]): Claim[];
}

type Of<T extends MissionSpec['type']> = Extract<MissionSpec, { type: T }>;
const impl = <T extends MissionSpec['type']>(
  type: T,
  met: (s: FState, seat: SeatId, spec: Of<T>, rec: (spec: MissionSpec) => boolean) => boolean,
  hook?: (s: FState, seat: SeatId, spec: Of<T>, claims: Claim[]) => Claim[],
): MissionImpl => ({
  type,
  todo: false,
  met: met as MissionImpl['met'],
  ...(hook ? { hook: hook as MissionImpl['hook'] } : {}),
});

const hasClass = (token: string, f: 'any' | 'real' | 'tide' | 'amber'): boolean => {
  const cls = card(token).intel.classes;
  if (f === 'any') return true;
  if (f === 'real') return cls.includes('tide') || cls.includes('amber');
  return cls.includes(f);
};

/** 手牌是否符合 HandFilter（any／顏色／功能牌） */
const handMatches = (token: string, f: 'any' | 'tide' | 'amber' | 'forgery' | { action: string }): boolean => {
  if (f === 'any') return true;
  if (typeof f === 'string') return card(token).intel.classes.includes(f);
  return card(token).action === f.action;
};

const handCountOf = (hand: readonly string[], f: 'any' | 'tide' | 'amber' | 'forgery' | { action: string }): number =>
  hand.filter((c) => handMatches(c, f)).length;

/** 情報區中符合 filter 的張數 */
const areaCount = (s: FState, seat: SeatId, f: 'any' | 'real' | 'tide' | 'amber'): number =>
  s.players[seat]!.area.filter((e) => hasClass(e.card, f)).length;

const forgeryCount = (s: FState, seat: SeatId): number => counts(s.players[seat]!.area).forgery;

/** 所有座位（含已出局）是否有人被視為該性別（§6.3；蓋著的人物沒有人物性別） */
const anyGender = (s: ViewLike, g: 'male' | 'female'): boolean => s.players.some((p) => isGender(s, p.seat, g));

/** 這個座位自己的任務定義（人物蓋著時也一樣判定，結果公開與否由宣告決定） */
function ownMissionDef(s: FState, seat: SeatId) {
  const p = s.players[seat]!;
  return p.character ? missionOf(characterDef(p.character), s.ruleset) : null;
}

/** 被救援過而任務標了 rescueInvalidates（經典 c19）：任務不成立（B12） */
const rescueInvalid = (s: FState, seat: SeatId): boolean => {
  const def = ownMissionDef(s, seat);
  return !!def?.rescueInvalidates && s.rescues.some((r) => r.seat === seat);
};

/** 這筆宣告是否來自「有人宣告勝利時無人出局則搶走勝利」的任務（c24） */
const stealActive = (s: FState, c: Claim): boolean =>
  s.elims.length === 0 && s.players[c.seat]!.identity.faction === 'drifter' && ownMission(s, c.seat)?.type === 'winDenied';

export const MISSION_IMPLS: Record<MissionSpec['type'], MissionImpl> = {
  intelCount: impl('intelCount', (s, seat, sp) => {
    const n = areaCount(s, seat, sp.filter);
    return n >= sp.min && (sp.max === undefined || n <= sp.max);
  }),
  handCount: impl('handCount', (s, seat, sp) => handCountOf(s.players[seat]!.hand, sp.filter) >= sp.min),
  handSet: impl('handSet', (s, seat, sp) => {
    const k = counts(s.players[seat]!.hand.map((c) => ({ card: c })));
    return k.tide >= sp.tide && k.amber >= sp.amber;
  }),
  handCountOnOut: impl('handCountOnOut', (s, seat, sp) => {
    const rec = s.elims.find((e) => e.seat === seat);
    if (!rec) return false;
    const n = sp.filter === 'any' ? rec.hand : typeof sp.filter === 'string' ? rec.handColors[sp.filter] : 0;
    return n >= sp.min;
  }),
  campsEliminated: impl('campsEliminated', (s, _seat, sp) => sp.factions.every((f) => s.elims.some((e) => e.faction === f))),
  campWiped: impl('campWiped', (s) =>
    (['tide', 'amber'] as const).some((f) => {
      const members = s.players.filter((p) => p.identity.faction === f);
      return members.length > 0 && members.every((p) => !p.alive);
    }),
  ),
  eliminations: impl('eliminations', (s, seat, sp) => {
    const hits = s.elims.filter((e) => {
      if (sp.byYou && e.by !== seat) return false;
      if (sp.rank === 'secondOrLater' && e.order < 2) return false;
      if (sp.viaSkill && !(e.cause.kind === 'skill' && e.cause.id === sp.viaSkill)) return false;
      switch (sp.victim) {
        case 'any':
          return true;
        case 'withoutRealIntel':
          return e.hadTrue === 0;
        case 'withRealIntel':
          return e.hadTrue >= 1;
        case 'withRealIntel3':
          return e.hadTrue >= 3;
        case 'nonDrifter':
          return e.faction !== 'drifter';
      }
    });
    return hits.length >= sp.min;
  }),
  selfOutOrder: impl('selfOutOrder', (s, seat, sp) => {
    const rec = s.elims.find((e) => e.seat === seat);
    return !!rec && (sp.rank === 'first' ? rec.order === 1 : rec.order >= 2);
  }),
  noEliminations: impl('noEliminations', (s) => s.elims.length === 0),
  // 沒有該性別的人時，任務改成「只剩你一人存活」（§6.1 aloneIfNone）；正常共同獲勝由 hook 處理
  genderWins: impl(
    'genderWins',
    (s, seat, sp) => {
      if (sp.fallback !== 'soleSurvivor') return false;
      const p = s.players[seat]!;
      if (p.out === 'lost' || !p.alive) return false;
      if (anyGender(s, sp.gender)) return false;
      return s.players.filter((x) => x.alive).length === 1;
    },
    (s, seat, sp, claims) => {
      const p = s.players[seat]!;
      if (p.identity.faction !== 'drifter' || !p.alive || rescueInvalid(s, seat)) return claims;
      // fallback 由 met 處理；這裡只處理「有人宣告勝利」的共同獲勝
      if (!anyGender(s, sp.gender)) return claims;
      if (sp.maxForgery !== undefined && forgeryCount(s, seat) > sp.maxForgery) return claims;
      const trigger = claims.some(
        (c) => c.voidedBy === null && !c.coWin && c.seat !== seat && isGender(s, c.seat, sp.gender) && !stealActive(s, c),
      );
      if (!trigger) return claims;
      return [...claims, { seat, reason: 'drifter', team: [seat], coWin: true, voidedBy: null }];
    },
  ),
  // 有人宣告勝利且無人出局：只剩自己勝利，其他宣告全部否決（§6.4 steal）
  winDenied: impl('winDenied', () => false, (s, seat, _sp, claims) => {
    const p = s.players[seat]!;
    if (p.identity.faction !== 'drifter' || !p.alive || rescueInvalid(s, seat)) return claims;
    if (s.elims.length > 0) return claims;
    const mine = claims.find((c) => c.seat === seat && c.voidedBy === null);
    const rest = claims
      .filter((c) => c.seat !== seat)
      .map((c): Claim => ({ ...c, coWin: false, voidedBy: seat }));
    return [...rest, mine ? { ...mine, coWin: false, voidedBy: null } : { seat, reason: 'drifter', team: [seat], coWin: false, voidedBy: null }];
  }),
  borrowed: impl('borrowed', (s, seat, sp, rec) => {
    const extra = s.players[seat]!.extraMission;
    if (!extra) return false;
    const def = characterDef(extra);
    if (sp.excludes.includes(def.id)) return false;
    const m = missionOf(def, 'brisk');
    return !!m && m.spec.type !== 'borrowed' && rec(m.spec);
  }),
  all: impl('all', (_s, _seat, sp, rec) => sp.of.every(rec)),
  any: impl('any', (_s, _seat, sp, rec) => sp.of.some(rec)),
};

/** 任務判定（遞迴處理 all／any／borrowed） */
export function evalSpec(s: FState, seat: SeatId, spec: MissionSpec): boolean {
  const i = MISSION_IMPLS[spec.type];
  if (i.todo || !i.met) return false;
  return i.met(s, seat, spec, (sub) => evalSpec(s, seat, sub));
}

/** 任務是否牽涉本人出局（出局者達成時也算「宣告勝利」） */
export function isOwnElimSpec(spec: MissionSpec): boolean {
  if (spec.type === 'selfOutOrder' || spec.type === 'handCountOnOut') return true;
  if (spec.type === 'all' || spec.type === 'any') return spec.of.some(isOwnElimSpec);
  return false;
}

/** 這個座位自己的機密任務（人物蓋著時也一樣判定，結果公開與否由宣告決定） */
export function ownMission(s: FState, seat: SeatId): MissionSpec | null {
  return ownMissionDef(s, seat)?.spec ?? null;
}

/** 本人自己的任務（游離者適用）與額外任務（不分身分）是否成立 */
export function missionClaimReason(s: FState, seat: SeatId): 'drifter' | 'extra' | null {
  const p = s.players[seat]!;
  if (p.out === 'lost') return null;
  if (p.identity.faction === 'drifter') {
    const spec = ownMission(s, seat);
    // 被救援過而任務標了 rescueInvalidates（經典 c19）：任務不成立（B12）
    if (
      spec &&
      !rescueInvalid(s, seat) &&
      spec.type !== 'borrowed' &&
      (p.alive || (p.out === 'eliminated' && isOwnElimSpec(spec))) &&
      evalSpec(s, seat, spec)
    )
      return 'drifter';
  }
  if (p.alive && p.extraMission) {
    const m = missionOf(characterDef(p.extraMission), 'brisk');
    if (m && m.spec.type !== 'borrowed' && evalSpec(s, seat, m.spec)) return 'extra';
  }
  return null;
}

// ─── 任務進度（bots／client 用；只用 view 看得到的資訊） ─────

/** progress 需要的最小結構：FState 與 FView 都符合。elims／rescues 是公開紀錄 */
export interface ProgressElim {
  seat: SeatId;
  order: number;
  by: SeatId | null;
  hadTrue: number;
  faction: Faction | null;
  hand: number;
  handColors: { tide: number; amber: number; forgery: number };
  rescued: boolean;
}

export interface ProgressView extends ViewLike {
  players: ReadonlyArray<
    ViewLike['players'][number] & {
      identity?: { faction: Faction } | null;
      extraMission?: string | null;
    }
  >;
  elims: ReadonlyArray<ProgressElim>;
  rescues?: ReadonlyArray<{ seat: SeatId; by: SeatId | null; turn: number }>;
}

const clamp01 = (n: number): number => (n < 0 ? 0 : n > 1 ? 1 : n);
const ratio = (n: number, min: number): number => (min <= 0 ? 1 : clamp01(n / min));

/** 手牌內容：view 只有本人有；其他人的手牌只知道張數 */
const viewHand = (v: ProgressView, seat: SeatId): readonly string[] => v.players[seat]?.hand ?? [];

const viewAreaCount = (v: ProgressView, seat: SeatId, f: 'any' | 'real' | 'tide' | 'amber'): number =>
  (v.players[seat]?.area ?? []).filter((e) => hasClass(e.card, f)).length;

const viewHandCount = (v: ProgressView, seat: SeatId, f: 'any' | 'tide' | 'amber' | 'forgery' | { action: string }): number =>
  handCountOf(viewHand(v, seat), f);

function progressSpec(v: ProgressView, seat: SeatId, spec: MissionSpec): number {
  const p = v.players[seat]!;
  switch (spec.type) {
    case 'intelCount': {
      const n = viewAreaCount(v, seat, spec.filter);
      if (spec.max !== undefined && n > spec.max) return 0;
      return ratio(n, spec.min);
    }
    case 'handCount':
      return ratio(viewHandCount(v, seat, spec.filter), spec.min);
    case 'handSet': {
      const k = counts(viewHand(v, seat).map((c) => ({ card: c })));
      return (ratio(k.tide, spec.tide) + ratio(k.amber, spec.amber)) / 2;
    }
    case 'handCountOnOut': {
      const rec = v.elims.find((e) => e.seat === seat);
      const n = rec
        ? spec.filter === 'any'
          ? rec.hand
          : typeof spec.filter === 'string'
            ? rec.handColors[spec.filter]
            : 0
        : viewHandCount(v, seat, spec.filter);
      return ratio(n, spec.min);
    }
    case 'campsEliminated':
      return spec.factions.length ? spec.factions.filter((f) => v.elims.some((e) => e.faction === f)).length / spec.factions.length : 1;
    case 'campWiped': {
      let best = 0;
      for (const f of ['tide', 'amber'] as const) {
        const members = v.players.filter((x) => x.identity?.faction === f);
        if (!members.length) continue;
        const dead = members.filter((x) => !x.alive).length;
        best = Math.max(best, dead / members.length);
      }
      return best;
    }
    case 'eliminations': {
      const hits = v.elims.filter((e) => {
        if (spec.byYou && e.by !== seat) return false;
        if (spec.rank === 'secondOrLater' && e.order < 2) return false;
        if (spec.victim === 'withoutRealIntel' && e.hadTrue !== 0) return false;
        if (spec.victim === 'withRealIntel' && e.hadTrue < 1) return false;
        if (spec.victim === 'withRealIntel3' && e.hadTrue < 3) return false;
        if (spec.victim === 'nonDrifter' && e.faction === 'drifter') return false;
        return true;
      });
      return ratio(hits.length, spec.min);
    }
    case 'selfOutOrder': {
      const rec = v.elims.find((e) => e.seat === seat);
      if (!rec) return 0;
      return spec.rank === 'first' ? (rec.order === 1 ? 1 : 0) : rec.order >= 2 ? 1 : 0;
    }
    case 'noEliminations':
      return v.elims.length === 0 ? 1 : 0;
    case 'genderWins': {
      if (spec.fallback !== 'soleSurvivor') return 0;
      if (anyGender(v, spec.gender)) return 0;
      return p.alive && v.players.filter((x) => x.alive).length === 1 ? 1 : 0;
    }
    case 'winDenied':
      // 條件仍可能成立（無人出局）但還沒有人宣告勝利
      return v.elims.length === 0 ? 0.5 : 0;
    case 'borrowed': {
      const extra = p.extraMission;
      if (!extra) return 0;
      const def = characterDef(extra);
      if (spec.excludes.includes(def.id)) return 0;
      const m = missionOf(def, 'brisk');
      if (!m || m.spec.type === 'borrowed') return 0;
      return progressSpec(v, seat, m.spec);
    }
    case 'all':
      return spec.of.reduce((m, sub) => Math.min(m, progressSpec(v, seat, sub)), 1);
    case 'any':
      return spec.of.reduce((m, sub) => Math.max(m, progressSpec(v, seat, sub)), 0);
  }
}

/**
 * 任務進度（0–1）：自己的任務（游離者）與額外任務（不分身分）取較高者。
 * 只看 view 提供的資訊；他人的手牌內容不可見，手牌類任務對他人只能以已知部分估算。
 * 被救援過且任務標了 rescueInvalidates 時為 0。
 */
export function progress(v: ProgressView, seat: SeatId): number {
  const p = v.players[seat]!;
  let best = 0;
  const faction = p.identity?.faction ?? 'drifter';
  if (faction === 'drifter' && p.character) {
    const def = missionOf(characterDef(p.character), v.ruleset);
    if (def && !(def.rescueInvalidates && v.rescues?.some((r) => r.seat === seat))) best = Math.max(best, progressSpec(v, seat, def.spec));
  }
  if (p.extraMission) {
    const m = missionOf(characterDef(p.extraMission), 'brisk');
    if (m) best = Math.max(best, progressSpec(v, seat, m.spec));
  }
  return clamp01(best);
}
