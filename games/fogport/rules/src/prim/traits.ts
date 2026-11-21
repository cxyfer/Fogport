import { cardDef, type ActionId, type IntelClass, type Mode, type RulesetKey } from '@fogport/content';

// 原語 14：牌的分類。純函式，供「棄灰色手牌」「集齊色牌」「不能焚毀加密牌」等條件使用。

export interface Traits {
  /** 可選的傳遞方式（抄檢當情報時任選） */
  modes: Mode[];
  classes: IntelClass[];
  color: 'tide' | 'amber' | 'forgery' | 'dual';
  /** 青報或琥報（含雙色）＝真情報 */
  isTrue: boolean;
  /** 含偽報（經典的青＋偽、琥＋偽也算偽報） */
  isForgery: boolean;
  isDual: boolean;
  encrypted: boolean;
  redirect: boolean;
  effect: ActionId;
}

/** 輕快的加密標記只在輕快規則組有效；經典沒有標記，所以 ruleset 影響 encrypted／redirect */
export function traits(token: string, ruleset: RulesetKey): Traits {
  const c = cardDef(token);
  const cls = c.intel.classes;
  return {
    modes: c.intel.anyMode ? ['sealed', 'open', 'courier'] : [c.intel.mode],
    classes: cls,
    color: cls.length > 1 ? 'dual' : cls[0]!,
    isTrue: cls.includes('tide') || cls.includes('amber'),
    isForgery: cls.includes('forgery'),
    isDual: cls.length > 1,
    encrypted: ruleset === 'brisk' && c.intel.markers.includes('encrypted'),
    redirect: ruleset === 'brisk' && c.intel.markers.includes('redirect'),
    effect: c.action,
  };
}

/** 雙色牌同時屬於兩個類別 */
export const hasColor = (token: string, color: IntelClass): boolean => cardDef(token).intel.classes.includes(color);

/** 兩張牌有共同的類別 */
export function sameColor(a: string, b: string): boolean {
  const bs = cardDef(b).intel.classes;
  return cardDef(a).intel.classes.some((c) => bs.includes(c));
}

/** 「不同顏色」＝沒有共同的類別 */
export const differentColor = (a: string, b: string): boolean => !sameColor(a, b);
