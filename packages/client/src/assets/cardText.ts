/*
 * 卡面文字的量測與折行（純函式，沒有 React 相依，方便測試溢位）。
 * 座標單位與 Card.tsx 的 630×880 畫布相同。
 */

const CJK = /[⺀-鿿＀-￯　-〿]/;
const NO_LINE_START = new Set(['，', '。', '；', '：', '、', '）', '」', '』', '！', '？', ',', '.', ';', ':', '!', '?', ')']);

function charEm(ch: string): number {
  if (CJK.test(ch)) return 1;
  if (ch === ' ') return 0.3;
  if (/[A-Z]/.test(ch)) return 0.74;
  if (/[iljtfI.,;:'!|]/.test(ch)) return 0.32;
  if (/[mwMW]/.test(ch)) return 0.9;
  return 0.6;
}

/** 以 em 為單位估計寬度 */
export function measure(text: string): number {
  let w = 0;
  for (const ch of text) w += charEm(ch);
  return w;
}

/** 依字級與最大寬度折行；標點不能放在行首（禁則） */
export function wrap(text: string, fs: number, maxW: number): string[] {
  const tokens = text.match(/[⺀-鿿＀-￯　-〿]|[^\s⺀-鿿＀-￯　-〿]+|\s+/g) ?? [];
  const lines: string[] = [];
  let cur: string[] = [];
  const width = (xs: string[]) => measure(xs.join('').trimEnd()) * fs;
  for (const tk of tokens) {
    if (/^\s+$/.test(tk)) {
      if (cur.length) cur.push(' ');
      continue;
    }
    if (cur.length && width([...cur, tk]) > maxW) {
      if (NO_LINE_START.has(tk) && cur.length > 1) {
        const last = cur.pop()!;
        lines.push(cur.join('').trimEnd());
        cur = [last, tk];
      } else {
        lines.push(cur.join('').trimEnd());
        cur = [tk];
      }
    } else {
      cur.push(tk);
    }
  }
  if (cur.join('').trim()) lines.push(cur.join('').trim());
  return lines;
}

/* ---------- 效果文字區 ---------- */

/** 文字區左緣、第一行基線、最後一行基線上限、可用寬度、行高倍率 */
export const EFFECT_X = 44;
export const EFFECT_TOP = 522;
export const EFFECT_BOTTOM = 700;
export const EFFECT_WIDTH = 546;
export const EFFECT_LINE_HEIGHT = 1.42;
/** 由大到小嘗試的字級；最小字級仍放不下才會截斷 */
export const EFFECT_SIZES = [38, 34, 31, 28, 26, 24];

/** 某字級在文字區裡最多放幾行 */
export function maxLinesFor(fs: number): number {
  return Math.floor((EFFECT_BOTTOM - EFFECT_TOP) / (fs * EFFECT_LINE_HEIGHT)) + 1;
}

export interface TextLayout {
  lines: string[];
  fs: number;
  /** 最小字級仍放不下，結尾被截成刪節號 */
  truncated: boolean;
}

/** 由大到小試字級，行數不超過該字級的上限；仍放不下就截斷加刪節號 */
export function layoutEffectText(text: string): TextLayout {
  for (const fs of EFFECT_SIZES) {
    const lines = wrap(text, fs, EFFECT_WIDTH);
    if (lines.length <= maxLinesFor(fs)) return { lines, fs, truncated: false };
  }
  const fs = EFFECT_SIZES[EFFECT_SIZES.length - 1]!;
  const lines = wrap(text, fs, EFFECT_WIDTH).slice(0, maxLinesFor(fs));
  lines[lines.length - 1] = lines[lines.length - 1]!.replace(/.$/, '…');
  return { lines, fs, truncated: true };
}

/** 牌名的字級：單行放得下的最大字級（正常版上限 54，精簡版上限 104） */
export function nameFontSize(name: string, compact: boolean, maxWidth: number): number {
  const em = Math.max(1, measure(name));
  return compact ? Math.min(104, 520 / em) : Math.min(54, maxWidth / em);
}
