import { OMNISCIENT, SPECTATOR, canonical, seatViewer } from '@platform/game-sdk';
import { afterEach, describe, expect, it } from 'vitest';
import { attachAnswer, ask, choiceLegal, choiceTimeout, redactQuestion } from './choice';
import { assertNoLeak, choose, offerAll, start, stepUntil, withSkillImpls } from './fixtures/kit';
import { fogport } from './module';
import { askCardLoop, stepCardLoop } from './prim/multi';
import { SKILL_IMPLS } from './skills/index';
import type { FState, Question } from './types';
import { view } from './view';

// 通用選擇 choose／setup（ENGINE_DESIGN §2.6、§7.3）

const cards = (o: Partial<Extract<Question, { q: 'cards' }>> = {}): Question => ({ q: 'cards', zone: 'hand', owner: 1, options: ['c3', 'c1', 'c2'], pickMin: 1, pickMax: 1, done: false, label: 't', ...o });

describe('choiceLegal／choiceTimeout', () => {
  it('選一張：選項去重並排序；pickMax=2 列舉組合；pickMin=0 加上「不選」', () => {
    expect(choiceLegal(cards({ options: ['c3', 'c1', 'c1'] }))).toEqual([{ t: 'choose', pick: ['c1'] }, { t: 'choose', pick: ['c3'] }]);
    expect(choiceLegal(cards({ pickMin: 2, pickMax: 2 })).map((c) => (c as { pick: unknown }).pick)).toEqual([['c1', 'c2'], ['c1', 'c3'], ['c2', 'c3']]);
    expect(choiceLegal(cards({ pickMin: 0, pickMax: 1 })).map((c) => (c as { pick: unknown }).pick)).toEqual([[], ['c1'], ['c2'], ['c3']]);
    // 選項比下限少：能選幾張算幾張
    expect(choiceLegal(cards({ options: ['c1'], pickMin: 2, pickMax: 2 })).map((c) => (c as { pick: unknown }).pick)).toEqual([['c1']]);
  });

  it('迴圈（done）：達到下限後 [] 才合法', () => {
    expect(choiceLegal(cards({ pickMin: 1, pickMax: 1, done: false }))).not.toContainEqual({ t: 'choose', pick: [] });
    expect(choiceLegal(cards({ pickMin: 0, pickMax: 1, done: true }))).toContainEqual({ t: 'choose', pick: [] });
  });

  it('座位與選項型的問題；逾時預設取第一個（pickMin=0 時選「完成」）', () => {
    expect(choiceLegal({ q: 'seats', options: [3, 1], pickMin: 1, pickMax: 1, label: 's' })).toEqual([{ t: 'choose', pick: [1] }, { t: 'choose', pick: [3] }]);
    expect(choiceLegal({ q: 'color', options: ['amber', 'tide'], label: 'c' })).toEqual([{ t: 'choose', pick: ['amber'] }, { t: 'choose', pick: ['tide'] }]);
    expect(choiceLegal({ q: 'option', options: ['no', 'yes'], label: 'o' })[0]).toEqual({ t: 'choose', pick: ['no'] });
    expect(choiceTimeout(cards())).toEqual({ t: 'choose', pick: ['c1'] });
    expect(choiceTimeout(cards({ pickMin: 0, done: true }))).toEqual({ t: 'choose', pick: [] });
    expect(choiceTimeout({ q: 'seats', options: [2, 0], pickMin: 1, pickMax: 1, label: 's' })).toEqual({ t: 'choose', pick: [0] });
    expect(choiceTimeout({ q: 'faction', options: ['tide', 'amber'], label: 'f' })).toEqual({ t: 'choose', pick: ['tide'] });
    // 逾時預設一定在 legal 裡
    for (const q of [cards(), cards({ pickMin: 0, done: true }), cards({ pickMin: 2, pickMax: 2 })]) expect(choiceLegal(q).map((c) => canonical(c))).toContain(canonical(choiceTimeout(q)));
  });

  it('redactQuestion：只剩種類、label 與張數', () => {
    expect(redactQuestion(cards())).toEqual({ q: 'cards', label: 't', count: 3 });
    expect(redactQuestion({ q: 'seats', options: [1, 2], pickMin: 1, pickMax: 1, label: 's' })).toEqual({ q: 'seats', label: 's', count: 2 });
  });

  it('attachAnswer：回答寫進 fx 的 answer；win-pipe 累加 picks', () => {
    const fx = attachAnswer({ s: 'fx', impl: 'card:void', act: {} as never, phase: 1, data: null, answer: null, itemId: null, trig: null }, ['a']);
    expect(fx).toMatchObject({ answer: ['a'] });
    expect(attachAnswer({ s: 'win-pipe', stage: 4, claims: [], picks: [1] }, [2])).toMatchObject({ picks: [1, 2] });
  });
});

