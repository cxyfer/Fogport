import { characterDef, skillDef, skillsOf as contentSkills } from '@fogport/content';
import type { SeatId } from '@platform/game-sdk';
import type { FEvent, FState } from '../types';

// 原語 9：技能暫借（c19.b1）。借入的技能沿用借用者的狀態與次數；出借者暫時失去該技能，回合結束歸還。

/** 可以被借走的技能：對方存活、擁有該技能、不是狀態技能（輕快 fixed），而且沒被借走或借入過 */
export function borrowable(s: FState, from: SeatId, skill: string): boolean {
  const p = s.players[from];
  if (!p || !p.alive || !p.character || p.lent || p.borrowed) return false;
  const def = contentSkills(characterDef(p.character), s.ruleset).find((d) => d.id === skill);
  if (!def) return false;
  return def.ruleset === 'brisk' ? def.state === 'fixed' : true;
}

export function borrowSkill(s: FState, seat: SeatId, from: SeatId, skill: string, ev: FEvent[]): boolean {
  const me = s.players[seat]!;
  if (!me.alive || me.borrowed || seat === from || !borrowable(s, from, skill)) {
    ev.push({ t: 'fizzle', item: null, skill: null, reason: 'cond' });
    return false;
  }
  skillDef(skill);
  me.borrowed = { skill, from };
  s.players[from]!.lent = skill;
  ev.push({ t: 'borrow', seat, from, skill });
  return true;
}

/** 回合結束：全部歸還（借用期間出借者出局也一樣） */
export function returnBorrowed(s: FState): void {
  for (const p of s.players) {
    if (p.borrowed) {
      const from = s.players[p.borrowed.from]!;
      if (from.lent === p.borrowed.skill) from.lent = null;
      p.borrowed = null;
    }
  }
}
