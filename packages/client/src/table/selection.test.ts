import { fogport, legal, type FCmd, type FState } from '@fogport/rules';
import { seatViewer } from '@platform/game-sdk';
import { describe, expect, it } from 'vitest';
import { candidates, clickCard, clickSeat, looseCommands, refine, simpleCommands, type Draft } from './selection';

const L = (cmds: FCmd[]) => cmds;

describe('legal 驅動的操作流程', () => {
  it('只有一個候選時可以直接送出', () => {
    const cmds = L([{ t: 'end' }, { t: 'play', card: 'c001' }]);
    expect(refine(cmds, { card: 'c001' })).toEqual({ kind: 'ready', cmd: { t: 'play', card: 'c001' } });
    expect(simpleCommands(cmds)).toEqual([{ t: 'end' }]);
  });

  it('目標不同時先選目標座位', () => {
    const cmds = L([
      { t: 'play', card: 'c002', targets: [1] },
      { t: 'play', card: 'c002', targets: [3] },
    ]);
    expect(refine(cmds, { card: 'c002' })).toEqual({ kind: 'target', seats: [1, 3] });
    expect(refine(cmds, { card: 'c002', targets: [3] })).toMatchObject({ kind: 'ready' });
    expect(clickSeat(cmds, { card: 'c002' }, 1)).toEqual({ card: 'c002', targets: [1] });
  });

  it('多目標技能：opt 選定後只剩一個組合就直接 ready；多個組合時逐個點座位', () => {
    const cmds = L([
      { t: 'skill', skill: 'c02.b1', opt: 'one', targets: [1] },
      { t: 'skill', skill: 'c02.b1', opt: 'one', targets: [2] },
      { t: 'skill', skill: 'c02.b1', opt: 'two', targets: [1, 2] },
    ]);
    let d: Draft = { skill: 'c02.b1' };
    expect(refine(cmds, d)).toEqual({ kind: 'opt', options: ['one', 'two'] });
    d = { ...d, opt: 'two' };
    expect(refine(cmds, d)).toEqual({ kind: 'ready', cmd: { t: 'skill', skill: 'c02.b1', opt: 'two', targets: [1, 2] } });

    const pairs = L([
      { t: 'skill', skill: 'c02.b1', opt: 'two', targets: [1, 2] },
      { t: 'skill', skill: 'c02.b1', opt: 'two', targets: [1, 3] },
    ]);
    let p: Draft = { skill: 'c02.b1', opt: 'two' };
    expect(refine(pairs, p)).toEqual({ kind: 'target', seats: [1, 2, 3] });
    p = clickSeat(pairs, p, 1)!;
    expect(refine(pairs, p)).toEqual({ kind: 'target', seats: [2, 3] });
    p = clickSeat(pairs, p, 3)!;
    expect(refine(pairs, p)).toEqual({ kind: 'ready', cmd: { t: 'skill', skill: 'c02.b1', opt: 'two', targets: [1, 3] } });
  });

  it('焚毀：先選情報（決定了目標）', () => {
    const cmds = L([
      { t: 'play', card: 'c003', targets: [1], ref: 'c010' },
      { t: 'play', card: 'c003', targets: [2], ref: 'c011' },
    ]);
    expect(refine(cmds, { card: 'c003' })).toMatchObject({ kind: 'ref', options: [{ target: 1, ref: 'c010' }, { target: 2, ref: 'c011' }] });
    expect(refine(cmds, { card: 'c003', targets: [1], ref: 'c010' })).toMatchObject({ kind: 'ready' });
  });

  it('傳出可以選方向或傳遞方式', () => {
    const dirs = L([
      { t: 'transmit', card: 'c004', dir: 'cw' },
      { t: 'transmit', card: 'c004', dir: 'ccw' },
    ]);
    expect(refine(dirs, { card: 'c004' })).toEqual({ kind: 'dir', dirs: ['cw', 'ccw'] });

    const modes = L([
      { t: 'transmit', card: 'c005', mode: 'sealed', dir: 'cw' },
      { t: 'transmit', card: 'c005', mode: 'open', dir: 'cw' },
    ]);
    expect(refine(modes, { card: 'c005' })).toEqual({ kind: 'mode', modes: ['sealed', 'open'] });
    expect(refine(modes, { card: 'c005', mode: 'open' })).toMatchObject({ kind: 'ready' });
  });

  it('技能支付兩張手牌：逐張選，選滿才 ready', () => {
    const cmds = L([
      { t: 'skill', skill: 'c09.k1', cards: ['a', 'b'] },
      { t: 'skill', skill: 'c09.k1', cards: ['a', 'c'] },
      { t: 'skill', skill: 'c09.k1', cards: ['b', 'c'] },
    ]);
    let d: Draft = { skill: 'c09.k1' };
    expect(refine(cmds, d)).toMatchObject({ kind: 'cards', count: 2 });
    d = clickCard(cmds, d, 'a');
    expect(refine(cmds, d)).toMatchObject({ kind: 'cards', count: 1, options: ['b', 'c'] });
    d = clickCard(cmds, d, 'c');
    expect(refine(cmds, d)).toEqual({ kind: 'ready', cmd: { t: 'skill', skill: 'c09.k1', cards: ['a', 'c'] } });
  });

  it('草稿為空時只列沒有其他入口的指令，不重複', () => {
    const cmds = L([
      { t: 'pass' },
      { t: 'play', card: 'c001' },
      { t: 'discard', card: 'c002' },
      { t: 'choose', pick: ['c003'] },
    ]);
    // choose／discard 有自己的面板，pass 是簡單指令，出牌由手牌進入
    expect(looseCommands(cmds)).toEqual([]);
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
        // 選人物、choose／setup 有專用面板，不走草稿流程
        for (const c of cmds.filter((x) => x.t !== 'pick' && x.t !== 'choose')) {
          const entries = [simple.includes(c), looseCmds.includes(c), 'card' in c && !!c.card, 'skill' in c && !!c.skill].filter(Boolean).length;
          expect(entries, JSON.stringify(c)).toBe(1);
          if (simple.includes(c) || looseCmds.includes(c)) continue;
          // 牌或技能：依照 UI 的方式一步步填入草稿，最後一定要收斂到這個指令
          let d: Draft = 'card' in c && c.card ? { card: c.card } : { skill: (c as { skill: string }).skill };
          for (let i = 0; i < 8; i++) {
            const need = refine(cmds, d);
            if (need.kind === 'ready' || need.kind === 'none' || need.kind === 'choose') break;
            const cc = c as Record<string, unknown>;
            if (need.kind === 'ref') d = { ...d, ref: cc.ref as string, targets: cc.targets as number[] };
            else if (need.kind === 'target') d = { ...d, targets: [...(d.targets ?? []), ...(cc.targets as number[]).filter((x) => !d.targets?.includes(x))] };
            else if (need.kind === 'dir') d = { ...d, dir: cc.dir as 'cw' };
            else if (need.kind === 'mode') d = { ...d, mode: cc.mode as Draft['mode'] };
            else if (need.kind === 'opt') d = { ...d, opt: cc.opt as string };
            else if (need.kind === 'cards') d = { ...d, cards: [...(d.cards ?? []), (cc.cards as string[]).find((x) => !d.cards?.includes(x))!] };
          }
          const need = refine(cmds, d);
          // choose（草稿非空時會列成按鈕）裡也必須包含它
          if (need.kind === 'choose') expect(need.cmds).toContainEqual(c);
          else expect(need.kind === 'ready' ? need.cmd : candidates(cmds, d)).toEqual(need.kind === 'ready' ? c : [c]);
        }
        // 輪流挑不同的合法指令推進，讓出牌、技能、傳遞、不會回應的窗口與出局都有機會出現
        const r = fogport.apply(s, p.seat, cmds[(step * 7) % cmds.length]!);
        if (!r.ok) throw new Error(r.code);
        s = r.state;
      }
    });
  }
});
