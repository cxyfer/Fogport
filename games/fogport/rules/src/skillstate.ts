import { characterDef, skillDef, skillsOf as contentSkills, type SkillDef, type SkillUses } from '@fogport/content';
import type { SeatId } from '@platform/game-sdk';
import type { ViewLike } from './types';

export type { SkillUses };

/** 技能使用次數（D-RULE-12 資料驅動，K5）：內容層的 SkillDef.uses；省略＝每回合一次 */
export const usesOf = (def: SkillDef): SkillUses => def.uses ?? { perTurn: 1 };

export interface SkillRef {
  def: SkillDef;
  /** 技能暫借來的（c19.b1） */
  borrowed: boolean;
}

/**
 * 某座位目前擁有的技能：人物技能（扣掉被借走的）加上借來的。
 * character 為 null（測試接縫的「無人物座位」）時一律回傳空陣列。
 * 只看人物是否可見由呼叫端負責：legal 對他人只能看到翻開的人物。
 */
export function skillsOf(s: ViewLike, seat: SeatId): SkillRef[] {
  const p = s.players[seat];
  if (!p || !p.character) return [];
  const out: SkillRef[] = contentSkills(characterDef(p.character), s.ruleset)
    .filter((d) => d.id !== p.lent)
    .map((def) => ({ def, borrowed: false }));
  if (p.borrowed) out.push({ def: skillDef(p.borrowed.skill), borrowed: true });
  return out;
}

/**
 * 輕快：requires 'open'＝人物翻開時可用；'covered'＝蓋著時可用（發動後翻開）。
 * 經典：●＝蓋著時可用、○◎＝翻開時才有效。兩者都由內容層的 requires 表達。
 */
export function skillState(p: { faceUp: boolean }, def: SkillDef): 'usable' | 'inactive' {
  return def.requires === 'open' ? (p.faceUp ? 'usable' : 'inactive') : p.faceUp ? 'inactive' : 'usable';
}

/** 這位玩家的這個技能現在能不能用（不含時機與目標）：存活、狀態、次數、限定技 */
export function skillAvailable(s: ViewLike, seat: SeatId, def: SkillDef, seq: number | null = null): boolean {
  const p = s.players[seat];
  if (!p || !p.alive || !p.character) return false;
  if (skillState(p, def) !== 'usable') return false;
  if (def.kind === 'active') {
    const u = usesOf(def);
    if (u.perTurn !== null && (p.turnUses[def.id] ?? 0) >= u.perTurn) return false;
    if (u.perPoint && seq !== null && p.pointUses.some((x) => x.skill === def.id && x.seq === seq)) return false;
  }
  if (def.ruleset === 'classic' && def.limited && p.gameUses.includes(def.id)) return false;
  return true;
}

/** 發動後人物的狀態：輕快 covered 需求→翻開；輕快 open 且為狀態技（隱）→蓋起；經典 ●→翻開 */
export function faceAfterUse(def: SkillDef): boolean | null {
  if (def.ruleset === 'brisk') {
    if (def.state === 'fixed') return null;
    return def.requires === 'covered' ? true : false;
  }
  return def.requires === 'covered' ? true : null;
}
