import { type CardDef, type MissionSpec, type RulesetKey } from '@fogport/content';
import type { SeatId } from '@platform/game-sdk';
import { picker, single, start, type KitOptions } from '../fixtures/kit';
import type { AreaEntry, ElimRecord, FState } from '../types';

// missions 測試用的 fixture builder：建立游離者座位 0 的對局，並依 MissionSpec 直接把狀態佈置成
// 任務成立。只給 missions/** 的測試使用。

export type Pick = (pred?: (c: CardDef) => boolean) => string;

export const entry = (card: string): AreaEntry => ({
  card,
  mode: 'sealed',
  origin: 0,
  sender: 0,
  via: 'xmit',
  cause: null,
  turn: 0,
});

/** 座位 0＝游離者；1、3＝青潮會；2＝琥珀社。預設 1 號女性、3 號男性。先手設為 1，避免座位 0 自動抽回合牌 */
export function base(ruleset: RulesetKey, chars: Array<string | null> = [null, null, null, null], opts: Partial<KitOptions> = {}): FState {
  return start({
    ruleset,
    n: 4,
    chars,
    factions: ['drifter', 'tide', 'amber', 'tide'],
    genders: [null, 'female', null, 'male'],
    first: 1,
    ...opts,
  });
}

export function addArea(s: FState, seat: SeatId, token: string): void {
  s.players[seat]!.area.push(entry(token));
}

export function addHand(s: FState, seat: SeatId, tokens: readonly string[]): void {
  s.players[seat]!.hand.push(...tokens);
}

export function recordElim(s: FState, seat: SeatId, x: Partial<ElimRecord> = {}): ElimRecord {
  const p = s.players[seat]!;
  const rec: ElimRecord = {
    seat,
    order: 1,
    by: null,
    cause: { kind: 'rule', seat: null, id: null },
    turn: s.turn,
    hadTrue: 0,
    faction: p.identity.faction,
    hand: 0,
    handColors: { tide: 0, amber: 0, forgery: 0 },
    rescued: false,
    ...x,
  };
  s.elims.push(rec);
  return rec;
}

/** 依 filter 挑一張不重複的牌 */
export function pickFor(pick: Pick, f: 'any' | 'real' | 'tide' | 'amber' | 'forgery' | { action: string }): string {
  if (typeof f === 'object') return pick((c) => c.action === f.action);
  if (f === 'any') return pick();
  if (f === 'real') return pick((c) => c.intel.classes.includes('tide') || c.intel.classes.includes('amber'));
  return pick((c) => c.intel.classes.includes(f));
}

export function addIntel(s: FState, seat: SeatId, pick: Pick, f: 'any' | 'real' | 'tide' | 'amber', n: number): void {
  for (let i = 0; i < n; i++) addArea(s, seat, pickFor(pick, f));
}

export function addHandCards(s: FState, seat: SeatId, pick: Pick, n: number, f: 'any' | 'tide' | 'amber' | 'forgery' | { action: string }): void {
  const cards: string[] = [];
  for (let i = 0; i < n; i++) cards.push(pickFor(pick, f));
  addHand(s, seat, cards);
}

/**
 * 把狀態佈置成 spec 成立。hook 類（genderWins、winDenied）不適用，呼叫端要另外跑輸贏管線。
 * 只動測試狀態（情報區、手牌、出局紀錄、存活），不經流程。
 */
export function meet(s: FState, seat: SeatId, spec: MissionSpec, pick: Pick): void {
  const p = s.players[seat]!;
  switch (spec.type) {
    case 'intelCount':
      addIntel(s, seat, pick, spec.filter, spec.min);
      break;
    case 'handCount':
      addHandCards(s, seat, pick, spec.min, spec.filter);
      break;
    case 'handSet':
      addHand(s, seat, Array.from({ length: spec.tide }, () => pick(single('tide'))));
      addHand(s, seat, Array.from({ length: spec.amber }, () => pick(single('amber'))));
      break;
    case 'handCountOnOut': {
      if (typeof spec.filter === 'object') throw new Error('meet: handCountOnOut 不支援 action filter');
      const rec = recordElim(s, seat, { hand: spec.filter === 'any' ? spec.min : 0 });
      if (spec.filter !== 'any') rec.handColors[spec.filter] = spec.min;
      p.alive = false;
      p.out = 'eliminated';
      break;
    }
    case 'campsEliminated':
      for (const f of spec.factions) {
        const member = s.players.find((x) => x.identity.faction === f)!;
        recordElim(s, member.seat, { faction: f });
      }
      break;
    case 'campWiped': {
      const f = 'amber';
      for (const x of s.players.filter((y) => y.identity.faction === f)) {
        x.alive = false;
        x.out = 'eliminated';
      }
      break;
    }
    case 'eliminations':
      for (let i = 0; i < spec.min; i++) {
        recordElim(s, 1, {
          by: spec.byYou ? seat : null,
          order: spec.rank === 'secondOrLater' ? 2 : 1,
          cause: spec.viaSkill ? { kind: 'skill', seat, id: spec.viaSkill } : { kind: 'rule', seat: null, id: null },
          hadTrue: spec.victim === 'withRealIntel3' ? 3 : spec.victim === 'withRealIntel' ? 1 : 0,
          faction: spec.victim === 'nonDrifter' ? 'tide' : 'amber',
        });
      }
      break;
    case 'selfOutOrder':
      recordElim(s, seat, { order: spec.rank === 'first' ? 1 : 2 });
      p.alive = false;
      p.out = 'eliminated';
      break;
    case 'noEliminations':
      break;
    case 'borrowed':
      p.extraMission = 'c04';
      addIntel(s, seat, pick, 'tide', 3);
      break;
    case 'all':
      for (const sub of spec.of) meet(s, seat, sub, pick);
      break;
    case 'any': {
      const sub = spec.of.find((x) => x.type !== 'genderWins' && x.type !== 'winDenied' && x.type !== 'borrowed');
      if (!sub) throw new Error('meet: any 沒有可佈置的子項');
      meet(s, seat, sub, pick);
      break;
    }
    case 'genderWins':
    case 'winDenied':
      throw new Error(`meet: ${spec.type} 要用輸贏管線佈置`);
  }
}

/** 建立一個「某性別的人宣告組織勝利」的局面：claimant 的情報區放 3 張自己陣營顏色的牌 */
export function factionClaimer(ruleset: RulesetKey, chars: Array<string | null>, claimant: SeatId, opts: Partial<KitOptions> = {}): { s: FState; claimant: SeatId } {
  const s = base(ruleset, chars, opts);
  const pick = picker(ruleset);
  addIntel(s, claimant, pick, s.players[claimant]!.identity.faction === 'amber' ? 'amber' : 'tide', 3);
  return { s, claimant };
}

