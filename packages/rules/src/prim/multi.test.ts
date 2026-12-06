import { describe, expect, it } from 'vitest';
import type { FxCtx } from '../registry';
import type { Act, Question } from '../types';
import { askCardLoop, retarget, stepCardLoop, type CardLoop } from './multi';

// 原語 13：多目標與按需選擇（一次選一張的迴圈）

function fakeCtx() {
  const asked: Array<{ seat: number; q: Question; phase: number; data: unknown }> = [];
  const ctx = { ask: (seat: number, q: Question, phase: number, data: unknown = null) => void asked.push({ seat, q, phase, data }) } as unknown as FxCtx;
  return { ctx, asked };
}

const loop = (picked: string[]): CardLoop => ({ zone: 'hand', owner: 1, options: ['a', 'b', 'c', 'd'], picked, min: 2, max: 3, label: 'pick' });

describe('一次選一張的迴圈', () => {
  it('未達下限：不能完成；達到下限後多一個「完成」；已選的牌不再出現在選項', () => {
    const f1 = fakeCtx();
    askCardLoop(f1.ctx, 1, loop([]), 1);
    expect(f1.asked[0]!.q).toMatchObject({ q: 'cards', options: ['a', 'b', 'c', 'd'], pickMin: 1, pickMax: 1, done: false });
    const f2 = fakeCtx();
    askCardLoop(f2.ctx, 1, loop(['a', 'b']), 1);
    expect(f2.asked[0]!.q).toMatchObject({ options: ['c', 'd'], pickMin: 0, done: true });
    expect(f2.asked[0]!.data).toEqual(['a', 'b']);
  });

  it('stepCardLoop：[] 表示完成；達到上限自動完成', () => {
    expect(stepCardLoop(loop(['a', 'b']), [])).toEqual({ picked: ['a', 'b'], finished: true });
    expect(stepCardLoop(loop(['a']), ['b'])).toEqual({ picked: ['a', 'b'], finished: false });
    expect(stepCardLoop(loop(['a', 'b']), ['c'])).toEqual({ picked: ['a', 'b', 'c'], finished: true });
  });
});

describe('retarget', () => {
  it('多目標只改第一個；沒有目標時不動', () => {
    const act = { targets: [1, 2] } as Act;
    retarget(act, 3);
    expect(act.targets).toEqual([3, 2]);
    const none = { targets: [] } as unknown as Act;
    retarget(none, 3);
    expect(none.targets).toEqual([]);
  });
});
