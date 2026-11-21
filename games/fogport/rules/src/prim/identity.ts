import { CHARACTERS, type Faction } from '@fogport/content';
import type { SeatId } from '@platform/game-sdk';
import type { FEvent, FState } from '../types';
import { rng, union } from '../util';

// 原語 8：身分操作。寫入 idKnownBy、idRevealed、bond、extraMission、origIdentity。
// 公開性見 ENGINE_DESIGN §2.9：仇敵／雇主公開；檢視到的身分只有檢視者知道；額外任務只有本人知道。

/** 開局指定仇敵／雇主：只寫入 bond（要問誰由技能的 fx 用 ask 完成） */
export function bondSetup(s: FState, seat: SeatId, kind: 'nemesis' | 'employer', of: SeatId, ev: FEvent[]): boolean {
  const target = s.players[of];
  if (!target || of === seat || !target.alive) return false;
  s.players[seat]!.bond = { kind, seat: of };
  ev.push({ t: 'bond', seat, kind, of });
  return true;
}

/** viewer 檢視 of 的身分牌（只有檢視者知道） */
export function viewIdentity(s: FState, viewer: SeatId, of: SeatId, ev: FEvent[]): void {
  const t = s.players[of]!;
  if (viewer !== of) t.idKnownBy = union(t.idKnownBy, [viewer]);
  ev.push({ t: 'id-seen', seat: viewer, of, identity: { ...t.identity } });
}

/** 宣言 of 的陣營並檢視；猜對與否公開。呼叫端依結果決定翻開誰的身分 */
export function guessIdentity(s: FState, by: SeatId, of: SeatId, faction: Faction, ev: FEvent[]): boolean {
  const correct = s.players[of]!.identity.faction === faction;
  viewIdentity(s, by, of, ev);
  ev.push({ t: 'id-guess', seat: by, of, faction, correct });
  return correct;
}

/** 翻開身分牌（公開）。輕快 c13.b1 的「身分只能翻開一次」：已用過就回傳 false，`once` 為 true 時才檢查並記錄 */
export function revealIdentity(s: FState, seat: SeatId, ev: FEvent[], once = false): boolean {
  const p = s.players[seat]!;
  if (once) {
    if (p.idRevealUsed) return false;
    p.idRevealUsed = true;
  }
  p.idRevealed = true;
  ev.push({ t: 'id-reveal', seat, identity: { ...p.identity } });
  return true;
}

/**
 * 換身分（c21.k2）：taker 把自己的身分牌移出遊戲（a.origIdentity，沒有人看得到），得到剛出局者的身分牌。
 * 出局者的 identity 仍記著自己原本那張（與 taker 共用同一個 token；出局紀錄、賽後統計與 R-WIN-02 都用它），
 * 但那張牌已被取走，所以出局時不公開（idTakenBy）。知道那張牌的人：出局者本人、taker、原本就知道的人。
 */
export function swapIdentityOnElim(s: FState, taker: SeatId, dead: SeatId, ev: FEvent[]): boolean {
  const a = s.players[taker]!;
  const d = s.players[dead]!;
  if (taker === dead || !a.alive || d.idTakenBy !== null || d.idRevealed) return false;
  const card = { ...d.identity };
  a.origIdentity = a.identity;
  a.identity = card;
  a.idRevealed = false;
  a.idKnownBy = union(d.idKnownBy, [dead]).filter((x) => x !== taker);
  d.idKnownBy = union(d.idKnownBy, [taker]);
  d.idTakenBy = taker;
  ev.push({ t: 'id-swap', seat: taker, of: dead });
  return true;
}

/** 額外任務（c21.b2）：從沒有發給任何人的人物中抽一位，排除名單內的重抽；抽完都不合格就沒有 */
export function drawExtraMission(s: FState, seat: SeatId, excludes: readonly string[]): string | null {
  const dealt = new Set<string>();
  for (const p of s.players) for (const o of p.options) dealt.add(o);
  const pool = CHARACTERS.map((c) => c.id as string).filter((id) => !dealt.has(id) && !excludes.includes(id));
  if (!pool.length) {
    s.players[seat]!.extraMission = null;
    return null;
  }
  const pick = rng(s).pick(pool);
  s.players[seat]!.extraMission = pick;
  return pick;
}