describe('ask：選項中原本不公開的牌，選擇者從此知道', () => {
  it('他人手牌／傳遞中／移出遊戲的牌加入 known；公開區域不動', () => {
    const s = structuredClone(start({ ruleset: 'brisk', n: 4, hands: [[], ['c010', 'c011']] }));
    ask(s, 0, { q: 'cards', zone: 'hand', owner: 1, options: ['c010'], pickMin: 1, pickMax: 1, done: false, label: 'x' }, { s: 'turn-end' });
    expect(s.known['c010']).toEqual([0, 1]);
    expect(s.known['c011']).toEqual([1]);
    expect(s.decision).toMatchObject({ k: 'choose', seat: 0 });
    ask(s, 0, { q: 'cards', zone: 'discard', owner: null, options: ['c020'], pickMin: 1, pickMax: 1, done: false, label: 'x' }, { s: 'turn-end' });
    expect(s.known['c020']).toBeUndefined();
    ask(s, 2, { q: 'seats', options: [0], pickMin: 1, pickMax: 1, label: 'x' }, { s: 'turn-end' }, 'setup');
    expect(s.decision).toMatchObject({ k: 'setup', seat: 2 });
  });

  it('沒有合法答案的題目不開題（回傳 false）：全員出局後「選一位玩家」不再卡死', () => {
    const s = start({ ruleset: 'classic', n: 4 });
    s.decision = null;
    const ok = ask(s, 0, { q: 'seats', options: [], pickMin: 1, pickMax: 1, label: 'none' }, { s: 'turn-end' });
    expect(ok).toBe(false);
    expect(s.decision).toBeNull();
    // 可以「完成」的空牌題仍有合法答案，照常開題
    const ok2 = ask(s, 0, { q: 'cards', zone: 'hand', owner: 0, options: [], pickMin: 0, pickMax: 1, done: true, label: 'loop' }, { s: 'turn-end' });
    expect(ok2).toBe(true);
    expect(s.decision).toMatchObject({ k: 'choose' });
  });
});

let restore: () => void = () => {};
afterEach(() => restore());

/** 在回合開始的 offer 中，c12 選 2–3 張手牌（一次選一張的迴圈），最後把選的牌棄掉 */
function loopSetup(): FState {
  const orig = SKILL_IMPLS.drawOnGain!;
  restore = withSkillImpls({
    drawOnGain: {
      ...orig,
      on: ['turnStart'],
      resolve(ctx) {
        const seat = ctx.act.by;
        const l = { zone: 'hand' as const, owner: seat, options: [...ctx.s.players[seat]!.hand], picked: (ctx.data as string[] | null) ?? [], min: 2, max: 3, label: 'discardLoop' };
        if (ctx.phase > 0) {
          const r = stepCardLoop(l, ctx.answer!);
          if (r.finished) {
            for (const c of r.picked) {
              ctx.s.players[seat]!.hand.splice(ctx.s.players[seat]!.hand.indexOf(c), 1);
              ctx.s.discard.push(c);
            }
            return;
          }
          l.picked = r.picked;
        }
        askCardLoop(ctx, seat, l, ctx.phase + 1);
      },
    },
  });
  return start({ ruleset: 'classic', n: 4, chars: [null, 'c12', null, null], hands: [['c100'], ['c101', 'c102', 'c103', 'c104'], ['c105'], ['c106']] });
}

