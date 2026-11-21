import { describe, expect, it } from 'vitest';
import {
  CHARACTERS,
  CHARACTER_IDS,
  MISSIONS,
  SKILLS,
  characterDef,
  listProvisional,
  missionDef,
  missionOf,
  skillDef,
  skillsOf,
  type MissionSpec,
  type RulesetKey,
} from './index';

const RULESETS: RulesetKey[] = ['brisk', 'classic'];

/** 經典每人技能數（ORIGINAL_MAP.md §5.2）：c01、c16 為 4，c03、c09、c15 為 2，其餘 3 */
const CLASSIC_SKILL_COUNT: Record<string, number> = { c01: 4, c16: 4, c03: 2, c09: 2, c15: 2 };

describe('人物', () => {
  it('25 位人物，id 為 c01–c25，依序排列', () => {
    expect(CHARACTERS).toHaveLength(25);
    expect(CHARACTERS.map((c) => c.id)).toEqual([...CHARACTER_IDS]);
    expect(CHARACTER_IDS[0]).toBe('c01');
    expect(CHARACTER_IDS[24]).toBe('c25');
    for (const c of CHARACTERS) expect(characterDef(c.id)).toBe(c);
    expect(() => characterDef('c99')).toThrow();
  });
  it('經典：c01–c10 開局蓋著，其餘翻開；性別依對照表（c19 男且女）', () => {
    for (const c of CHARACTERS) expect(c.classicHidden, c.id).toBe(Number(c.id.slice(1)) <= 10);
    expect(characterDef('c19').gender).toBe('both');
    expect(CHARACTERS.filter((c) => c.gender === 'male')).toHaveLength(15);
    expect(CHARACTERS.filter((c) => c.gender === 'female')).toHaveLength(9);
    expect(CHARACTERS.filter((c) => c.gender === 'both')).toHaveLength(1);
  });
  it('輕快：10 位狀態人物，其餘固定；c09 的形式待核對', () => {
    const state = CHARACTERS.filter((c) => c.briskForm === 'state').map((c) => c.id);
    expect(state).toEqual(['c03', 'c04', 'c05', 'c06', 'c08', 'c09', 'c11', 'c12', 'c13', 'c24']);
    expect(CHARACTERS.filter((c) => c.briskFormProvisional).map((c) => c.id)).toEqual(['c09']);
  });
  it('只有 c19 有「情報區達 6 張輸掉」的固定規則，不佔技能格', () => {
    expect(CHARACTERS.filter((c) => c.loseAtIntel !== undefined).map((c) => [c.id, c.loseAtIntel])).toEqual([['c19', 6]]);
    expect(characterDef('c19').skills.classic).toHaveLength(3);
  });
});

