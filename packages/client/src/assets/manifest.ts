import { ACTION_IDS, CHARACTERS } from '@fogport/content';
import { ACTION_ICON_NAMES, ICON_NAMES } from './icons';

/**
 * 資產 manifest（ART §11）：以 id 對應資產。
 * 預設全部由 SVG 元件繪製；日後委託插畫時，用 registerRaster 以點陣圖覆寫同一個 id，不用改程式。
 */
export const ASSET_IDS: readonly string[] = [
  ...ICON_NAMES.map((n) => `icon/${n}`),
  ...ACTION_ICON_NAMES.map((a) => `icon/action-${a}`),
  'mark/class-tide',
  'mark/class-amber',
  'mark/class-forgery',
  'mark/faction-tide',
  'mark/faction-amber',
  'mark/faction-drifter',
  ...CHARACTERS.map((c) => `portrait/${c.id}`),
  'portrait/neutral',
  'portrait/folder-back',
  'card/back',
  ...ACTION_IDS.map((a) => `card/totem-${a}`),
  'stamp/received',
  'stamp/void',
  'stamp/eliminated',
  'stamp/knocked-out',
  'stamp/secret',
  'stamp/winner',
];

const rasters = new Map<string, string>();

/** 登記點陣圖（例如 import 進來的 png／webp URL）；同一個 id 之後改用 <img> 呈現 */
export function registerRaster(id: string, url: string): void {
  rasters.set(id, url);
}

/** 取得已登記的點陣圖 URL；沒有則回傳 null（維持 SVG） */
export function rasterFor(id: string): string | null {
  return rasters.get(id) ?? null;
}
