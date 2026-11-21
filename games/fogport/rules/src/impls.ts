import type { SkillEffect } from '@fogport/content';
import type { CardImpl, SkillImpl } from './registry';
import type { CardEffectId } from './types';

/**
 * 實作表的查詢入口。表由 module.ts 在載入時安裝（installImpls），而不是在這裡直接匯入 cards／skills：
 * 實作檔會匯入 prim／events，而那兩者又需要查詢實作，靜態匯入會形成載入階段的循環（B13 的次要項）。
 * 查詢函式一律在呼叫時才讀取表。
 */
let CARDS: Record<string, CardImpl> = {};
let SKILLS: Record<string, SkillImpl | undefined> = {};

/** 由 module.ts 呼叫一次。測試若直接使用核心（不經 module）要先匯入 module. */
export function installImpls(cards: Record<string, CardImpl>, skills: Record<string, SkillImpl | undefined>): void {
  CARDS = cards;
  SKILLS = skills;
}

const installed = () => Object.keys(CARDS).length > 0;

export const cardImpl = (effect: CardEffectId): CardImpl => {
  if (!installed()) throw new Error('impls: not installed (import ./module first)');
  const i = CARDS[effect];
  if (!i) throw new Error(`no card impl for ${effect}`);
  return i;
};

export const skillImpl = (effect: SkillEffect): SkillImpl | undefined => SKILLS[effect];

/**
 * 依 fx 步驟的 impl 字串取得實作：'card:probe'、'skill:snipeOneIntel'，
 * 以及 'intel:notice'（牌被收下當情報時的效果 CardImpl.onReceivedAsIntel；收下者仍存活才結算）
 */
export function implByKey(key: string): { card?: CardImpl; skill?: SkillImpl } {
  const [kind, name] = key.split(':') as [string, string];
  if (kind === 'card') return { card: CARDS[name as CardEffectId] };
  if (kind === 'intel') {
    const c = CARDS[name as CardEffectId];
    if (!c?.onReceivedAsIntel) return {};
    return { card: { ...c, valid: (s, act) => s.players[act.by]!.alive, resolve: c.onReceivedAsIntel } };
  }
  return { skill: SKILLS[name as SkillEffect] };
}
