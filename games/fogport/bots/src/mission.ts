import {
  CHARACTERS,
  DECKS,
  characterDef,
  missionOf as missionOfCharacter,
  type IntelClass,
  type MissionDef,
  type Mode,
} from '@fogport/content';
import { counts, type AreaEntry, type ElimView, type FView, type PView } from '@fogport/rules';
import type { SeatId } from '@platform/game-sdk';
import { rulesProgress } from './core';

// 只吃 view 的任務與情報區工具。真正的任務判定在 rules 的 missions（progress／evalSpec）；
// 這裡負責把「假設某張情報進入情報區」「假設某人出局」套進 view，讓評估函式可以問「進度會差多少」。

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

export function areaStats(area: ReadonlyArray<AreaEntry>, me: SeatId): AreaStats {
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

export function withRemovedCard(area: ReadonlyArray<AreaEntry>, token: string, me: SeatId): AreaStats {
  const idx = area.findIndex((e) => e.card === token);
  return areaStats(idx < 0 ? area : area.filter((_, i) => i !== idx), me);
}

/** 只複製需要改動的座位，其餘沿用同一份 view（progress 只讀，不會改狀態） */
export function patchView(v: FView, patches: ReadonlyMap<SeatId, Partial<PView>>, extra: Partial<FView> = {}): FView {
  if (!patches.size) return { ...v, ...extra };
  return {
    ...v,
    ...extra,
    players: v.players.map((p) => {
      const patch = patches.get(p.seat);
      return patch ? { ...p, ...patch } : p;
    }),
  };
}

const tokenCache = new Map<string, string>();

/** 找一張類別組合相同的牌當作假想情報（評估只看類別，不看 token） */
export function tokenFor(ruleset: 'brisk' | 'classic', classes: IntelClass[]): string {
  const key = `${ruleset}|${[...classes].sort().join('+')}`;
  let token = tokenCache.get(key);
  if (!token) {
    const found = DECKS[ruleset].find((c) => [...c.intel.classes].sort().join('+') === [...classes].sort().join('+'));
    token = (found ?? DECKS[ruleset][0]!).token;
    tokenCache.set(key, token);
  }
  return token;
}

/** 以候選人物（與假設的游離者身分）計算任務進度；人物未知時由呼叫端逐一帶入候選 */
export function progressAs(v: FView, seat: SeatId, character: string | null, faction: 'tide' | 'amber' | 'drifter' | null): number {
  if (!character) return 0;
  const view = patchView(
    v,
    new Map([
      [
        seat,
        {
          character,
          charPublic: true,
          ...(faction ? { identity: { token: '?', faction } } : {}),
        } satisfies Partial<PView>,
      ],
    ]),
  );
  return rulesProgress(view, seat);
}

/** 假設 classes 的情報以 meta 的方式進入 seat 的情報區後的任務進度（觀察者為同一位） */
export function progressAfterIntel(
  v: FView,
  seat: SeatId,
  character: string | null,
  faction: 'tide' | 'amber' | 'drifter' | null,
  classes: IntelClass[],
  meta: IntelMeta,
): number {
  if (!character) return 0;
  const p = v.players[seat]!;
  const entry: AreaEntry = {
    card: tokenFor(v.ruleset, classes),
    mode: meta.mode ?? 'sealed',
    origin: meta.origin ?? meta.sender ?? seat,
    sender: meta.sender ?? seat,
    via: 'xmit',
    cause: null,
    turn: v.turn,
  };
  return rulesProgress(
    patchView(v, new Map([[seat, { character, charPublic: true, area: [...p.area, entry], ...(faction ? { identity: { token: '?', faction } } : {}) }]])),
    seat,
  );
}

/** 假設 victim 出局（by）後的任務進度；observer 的人物可一併假設 */
export function progressAfterElim(
  v: FView,
  observer: SeatId,
  victim: SeatId,
  by: SeatId | null,
  character: string | null,
  faction: 'tide' | 'amber' | 'drifter' | null,
): number {
  const p = v.players[victim]!;
  const k = counts(p.area);
  const hc = { tide: 0, amber: 0, forgery: 0 } as ElimView['handColors'];
  for (const token of p.hand) {
    for (const cls of DECKS[v.ruleset].find((c) => c.token === token)?.intel.classes ?? []) hc[cls]++;
  }
  const rec: ElimView = {
    seat: victim,
    order: v.elims.length + 1,
    by,
    cause: { kind: 'intel', seat: by, id: null },
    turn: v.turn,
    hadTrue: k.trueCards,
    faction: p.identity?.faction ?? null,
    hand: p.handCount,
    handColors: hc,
    rescued: false,
  };
  const patches = new Map<SeatId, Partial<PView>>([
    [victim, { alive: false, out: 'eliminated' }],
  ]);
  if (character) {
    patches.set(observer, {
      character,
      charPublic: true,
      ...(faction ? { identity: { token: '?', faction } } : {}),
    });
  }
  return rulesProgress(patchView(v, patches, { elims: [...v.elims, rec] }), observer);
}

export function missionOfSeat(v: FView, seat: SeatId): MissionDef | null {
  const ch = v.players[seat]?.character;
  return ch ? missionOfCharacter(characterDef(ch), v.ruleset) : null;
}

export interface MissionCand {
  character: string;
  /** 任務 id（'c07.brisk' 等），統計與快取用 */
  mission: string;
  weight: number;
}

const candCache = new WeakMap<FView, Map<SeatId, MissionCand[]>>();

/**
 * 座位 q 可能的機密任務候選（只用公開資訊）：
 * 人物已公開＝單一任務；蓋著時從尚未被公開選走的人物中推估。
 * 輕快只有狀態人物會蓋著（固定人物選角時只能翻開）；經典只有開局蓋著的 c01–c10 會是未知。
 */
export function missionCandidates(v: FView, q: SeatId): MissionCand[] {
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
    const def = missionOfCharacter(characterDef(known), v.ruleset);
    out = def ? [{ character: known, mission: def.id, weight: 1 }] : [];
  } else {
    const taken = new Set<string>();
    for (const p of v.players) if (p.seat !== q && p.character) taken.add(p.character);
    if (v.seat !== null) for (const o of v.players[v.seat]!.options ?? []) taken.add(o);
    let pool = CHARACTERS.filter((c) => !taken.has(c.id));
    if (v.ruleset === 'classic') pool = pool.filter((c) => c.classicHidden);
    else pool = pool.filter((c) => c.briskForm === 'state');
    if (!pool.length) pool = CHARACTERS.slice();
    const by = new Map<string, MissionCand>();
    for (const c of pool) {
      const def = missionOfCharacter(c, v.ruleset);
      if (!def) continue;
      const cur = by.get(def.id);
      if (cur) cur.weight++;
      else by.set(def.id, { character: c.id, mission: def.id, weight: 1 });
    }
    out = [...by.values()];
  }
  perView.set(q, out);
  return out;
}

/** 候選任務中尚未達成的權重比例；存活玩家的任務若已達成，對局早已結束 */
export function unmetShare(v: FView, q: SeatId): number {
  const cands = missionCandidates(v, q);
  if (!cands.length) return 1;
  let total = 0;
  let unmet = 0;
  for (const c of cands) {
    total += c.weight;
    if (progressAs(v, q, c.character, 'drifter') < 1) unmet += c.weight;
  }
  return total ? unmet / total : 1;
}