describe('技能', () => {
  it('輕快每人 2 個技能（共 50）；經典每人技能數符合對照表（共 74）', () => {
    for (const c of CHARACTERS) {
      expect(c.skills.brisk, c.id).toHaveLength(2);
      expect(c.skills.classic, c.id).toHaveLength(CLASSIC_SKILL_COUNT[c.id] ?? 3);
    }
    expect(SKILLS.filter((s) => s.ruleset === 'brisk')).toHaveLength(50);
    expect(SKILLS.filter((s) => s.ruleset === 'classic')).toHaveLength(74);
  });
  it('技能 id 唯一，輕快為 cNN.b1／b2，經典為 cNN.k1–k4，且 skillDef 查得到', () => {
    expect(new Set(SKILLS.map((s) => s.id)).size).toBe(SKILLS.length);
    for (const c of CHARACTERS) {
      expect(c.skills.brisk.map((s) => s.id)).toEqual([`${c.id}.b1`, `${c.id}.b2`]);
      expect(c.skills.classic.map((s) => s.id)).toEqual(c.skills.classic.map((_, i) => `${c.id}.k${i + 1}`));
      for (const s of skillsOf(c, 'brisk')) expect(s.character).toBe(c.id);
    }
    for (const s of SKILLS) expect(skillDef(s.id)).toBe(s);
    expect(() => skillDef('c01.zz')).toThrow();
  });
  it('每個技能的資料完整：kind 對應 timing／triggers，主動技能有時機，觸發技有事件', () => {
    for (const s of SKILLS) {
      if (s.kind === 'active') {
        expect(s.timing.length, s.id).toBeGreaterThan(0);
        expect(s.triggers, s.id).toEqual([]);
      }
      if (s.kind === 'trigger') {
        expect(s.triggers.length, s.id).toBeGreaterThan(0);
        expect(s.timing, s.id).toEqual([]);
      }
      if (s.kind === 'modifier') expect(s.timing, s.id).toEqual([]);
      expect(s.effect, s.id).toBeTruthy();
    }
  });
  it('相同行為的技能共用同一個 effect；不同行為不共用', () => {
    const byEffect = new Map<string, string[]>();
    for (const s of SKILLS) byEffect.set(s.effect, [...(byEffect.get(s.effect) ?? []), s.id]);
    expect(byEffect.get('flipDrawWhenTargeted')).toEqual(['c01.k1', 'c02.k1']);
    expect(byEffect.get('refillWhenEmpty')).toEqual(['c24.b1', 'c24.k2']);
    expect(byEffect.get('drawTwoReturnOne')).toEqual(['c21.k1', 'c22.k1']);
    const shared = [...byEffect.values()].filter((ids) => ids.length > 1).map((ids) => ids.join('+'));
    expect(shared.sort()).toEqual(['c01.k1+c02.k1', 'c21.k1+c22.k1', 'c24.b1+c24.k2']);
  });
  it('輕快：狀態人物的第一個技能是隱、第二個是顯（c09 例外）；固定人物的技能都是 fixed；狀態與可用姿態對應', () => {
    for (const c of CHARACTERS) {
      const [a, b] = c.skills.brisk as [(typeof c.skills.brisk)[0], (typeof c.skills.brisk)[1]];
      if (c.briskForm === 'fixed') {
        expect([a.state, b.state], c.id).toEqual(['fixed', 'fixed']);
      } else if (c.id === 'c09') {
        expect([a.state, b.state]).toEqual(['overt', 'fixed']);
      } else {
        expect([a.state, b.state], c.id).toEqual(['covert', 'overt']);
      }
      for (const s of c.skills.brisk) {
        expect(s.requires, s.id).toBe(s.state === 'overt' ? 'covered' : 'open');
        // K11：輕快的技能都不能被回應（主動技能也直接結算）
        expect(s.respondable, s.id).toBe(false);
      }
    }
  });
  it('經典：● 蓋著時可用且可被回應；○◎ 翻開時才可用、不能被回應；◎ 為限定，c11 以後沒有 ●', () => {
    for (const s of SKILLS) {
      if (s.ruleset !== 'classic') continue;
      expect(s.respondable, s.id).toBe(s.requires === 'covered');
      if (s.limited) expect(s.requires, s.id).toBe('open');
      if (Number(s.character.slice(1)) > 10) expect(s.requires, s.id).toBe('open');
    }
    // 每位人物的經典技能：c01–c10 恰有一個 ●、其餘沒有；每人恰有一個 ◎
    for (const c of CHARACTERS) {
      expect(c.skills.classic.filter((s) => s.requires === 'covered').length, c.id).toBe(c.classicHidden ? 1 : 0);
      expect(c.skills.classic.filter((s) => s.limited).length, c.id).toBe(1);
    }
    expect(SKILLS.filter((s) => s.ruleset === 'classic' && s.limited)).toHaveLength(25);
  });
  it('使用次數（uses）：只有 c19.k2（一回合可多次）與 c20.b2（一回合可多次但同一時間點不可重複）', () => {
    const withUses = SKILLS.filter((s) => s.uses).map((s) => [s.id, s.uses]);
    expect(withUses).toEqual([
      ['c19.k2', { perTurn: null }],
      ['c20.b2', { perTurn: null, perPoint: true }],
    ]);
    for (const s of SKILLS) if (s.uses) expect(s.kind, s.id).toBe('active');
  });

  it('技能引用的牌種與事件有定義（cards 欄位只含存在的牌）', () => {
    const known = new Set(['void', 'peek', 'intercept', 'consign', 'cancelRecv', 'lock', 'swap', 'burn', 'divert', 'resupply', 'dossier', 'rummage', 'probe', 'commission', 'notice', 'skip', 'wager', 'rebalance', 'fog']);
    for (const s of SKILLS) for (const a of s.cards ?? []) expect(known.has(a), `${s.id}:${a}`).toBe(true);
  });
});

