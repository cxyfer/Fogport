import type { SeatId } from '@platform/game-sdk';
import type { FState, PState } from '../types';

// 原語 5：回合階段鉤子。階段本身（turnStart → drawPhase → afterDraw → main → xmit → turnEnd）由核心在 flow/turn.ts emit；
// 抽牌張數與替代方式由修飾器（mods.drawCount、mods.drawPhase）決定。這裡是階段內會用到的本回合旗標操作。

export const hasTurnFlag = (p: Pick<PState, 'turnFlags'>, flag: string): boolean => p.turnFlags.includes(flag);

export function setTurnFlag(s: FState, seat: SeatId, flag: string): void {
  const p = s.players[seat]!;
  if (!p.turnFlags.includes(flag)) p.turnFlags.push(flag);
}

/** 本回合跳過抽牌階段（技能在 turnStart 的詢問窗口使用） */
export const skipDrawPhase = (s: FState, seat: SeatId): void => setTurnFlag(s, seat, 'skipDraw');

/** 本回合選了哪一種抽牌替代方式（'std' 以外）；沒有就是 null */
export function drawAltChosen(p: Pick<PState, 'turnFlags'>): string | null {
  const f = p.turnFlags.find((x) => x.startsWith('drawAlt:'));
  const id = f ? f.slice('drawAlt:'.length) : null;
  return id && id !== 'std' ? id : null;
}