describe('choose 的完整流程', () => {
  it('一次選一張的迴圈：下限 2、上限 3，達到下限後可以用 [] 完成', () => {
    let s = loopSetup();
    s = offerAll(s, [[1, { t: 'skill', skill: 'c12.k2' }]]);
    expect(s.decision).toMatchObject({ k: 'choose', seat: 1, q: { q: 'cards', pickMin: 1, done: false } });
    expect(fogport.legal(view(s, seatViewer(1)), 1)).not.toContainEqual({ t: 'choose', pick: [] });
    s = choose(s, 1, ['c101']);
    expect(s.decision).toMatchObject({ q: { options: ['c102', 'c103', 'c104'], pickMin: 1, done: false } });
    s = choose(s, 1, ['c103']);
    // 已達下限：可以完成，也可以再選一張
    expect(s.decision).toMatchObject({ q: { pickMin: 0, done: true } });
    expect(fogport.legal(view(s, seatViewer(1)), 1)).toContainEqual({ t: 'choose', pick: [] });
    s = choose(s, 1, []);
    expect(s.players[1]!.hand).toEqual(expect.arrayContaining(['c102', 'c104']));
    expect(s.players[1]!.hand).not.toContain('c101');
    expect(s.players[1]!.hand).not.toContain('c103');
    expect(s.discard).toEqual(expect.arrayContaining(['c101', 'c103']));
    expect(s.decision?.k).toBe('main');
  });

  it('達到上限自動完成；逾時預設一路走到底不會卡住', () => {
    let s = loopSetup();
    s = offerAll(s, [[1, { t: 'skill', skill: 'c12.k2' }]]);
    s = choose(choose(choose(s, 1, ['c101']), 1, ['c102']), 1, ['c103']);
    expect(s.discard).toEqual(expect.arrayContaining(['c101', 'c102', 'c103']));
    let t = loopSetup();
    t = offerAll(t, [[1, { t: 'skill', skill: 'c12.k2' }]]);
    t = stepUntil(t, (x) => x.decision?.k === 'main');
    expect(t.decision?.k).toBe('main');
  });

  it('可見性：非選擇者只看到種類與張數；錯誤的回答被拒絕；pending 是 choose', () => {
    let s = loopSetup();
    s = offerAll(s, [[1, { t: 'skill', skill: 'c12.k2' }]]);
    const mine = view(s, seatViewer(1)).decision as { q: { options: string[] } };
    expect(mine.q.options).toHaveLength(s.players[1]!.hand.length);
    for (const v of [seatViewer(0), seatViewer(2), SPECTATOR]) {
      expect(view(s, v).decision).toMatchObject({ k: 'choose', seat: 1, q: { q: 'cards', label: 'discardLoop', count: mine.q.options.length } });
      expect(JSON.stringify(view(s, v).decision)).not.toContain('c101');
    }
    expect(view(s, OMNISCIENT).decision).toMatchObject({ q: { options: mine.q.options } });
    expect(fogport.pending(s)).toEqual([{ seat: 1, kind: 'choose', timeoutClass: 'decision' }]);
    expect(fogport.apply(s, 1, { t: 'choose', pick: ['c999'] })).toMatchObject({ ok: false, code: 'illegal' });
    expect(fogport.apply(s, 1, { t: 'choose', pick: [] })).toMatchObject({ ok: false, code: 'illegal' });
    expect(fogport.apply(s, 0, { t: 'choose', pick: ['c101'] })).toMatchObject({ ok: false, code: 'not-pending' });
    expect(fogport.apply(s, 1, { t: 'choose', pick: Array(7).fill('c101') } as never)).toMatchObject({ ok: false, code: 'bad-command' });
    assertNoLeak(s);
  });

  it('開局階段（回合 0）的選擇對外是 setup', () => {
    const orig = SKILL_IMPLS.secretMission!;
    restore = withSkillImpls({
      secretMission: {
        effect: 'secretMission',
        todo: false,
        args: orig.args,
        resolve(ctx) {
          if (ctx.phase === 0) return ctx.ask(ctx.act.by, { q: 'seats', options: [0, 1, 3], pickMin: 1, pickMax: 1, label: 'bond' }, 1);
          ctx.s.players[ctx.act.by]!.bond = { kind: 'nemesis', seat: Number(ctx.answer![0]) };
        },
      },
    });
    let s = start({ ruleset: 'brisk', n: 4, chars: [null, null, 'c21', null], faceUp: [false, false, true, false] });
    expect(s.decision).toMatchObject({ k: 'setup', seat: 2 });
    expect(fogport.pending(s)).toEqual([{ seat: 2, kind: 'setup', timeoutClass: 'decision' }]);
    expect(view(s, seatViewer(0)).decision).toMatchObject({ k: 'setup', q: { q: 'seats', label: 'bond', count: 3 } });
    s = choose(s, 2, [3]);
    expect(s.players[2]!.bond).toEqual({ kind: 'nemesis', seat: 3 });
    expect(s.decision?.k).toBe('main');
  });
});