/** 展開任務規格樹，供檢查 */
const walk = (m: MissionSpec): MissionSpec[] => (m.type === 'all' || m.type === 'any' ? [m, ...m.of.flatMap(walk)] : [m]);

describe('暗線使命', () => {
  it('輕快 25 個、經典 24 個（c21 沒有），id 為 cNN.brisk／cNN.classic', () => {
    expect(MISSIONS).toHaveLength(49);
    for (const c of CHARACTERS) {
      expect(c.missions.brisk.id).toBe(`${c.id}.brisk`);
      if (c.id === 'c21') expect(c.missions.classic).toBeNull();
      else expect(c.missions.classic!.id).toBe(`${c.id}.classic`);
      for (const k of RULESETS) expect(missionOf(c, k)).toBe(c.missions[k]);
    }
    expect(MISSIONS.map((m) => m.id)).toHaveLength(new Set(MISSIONS.map((m) => m.id)).size);
    expect(missionDef('c01.brisk')).toBe(characterDef('c01').missions.brisk);
    expect(() => missionDef('c21.classic')).toThrow();
  });
  it('輕快 c21 的使命引用其他人物的使命（排除三位），並與開局技能對應', () => {
    expect(characterDef('c21').missions.brisk.spec).toEqual({ type: 'borrowed', excludes: ['c20', 'c14', 'c06'] });
    expect(characterDef('c21').skills.brisk.map((s) => s.effect)).toContain('secretMission');
  });
  it('「沒有該性別則自己獨活」的變體：c14（女）、c25（男）兩個規則組都有', () => {
    for (const k of RULESETS) {
      expect(characterDef('c14').missions[k]!.spec).toEqual({ type: 'genderWins', gender: 'female', fallback: 'soleSurvivor' });
      expect(characterDef('c25').missions[k]!.spec).toMatchObject({ type: 'genderWins', gender: 'male', maxForgery: 1, fallback: 'soleSurvivor' });
    }
  });
  it('任務規格依對照表：計數、集牌、出局類', () => {
    const spec = (id: string) => missionDef(id).spec;
    expect(spec('c02.brisk')).toEqual({ type: 'intelCount', filter: 'amber', min: 3 });
    expect(spec('c16.classic')).toEqual({ type: 'intelCount', filter: 'real', min: 5 });
    expect(spec('c17.classic')).toEqual({ type: 'intelCount', filter: 'any', min: 6 });
    expect(spec('c07.classic')).toEqual({ type: 'handCount', filter: { action: 'void' }, min: 4 });
    expect(spec('c18.brisk')).toEqual({ type: 'handCount', filter: 'any', min: 10 });
    expect(spec('c05.classic')).toEqual({ type: 'handSet', tide: 3, amber: 3 });
    expect(spec('c01.brisk')).toEqual({ type: 'handCountOnOut', filter: 'any', min: 5 });
    expect(spec('c01.classic')).toEqual({ type: 'handCountOnOut', filter: 'amber', min: 3 });
    expect(spec('c06.classic')).toEqual({ type: 'campsEliminated', factions: ['amber', 'tide'] });
    expect(spec('c10.classic')).toEqual({ type: 'selfOutOrder', rank: 'secondOrLater' });
    expect(spec('c24.classic')).toEqual({ type: 'winDenied' });
    expect(spec('c20.classic')).toMatchObject({ type: 'eliminations', byYou: true, rank: 'secondOrLater' });
    expect(spec('c09.classic')).toMatchObject({ type: 'eliminations', victim: 'withRealIntel3', byYou: true });
    expect(spec('c09.brisk')).toMatchObject({ type: 'eliminations', victim: 'withRealIntel', min: 2, byYou: false });
    const types = new Set(MISSIONS.flatMap((m) => walk(m.spec).map((x) => x.type)));
    for (const t of ['intelCount', 'handCount', 'handSet', 'handCountOnOut', 'campsEliminated', 'campWiped', 'eliminations', 'selfOutOrder', 'genderWins', 'winDenied', 'noEliminations', 'borrowed', 'all', 'any'])
      expect(types.has(t as MissionSpec['type']), t).toBe(true);
  });
  it('c07 輕快＝3 張真情報且無人出局；c19 兩個規則組的變體', () => {
    expect(walk(missionDef('c07.brisk').spec).map((x) => x.type)).toEqual(['all', 'intelCount', 'noEliminations']);
    expect(missionDef('c19.brisk').spec).toEqual({ type: 'all', of: [{ type: 'selfOutOrder', rank: 'first' }, { type: 'intelCount', filter: 'any', min: 0, max: 1 }] });
    expect(missionDef('c19.classic').rescueInvalidates).toBe(true);
    expect(walk(missionDef('c19.classic').spec).map((x) => x.type)).toEqual(['any', 'selfOutOrder', 'campWiped']);
  });
  it('c06 輕快任務限定由該人物的技能造成，引用的技能存在', () => {
    const spec = missionDef('c06.brisk').spec as Extract<MissionSpec, { type: 'eliminations' }>;
    expect(spec.viaSkill).toBe('c06.b2');
    expect(() => skillDef(spec.viaSkill!)).not.toThrow();
  });
});

