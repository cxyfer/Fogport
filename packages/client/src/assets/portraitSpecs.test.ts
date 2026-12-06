import { describe, expect, it } from 'vitest';
import { BG, LEGACY_PORTRAIT_IDS, NEW_BG_KEYS, NEW_PORTRAIT_IDS, NEW_PORTRAIT_ROSTER, PORTRAIT_SPECS } from './portraitSpecs';
import type { Spec } from './portraitSpecs';

const EXPECTED_IDS = Array.from({ length: 25 }, (_, i) => `c${String(i + 1).padStart(2, '0')}`);
const specOf = (id: string): Spec => PORTRAIT_SPECS[id]!;

/* ---------- 色彩工具 ---------- */

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

function hue(hex: string): { h: number; s: number } {
  const [r, g, b] = rgb(hex).map((v) => v / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0 };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s };
}

function lab(hex: string): [number, number, number] {
  const lin = (c: number) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [R, G, B] = rgb(hex).map(lin) as [number, number, number];
  const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047;
  const Y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
  const Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
}

const deltaE = (a: string, b: string) => Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]!));

/* ---------- 測試 ---------- */

describe('新人物肖像規格（c01–c25）', () => {
  it('25 個 id 都有規格，且名冊與規格一一對應', () => {
    expect([...NEW_PORTRAIT_IDS]).toEqual(EXPECTED_IDS);
    expect(NEW_PORTRAIT_ROSTER.map((r) => r.id)).toEqual(EXPECTED_IDS);
    for (const id of EXPECTED_IDS) expect(PORTRAIT_SPECS[id], id).toBeDefined();
  });

  it('舊 21 位規格仍保留到整合時再移除', () => {
    expect(LEGACY_PORTRAIT_IDS).toHaveLength(21);
    for (const id of LEGACY_PORTRAIT_IDS) expect(PORTRAIT_SPECS[id], id).toBeDefined();
  });

  it('背景色調兩兩不同，且色差足夠一眼區分', () => {
    const keys = EXPECTED_IDS.map((id) => specOf(id).bg);
    expect(new Set(keys).size).toBe(25);
    for (const k of keys) expect(NEW_BG_KEYS).toContain(k);
    const pairs: string[] = [];
    for (let i = 0; i < keys.length; i++)
      for (let j = i + 1; j < keys.length; j++) {
        const d = deltaE(BG[keys[i]!][1], BG[keys[j]!][1]);
        if (d < 15) pairs.push(`${keys[i]}-${keys[j]}: ${d.toFixed(1)}`);
      }
    expect(pairs).toEqual([]);
  });

  it('背景色相避開陣營色相（青綠、琥珀、藍紫與梅紫）', () => {
    for (const k of NEW_BG_KEYS) {
      for (const hex of BG[k]) {
        const { h, s } = hue(hex);
        if (s < 0.15) continue; // 近乎灰色，沒有色相可言
        const zones: Array<[string, number, number]> = [
          ['青綠', 140, 204],
          ['琥珀', 22, 60],
          ['藍紫與梅紫', 232, 332],
        ];
        for (const [name, lo, hi] of zones) expect(h >= lo && h <= hi, `${k} ${hex} 落在${name}色相（${h.toFixed(0)}°）`).toBe(false);
      }
    }
  });

  it('髮型加帽子的組合不重複，帽子也不重複', () => {
    const combos = EXPECTED_IDS.map((id) => `${specOf(id).hair}|${specOf(id).hat}`);
    expect(new Set(combos).size).toBe(25);
    const hats = EXPECTED_IDS.map((id) => specOf(id).hat).filter((h) => h !== 'none');
    expect(new Set(hats).size).toBe(hats.length);
  });

  it('任兩位在髮型、帽子、眼鏡、鬍子、上身、道具中至少有 3 項不同', () => {
    const fields = (s: Spec) => [s.hair, s.hat, s.glasses, s.facial, s.torso, [...s.acc].sort().join('+')];
    const close: string[] = [];
    for (let i = 0; i < EXPECTED_IDS.length; i++)
      for (let j = i + 1; j < EXPECTED_IDS.length; j++) {
        const a = fields(specOf(EXPECTED_IDS[i]!));
        const b = fields(specOf(EXPECTED_IDS[j]!));
        const diff = a.filter((v, k) => v !== b[k]).length;
        if (diff < 3) close.push(`${EXPECTED_IDS[i]}-${EXPECTED_IDS[j]}: ${diff}`);
      }
    expect(close).toEqual([]);
  });

  it('上身加道具的組合不重複', () => {
    const sig = EXPECTED_IDS.map((id) => `${specOf(id).torso}|${[...specOf(id).acc].sort().join('+')}`);
    expect(new Set(sig).size).toBe(25);
  });
});
