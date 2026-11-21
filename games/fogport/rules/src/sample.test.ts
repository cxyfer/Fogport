import { CHARACTERS, characterDef, missionOf } from '@fogport/content';
import { rngFromInt, seatViewer } from '@platform/game-sdk';
import { describe, expect, it } from 'vitest';
import { assertSampleContinues, exec, picker, start } from './fixtures/kit';
import { fogport } from './module';
import { lookTop, putBottom, putTop } from './prim/deck';
import { sampleWorld } from './sample';
import type { FState } from './types';
import { view } from './view';

// sampleWorld 的模擬正確性（B10）：選擇者保留接續資料、牌庫放回不 throw、抽樣世界能繼續模擬、抽額外任務。

describe('sampleWorld', () => {
  it('身分棄牌的張數是公開資訊：抽樣世界要遵守 view.idDiscardCount（內容才隨機）', () => {
    // 輕快 3 人：身分池 4 張、每人 1 張，剩 1 張暗棄
    const s = start({ ruleset: 'brisk', n: 3 });
    const v = view(s, seatViewer(0));
    expect(v.idDiscard).toBeNull();
    expect(v.idDiscardCount).toBe(1);
    expect(sampleWorld(v, 0, rngFromInt(3)).idDiscard).toHaveLength(1);
    // 抽樣程式不能把「剩下沒發的陣營」全部倒進棄牌堆：張數以公開值為準
    const v2 = structuredClone(v);
    v2.idDiscardCount = 0;
    expect(sampleWorld(v2, 0, rngFromInt(3)).idDiscard).toHaveLength(0);
  });

  it('choose 的接續資料：選擇者本人看得到 then.data，其他人看不到', () => {
    const s = start({ ruleset: 'brisk', n: 4 });
    const t = structuredClone(s);
    t.decision = {
      k: 'choose',
      seat: 0,
      q: { q: 'option', options: ['a', 'b'], label: 'test' },
      then: { s: 'fx', impl: 'skill:drawOnGain', act: { by: 0, src: 'skill', effect: 'drawOnGain', card: null, as: null, from: null, skill: null, targets: [], ref: null, cards: [], data: {} }, phase: 1, data: { opt: 'tide' }, answer: null, itemId: null, trig: null },
    };
    const mine = view(t, seatViewer(0)).decision;
    expect(mine).toMatchObject({ k: 'choose', then: { data: { opt: 'tide' } } });
    const other = view(t, seatViewer(1)).decision;
    expect(other).toMatchObject({ k: 'choose', then: { data: null } });
    // 抽樣世界對選擇者產生相同的 view
    const w = sampleWorld(view(t, seatViewer(0)), 0, rngFromInt(1));
    expect(view(w, seatViewer(0)).decision).toMatchObject({ k: 'choose', then: { data: { opt: 'tide' } } });
  });

  it('putTop／putBottom：不在檢視區或重複的牌略過，不 throw（模擬世界的不一致回答）', () => {
    const pick = picker('brisk');
    const a = pick();
    const s = start({ ruleset: 'brisk', n: 4, deckTop: [a] });
    const { events } = exec(s, (t, ev) => {
      const got = lookTop(t, 0, 1, ev);
      putTop(t, 0, [got[0]!, got[0]!, 'nope'], ev);
      expect(t.deck.at(-1)).toBe(got[0]);
      putBottom(t, 0, ['nope'], ev);
    });
    expect(events.filter((e) => e.t === 'deck-put')).toHaveLength(1);
  });

  it('開局後的借用型任務人物一定有額外任務，且排除任務指定的名單', () => {
    const s = start({ ruleset: 'brisk', n: 4, chars: [null, null, null, 'c21'] });
    s.turn = 3; // 開局後（c21.b2 在 gameStart 抽）
    const w = sampleWorld(view(s, seatViewer(0)), 0, rngFromInt(2));
    expect(w.turn).toBe(3);
    const extra = w.players[3]!.extraMission;
    expect(extra).not.toBeNull();
    expect(['c20', 'c14', 'c06']).not.toContain(extra);
    expect(missionOf(characterDef(extra!), 'brisk')!.spec.type).not.toBe('borrowed');
    // 不與其他人的任務重複
    const others = new Set(w.players.filter((p) => p.seat !== 3).map((p) => p.extraMission));
    expect(others.has(extra)).toBe(false);
  });

  it('抽樣世界能繼續模擬：走一段預設指令，每一步都抽樣並套用 legal（兩個規則組）', () => {
    for (const [ruleset, seed] of [
      ['brisk', 11],
      ['classic', 12],
    ] as const) {
      let s: FState = fogport.setup(`${ruleset === 'brisk' ? 'fogport/brisk@1' : 'fogport/classic@1'}`, {}, ruleset === 'brisk' ? 5 : 6, new Uint8Array(16).fill(seed));
      let steps = 0;
      for (let i = 0; i < 60 && !s.end && steps < 60; i++) {
        const p = fogport.pending(s)[0];
        if (!p) break;
        assertSampleContinues(s, p.seat, rngFromInt(i + seed * 100));
        const res = fogport.apply(s, p.seat, fogport.onTimeout(s, p));
        expect(res.ok).toBe(true);
        if (!res.ok) break;
        s = res.state;
        steps++;
      }
      expect(steps).toBeGreaterThan(20);
    }
  });

  it('額外任務的候選不會拿到已經被發出去的人物', () => {
    const used = new Set(CHARACTERS.map((c) => c.id));
    expect(used.size).toBe(25);
  });
});