describe('待核對項目（provisional）', () => {
  const items = listProvisional();
  it('每個暫代項目都可列舉，有 id 與說明，且不含重複', () => {
    expect(items.length).toBeGreaterThan(0);
    for (const it of items) {
      expect(it.id).toBeTruthy();
      expect(it.note.length).toBeGreaterThan(0);
    }
    expect(new Set(items.map((i) => `${i.area}/${i.ruleset}/${i.id}`)).size).toBe(items.length);
  });
  it('資料上的 provisional 旗標與清單一致', () => {
    const missions = items.filter((i) => i.area === 'mission').map((i) => i.id);
    expect(missions.sort()).toEqual(MISSIONS.filter((m) => m.provisional).map((m) => m.id).sort());
    expect(items.filter((i) => i.area === 'character').map((i) => i.id)).toEqual(['c09']);
    // 輕快只有抄檢張數已核對；經典 13 種牌張數全部暫代
    expect(items.filter((i) => i.area === 'actionCount' && i.ruleset === 'brisk')).toHaveLength(14);
    expect(items.filter((i) => i.area === 'actionCount' && i.ruleset === 'classic')).toHaveLength(13);
    expect(items.filter((i) => i.area === 'actionTiming').map((i) => i.id).sort()).toEqual(['peek', 'swap']);
    expect(items.some((i) => i.area === 'marker' && i.id === 'redirect')).toBe(true);
    expect(items.filter((i) => i.area === 'identityTable').length).toBe(3);
    expect(items.filter((i) => i.area === 'deck')).toHaveLength(2);
  });
  it('已核對的任務不在清單內（c01、c07、c09、c12、c21 輕快）', () => {
    const ids = new Set(items.map((i) => i.id));
    for (const id of ['c01.brisk', 'c07.brisk', 'c09.brisk', 'c12.brisk', 'c21.brisk']) expect(ids.has(id), id).toBe(false);
    for (const id of ['c14.brisk', 'c19.brisk', 'c06.brisk', 'c03.classic']) expect(ids.has(id), id).toBe(true);
  });
});
