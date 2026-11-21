import { SPECTATOR, seatViewer } from '@platform/game-sdk';
import { afterEach, describe, expect, it } from 'vitest';
import { act, and, assertNoLeak, choose, exec, eventsOf, offerAll, passAll, picker, sealedCw, single, start, withSkillImpls } from './fixtures/kit';
import { fogport } from './module';
import { burnFromArea } from './prim/burn';
import { swapIdentityOnElim } from './prim/identity';
import { isForgeryCard, placeIntel } from './prim/place';
import type { SkillImpl } from './registry';
import { push } from './util';
import { view } from './view';

// 出局管線（§2.8）與輸贏管線（§6.4）。技能實作用 withSkillImpls 暫時替換，驗證核心的階段與掛鉤。

let restore: () => void = () => {};
afterEach(() => restore());

const impl = (effect: SkillImpl['effect'], p: Partial<SkillImpl>): SkillImpl => ({ effect, todo: false, args: () => [{}], ...p });

/** 經典：座位 0 傳出偽報，座位 1 拒收，座位 2（已有 2 張偽報）收下 */
function elimSetup(chars: Array<string | null>) {
  const pick = picker('classic');
  const f = pick(and(sealedCw, single('forgery')));
  let s = start({
    ruleset: 'classic',
    n: 4,
    chars,
    hands: [[f], ['c100'], ['c101'], ['c102']],
    areas: [[], [], [{ card: pick(single('forgery')) }, { card: pick(single('forgery')) }]],
  });
  s = passAll(act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: f, dir: 'cw' }));
  s = passAll(act(s, 1, { t: 'reject' }));
  s = passAll(act(s, 2, { t: 'accept' }));
  return s;
}

describe('出局管線', () => {
  it('beforeElim：救援焚毀偽報後不再出局；不救援就出局', () => {
    restore = withSkillImpls({
      rescueFemale: impl('rescueFemale', {
        resolve(ctx) {
          const dead = ctx.trig!.seat!;
          const f = ctx.s.players[dead]!.area.find((e) => isForgeryCard(e.card))!;
          burnFromArea(ctx.s, dead, f.card, ctx.act.by, ctx.ev, true);
        },
      }),
    });
    const s0 = elimSetup([null, 'c14', null, null]);
    // 這一步不開一般回應窗口，只問救援者
    expect(s0.decision).toMatchObject({ k: 'offer', seats: [1], trig: { id: 'beforeElim', seat: 2 } });
    expect(s0.players[2]!.alive).toBe(true);
    const saved = offerAll(s0, [[1, { t: 'skill', skill: 'c14.k2' }]]);
    expect(saved.players[2]!.alive).toBe(true);
    expect(saved.players[2]!.area).toHaveLength(2);
    expect(saved.elims).toEqual([]);
    const lost = offerAll(s0, []);
    expect(lost.players[2]!.alive).toBe(false);
    expect(lost.elims).toMatchObject([{ seat: 2, order: 1, by: 0 }]);
  });

  it('elimPreReveal：換身分——出局者的身分不公開，取得者拿到他的身分牌', () => {
    restore = withSkillImpls({
      succeedIdentity: impl('succeedIdentity', {
        on: ['elimPreReveal'],
        resolve: (ctx) => swapIdentityOnElim(ctx.s, ctx.act.by, ctx.trig!.seat!, ctx.ev),
      }),
    });
    const s0 = elimSetup([null, 'c21', null, null]);
    expect(s0.decision).toMatchObject({ k: 'offer', trig: { id: 'elimPreReveal', seat: 2 } });
    const dead = s0.players[2]!.identity;
    const evs: ReturnType<typeof eventsOf> = [];
    const s = offerAll(s0, [[1, { t: 'skill', skill: 'c21.k2' }]], evs);
    expect(s.players[2]!.alive).toBe(false);
    expect(s.players[1]!.identity).toEqual(dead);
    expect(s.players[2]!.idRevealed).toBe(false);
    expect(evs.find((e) => e.t === 'eliminated')).toMatchObject({ seat: 2, identity: null });
    expect(view(s, SPECTATOR).players[2]!.identity).toBeNull();
    assertNoLeak(s, evs);
  });

  it('eliminated：出局者自己的出局技能也會觸發（本人已死、人物已翻開）', () => {
    const log: string[] = [];
    restore = withSkillImpls({ legacyIntel: impl('legacyIntel', { resolve: (ctx) => void log.push(`${ctx.act.skill}@${ctx.act.by}`) }) });
    const s0 = elimSetup([null, null, 'c01', null]);
    expect(s0.players[2]).toMatchObject({ alive: false, faceUp: true });
    expect(s0.decision).toMatchObject({ k: 'offer', seats: [2], trig: { id: 'eliminated', seat: 2 } });
    expect(fogport.pending(s0)).toMatchObject([{ seat: 2, kind: 'respond' }]);
    expect(fogport.legal(view(s0, seatViewer(2)), 2)).toContainEqual({ t: 'skill', skill: 'c01.k3' });
    // 出局時手牌還在，清理在觸發之後（c17.k2、c14.k3 要能拿牌）
    expect(s0.players[2]!.hand).toEqual(['c101']);
    const s = offerAll(s0, [[2, { t: 'skill', skill: 'c01.k3' }]]);
    expect(log).toEqual(['c01.k3@2']);
    expect(s.players[2]!.hand).toEqual([]);
  });

  it('同一次判定同時出局的人共用同一個 order；之後的出局 order 遞增', () => {
    const pick = picker('classic');
    const fs = [pick(single('forgery')), pick(single('forgery')), pick(single('forgery'))];
    const mk = () => ({ card: pick(single('forgery')) });
    const s = start({ ruleset: 'classic', n: 4, hands: [fs], areas: [[], [mk(), mk()], [mk(), mk()], [mk(), mk()]] });
    const { state } = exec(s, (t, ev) => {
      const o = { by: 0, via: 'place' as const, cause: null, deferCheck: true };
      placeIntel(t, 1, [{ card: fs[0]!, from: 'hand', owner: 0 }], o, ev);
      placeIntel(t, 2, [{ card: fs[1]!, from: 'hand', owner: 0 }], o, ev);
      push(t, { s: 'check', by: 0, cause: { kind: 'rule', seat: 0, id: null } });
    });
    expect(state.elims.map((e) => [e.seat, e.order])).toEqual([[1, 1], [2, 1]]);
    const next = exec(state, (t, ev) => void placeIntel(t, 3, [{ card: fs[2]!, from: 'hand', owner: 0 }], { by: 0, via: 'place', cause: null }, ev));
    expect(next.state.elims.map((e) => [e.seat, e.order])).toEqual([[1, 1], [2, 1], [3, 2]]);
  });

  it('行動者在自己回合出局：本回合立刻中止，換下一位（D-RULE-14）；自己害死自己沒有親手', () => {
    const pick = picker('classic');
    const f = pick((c) => c.intel.classes.length === 1 && c.intel.classes[0] === 'forgery' && c.intel.mode === 'courier');
    let s = start({
      ruleset: 'classic',
      n: 4,
      hands: [[f]],
      areas: [[{ card: pick(single('forgery')) }, { card: pick(single('forgery')) }]],
    });
    s = passAll(act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: f, target: 1 }));
    s = passAll(act(s, 1, { t: 'reject' }));
    expect(s.players[0]).toMatchObject({ alive: false, out: 'eliminated' });
    expect(s.elims).toMatchObject([{ seat: 0, by: null }]);
    expect(s.decision).toEqual({ k: 'main', seat: 1, after: false });
  });
});

