import { fogport, legal, type FCmd, type FState } from '@fogport/rules';
import { seatViewer } from '@platform/game-sdk';
import { describe, expect, it } from 'vitest';
import { candidates, clickCard, looseCommands, refine, simpleCommands, type Draft } from './selection';

const L = (cmds: FCmd[]) => cmds;

describe('legal 驅動的操作流程', () => {
  it('只有一個候選時可以直接送出', () => {
    const cmds = L([{ t: 'end' }, { t: 'play', card: 'b01' }]);
    expect(refine(cmds, { card: 'b01' })).toEqual({ kind: 'ready', cmd: { t: 'play', card: 'b01' } });
    expect(simpleCommands(cmds)).toEqual([{ t: 'end' }]);
  });

  it('目標不同時先選目標座位', () => {
    const cmds = L([
      { t: 'play', card: 'b02', target: 1 },
      { t: 'play', card: 'b02', target: 3 },
    ]);
    expect(refine(cmds, { card: 'b02' })).toEqual({ kind: 'target', seats: [1, 3] });
    expect(refine(cmds, { card: 'b02', target: 3 })).toMatchObject({ kind: 'ready' });
  });

  it('焚毀：先選情報（決定了目標）', () => {
    const cmds = L([
      { t: 'play', card: 'b03', target: 1, ref: 'b10' },
      { t: 'play', card: 'b03', target: 2, ref: 'b11' },
    ]);
    expect(refine(cmds, { card: 'b03' })).toMatchObject({ kind: 'ref', options: [{ target: 1, ref: 'b10' }, { target: 2, ref: 'b11' }] });
  });

  it('傳出可以選方向', () => {
    const cmds = L([
      { t: 'transmit', card: 'b04', dir: 'cw' },
      { t: 'transmit', card: 'b04', dir: 'ccw' },
    ]);
    expect(refine(cmds, { card: 'b04' })).toEqual({ kind: 'dir', dirs: ['cw', 'ccw'] });
  });

  it('技能支付兩張手牌：逐張選，選滿才 ready', () => {
    const cmds = L([
      { t: 'skill', skill: 'h09.strike', cards: ['a', 'b'] },
      { t: 'skill', skill: 'h09.strike', cards: ['a', 'c'] },
      { t: 'skill', skill: 'h09.strike', cards: ['b', 'c'] },
    ]);
    let d: Draft = { skill: 'h09.strike' };
    expect(refine(cmds, d)).toMatchObject({ kind: 'cards', count: 2 });
    d = clickCard(cmds, d, 'a');
    expect(refine(cmds, d)).toMatchObject({ kind: 'cards', count: 1, options: ['b', 'c'] });
    d = clickCard(cmds, d, 'c');
    expect(refine(cmds, d)).toEqual({ kind: 'ready', cmd: { t: 'skill', skill: 'h09.strike', cards: ['a', 'c'] } });
  });

  it('草稿為空時只列沒有其他入口的指令，不重複', () => {
    const cmds = L([{ t: 'pass' }, { t: 'play', card: 'b01' }, { t: 'heir', target: 2 }]);
    // 舊版會把 pass 與出牌也列進 choose，和簡單指令按鈕重複
    expect(looseCommands(cmds)).toEqual([{ t: 'heir', target: 2 }]);
  });

  for (const [rulesetId, seats, fill] of [
    ['fogport/brisk@1', 5, 3],
    ['fogport/classic@1', 6, 7],
  ] as const) {
    it(`真實對局（${rulesetId}）：每個合法指令都恰好有一個 UI 入口，而且能收斂到它`, () => {
      let s: FState = fogport.setup(rulesetId, {}, seats, new Uint8Array(32).fill(fill));
      for (let step = 0; step < 400 && !s.end; step++) {
        const p = fogport.pending(s)[0]!;
        const cmds = legal(fogport.view(s, seatViewer(p.seat)), p.seat);
        const simple = simpleCommands(cmds);
        const looseCmds = looseCommands(cmds);
        // 選人物有專用面板，不走這個流程
        for (const c of cmds.filter((x) => x.t !== 'pick')) {
          const entries = [simple.includes(c), looseCmds.includes(c), 'card' in c && !!c.card, 'skill' in c && !!c.skill].filter(Boolean).length;
          expect(entries, JSON.stringify(c)).toBe(1);
          if (simple.includes(c) || looseCmds.includes(c)) continue;
          // 牌或技能：依照 UI 的方式一步步填入草稿，最後一定要收斂到這個指令
          let d: Draft = 'card' in c && c.card ? { card: c.card } : { skill: (c as { skill: string }).skill };
          for (let i = 0; i < 6; i++) {
            const need = refine(cmds, d);
            if (need.kind === 'ready' || need.kind === 'none' || need.kind === 'choose') break;
            const cc = c as Record<string, unknown>;
            if (need.kind === 'ref') d = { ...d, ref: cc.ref as string, target: cc.target as number };
            else if (need.kind === 'target') d = { ...d, target: cc.target as number };
            else if (need.kind === 'dir') d = { ...d, dir: cc.dir as 'cw' };
            else if (need.kind === 'cards') d = { ...d, cards: [...(d.cards ?? []), (cc.cards as string[]).find((x) => !d.cards?.includes(x))!] };
          }
          const need = refine(cmds, d);
          // choose（草稿非空時會列成按鈕）裡也必須包含它
          if (need.kind === 'choose') expect(need.cmds).toContainEqual(c);
          else expect(need.kind === 'ready' ? need.cmd : candidates(cmds, d)).toEqual(need.kind === 'ready' ? c : [c]);
        }
        // 輪流挑不同的合法指令推進，讓出牌、技能、傳遞、出局與繼承都有機會出現
        const r = fogport.apply(s, p.seat, cmds[(step * 7) % cmds.length]!);
        if (!r.ok) throw new Error(r.code);
        s = r.state;
      }
    });
  }
});