describe('輸贏管線', () => {
  it('游離者的宣告優先：同時成立的組織宣告失效，並記錄是誰使它失效（D-RULE-16）', () => {
    const pick = picker('brisk');
    const tide3 = [single('tide'), single('tide'), single('tide')].map((p) => ({ card: pick(p) }));
    const true6 = [single('tide'), single('tide'), single('amber'), single('amber'), single('tide'), single('amber')].map((p) => ({ card: pick(p) }));
    const s = start({ ruleset: 'brisk', n: 4, factions: ['tide', 'drifter', 'amber', 'amber'], areas: [tide3, true6] });
    const { state, events } = exec(s, (t) => void push(t, { s: 'check', by: null, cause: null }));
    expect(state.end).toMatchObject({ reason: 'drifter', winners: [1] });
    expect(state.claims).toEqual([{ seat: 0, reason: 'faction', voidedBy: 1 }]);
    expect(events.filter((e) => e.t === 'win-claim')).toMatchObject([
      { seat: 0, reason: 'faction', voidedBy: 1 },
      { seat: 1, reason: 'intel6', voidedBy: null },
    ]);
  });

  it('額外任務（c21.b2）不分身分：達成時宣告勝利，只有本人獲勝', () => {
    const pick = picker('brisk');
    const area = [single('tide'), single('tide'), single('tide')].map((p) => ({ card: pick(p) }));
    const s = start({ ruleset: 'brisk', n: 4, factions: ['tide', 'amber', 'tide', 'amber'], areas: [[], area], extraMission: [null, 'c04', null, null] });
    const { state } = exec(s, (t) => void push(t, { s: 'check', by: null, cause: null }));
    expect(state.end).toMatchObject({ winners: [1] });
  });

  it('共同獲勝（掛鉤 coWinCandidates）：勝利者從候選者中選一位，選項只有選擇者看得到', () => {
    restore = withSkillImpls({
      winWithFemale: impl('winWithFemale', {
        mods: { coWinCandidates: (m, seat, winners) => m.s.players.filter((p) => p.alive && p.seat !== seat && !winners.includes(p.seat)).map((p) => p.seat) },
      }),
    });
    const pick = picker('classic');
    const area = [single('amber'), single('amber'), single('amber')].map((p) => ({ card: pick(p) }));
    const s = start({ ruleset: 'classic', n: 4, chars: [null, 'c16', null, null], areas: [[], area] });
    const { state } = exec(s, (t) => void push(t, { s: 'check', by: null, cause: null }));
    expect(state.end).toBeNull();
    expect(state.decision).toMatchObject({ k: 'choose', seat: 1, q: { q: 'seats', options: [0, 2], label: 'coWinner' } });
    expect(view(state, seatViewer(0)).decision).toMatchObject({ q: { q: 'seats', label: 'coWinner', count: 2 } });
    const done = choose(state, 1, [2]);
    expect(done.end).toMatchObject({ reason: 'faction', winners: [1, 2, 3] });
  });
});
