import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ACTION_IDS, SKILLS } from '@fogport/content';
import { describe, expect, it } from 'vitest';
import { CARD_IMPLS } from './cards/index';
import { mergeImpls, todoCard, todoSkill } from './registry';
import { SKILL_IMPLS } from './skills/index';
import { SKILLS_A } from './skills/a-phase';
import { SKILLS_B } from './skills/b-receive';
import { SKILLS_C } from './skills/c-xmit';
import { SKILLS_D } from './skills/d-fate';
import { SKILLS_E } from './skills/e-modifier';
import { SKILLS_F } from './skills/f-reaction';
import { SKILLS_G } from './skills/g-actions';
import { BATCH_FILE, BATCH_SKILLS, type Batch } from './skills/owners';

// 註冊表檢查（ENGINE_DESIGN §5.3）：每種牌效果與每個技能效果恰好一個實作或存根；批次表涵蓋全部 124 個技能。

const BATCH_MAPS: Record<Batch, Record<string, unknown>> = { A: SKILLS_A, B: SKILLS_B, C: SKILLS_C, D: SKILLS_D, E: SKILLS_E, F: SKILLS_F, G: SKILLS_G };

describe('registry', () => {
  it('每種牌效果恰好一個實作或存根，key 與 effect 一致', () => {
    expect(Object.keys(CARD_IMPLS).sort()).toEqual([...ACTION_IDS].sort());
    for (const [k, impl] of Object.entries(CARD_IMPLS)) expect(impl.effect).toBe(k);
  });

  it('每個技能效果恰好一個實作或存根，key 與 effect 一致；沒有多餘的 key', () => {
    const effects = [...new Set(SKILLS.map((d) => d.effect))].sort();
    expect(Object.keys(SKILL_IMPLS).sort()).toEqual(effects);
    for (const [k, impl] of Object.entries(SKILL_IMPLS)) expect(impl!.effect).toBe(k);
  });

  it('D-RULE-05／ENGINE_DESIGN 紅線：影響他人合法指令的修飾掛鉤不能掛在蓋著可用的技能上', () => {
    // canTarget、extraTiming 會改變別人的 legal；蓋著可用的人物在 legal 只看 view 時算不出來
    const LEGAL_HOOKS = ['canTarget', 'extraTiming'] as const;
    const offenders = SKILLS.filter((def) => {
      const mods = SKILL_IMPLS[def.effect]?.mods;
      if (!mods || def.requires !== 'covered') return false;
      return LEGAL_HOOKS.some((h) => !!mods[h]);
    });
    expect(offenders.map((d) => d.id)).toEqual([]);
  });

  it('mergeImpls 遇到重複的 key 就丟錯', () => {
    expect(() => mergeImpls([{ a: 1 }, { b: 2 }])).not.toThrow();
    expect(() => mergeImpls([{ a: 1 }, { a: 2 }])).toThrow(/duplicate key a/);
    expect(() => mergeImpls([{ void: todoCard('void') }, { void: todoCard('void') }])).toThrow();
    expect(() => mergeImpls([{ x: todoSkill('drawThree') }, { x: todoSkill('drawThree') }])).toThrow();
  });

  it('存根與實作的差別：存根 todo=true，實作 todo=false；已完成的範例、批次 D／F 技能與全部 19 張牌', () => {
    const done = Object.values(SKILL_IMPLS).filter((i) => !i!.todo).map((i) => i!.effect).sort();
    expect(done).toEqual(
      [
        'drawOnGain',
        'drawThree',
        'drawFourGiveOne',
        'forgeryAsLock',
        'refillWhenEmpty',
        'snipeAnyIntel',
        'swapWithDeckTop',
        // 批次 A
        'raidHandsReturn',
        'sacrificeBottomIntel',
        'ambushHandSteal',
        'witherEachTurn',
        'drawFourOrEndDraw',
        'drawBonusWhenLow',
        'bribeForIntel',
        'deadlyRummage',
        'tacticalDraw',
        'drawThreeReturnOne',
        'colorTax',
        'lockAnyoneAtStart',
        // 批次 D
        'bothGenders',
        'deepLook',
        'dyingHandIntel',
        'forgeryImmunityTurn',
        'heroicOrder',
        'inheritMaleHand',
        'lastGambit',
        'legacyIntel',
        'lootEliminated',
        'plantForgeriesOnOut',
        'rescueFemale',
        'secretMission',
        'succeedIdentity',
        'winWithFemale',
        // 批次 E
        'intelAsCard',
        'probeShield',
        'rummageReach',
        'outOfTurnLockRummage',
        'interrogateProbe',
        'borrowSkill',
        'forcedSendCommission',
        'probeBluff',
        'unrespondableCards',
        'forceLockOther',
        'voidAnyCard',
        'seizeVoid',
        'lockOutOfTurn',
        'lockDrawGive',
        'courierAsLock',
        'sealedAsLock',
        'anyCardAsLock',
        'intelAsAnyCard',
        // 批次 F
        'drawOnVoidPeek',
        'drawWhenTargeted',
        'salvageBurned',
        'pilferOnUse',
        'scavengeDiscard',
        'flipDrawWhenTargeted',
        'drawSixReturnTwo',
        'coverOnVoidPeek',
        'punishProbeEffect',
        'probeStealCard',
        'stripHandOnProbe',
        'drawTwoReturnOne',
        'previewProbe',
        // 批次 C
        'swapRealIntelAtRecv',
        'counterBurnAtRecv',
        'takeOverRecv',
        'quickPeekIntel',
        'exposeAndHandoff',
        'redrawExtraSend',
        'declareGiveOrTake',
        'shuffleHatIntel',
        'peekSwapDeckTop',
        'asIntercept',
        'counterInterceptSwap',
        'pickOffColorAfterIntercept',
        'quickPeekDraw',
        'shieldSentIntel',
        'kissForgeryCourier',
        'forgeryAsCourier',
        'deepDeckLook',
        'exposeSealedDraw',
        'coverAsSkip',
        // 批次 B
        'pickDiscardAsIntel',
        'forgeryOnRealAccept',
        'takeForgeryInstead',
        'reorderDeckTop',
        'plantDiscardForgery',
        'rivalForgeryDraw',
        'drawGiveOnAccepted',
        'employerBond',
        'forgeryScatter',
        'coverOnAccept',
        'plantForgeryOnAccept',
        'lootOnForgery',
        'reverseRealIntel',
        'drawThreeReturnOneOnForgery',
        'drawTwoPlantOne',
        'snatchOnForgery',
        'peekAndTakeOnForgery',
        'comboOnForgery',
        'plantIntelOnForgery',
        // 批次 G
        'assassinForgery',
        'bloodBurst',
        'bribeHandsTakeIntel',
        'burnThreeForgeries',
        'coverAndMutualPeek',
        'declareIdentityGuess',
        'dumpForgeryOnMale',
        'forfeitForgeriesForIntel',
        'pullHandsGiveDraw',
        'reclaimRealIntel',
        'reloadByDiscard',
        'returnIntelToDeck',
        'revealBothIdentities',
        'revealBurnForgery',
        'selfForgeryDraw',
        'sellRealIntels',
        'snipeThreeIntel',
        'snipeOneIntel',
        'bloodRose',
      ].sort(),
    );
    const cards = Object.values(CARD_IMPLS).filter((i) => !i.todo).map((i) => i.effect).sort();
    expect(cards).toEqual([
      'burn',
      'cancelRecv',
      'commission',
      'consign',
      'divert',
      'dossier',
      'fog',
      'intercept',
      'lock',
      'notice',
      'peek',
      'probe',
      'rebalance',
      'resupply',
      'rummage',
      'skip',
      'swap',
      'void',
      'wager',
    ]);
  });

  it('批次表：每個技能恰好屬於一個批次，合計 124 個，且與內容層一致', () => {
    const all = Object.values(BATCH_SKILLS).flat();
    expect(all).toHaveLength(124);
    expect(new Set(all).size).toBe(124);
    expect([...all].sort()).toEqual(SKILLS.map((d) => d.id).sort());
  });

  it('每個技能效果只在一個批次檔案出現，而且就是它所屬批次的檔案', () => {
    const batchOf = new Map<string, Batch>();
    for (const [b, ids] of Object.entries(BATCH_SKILLS) as Array<[Batch, string[]]>) for (const id of ids) batchOf.set(id, b);
    for (const [effect, batches] of effectBatches()) {
      expect(batches.size, `${effect} 同時出現在 ${[...batches].join(',')} 批次`).toBe(1);
      const b = [...batches][0]!;
      expect(Object.keys(BATCH_MAPS[b]), `${effect} 應該在批次 ${b} 的檔案`).toContain(effect);
      for (const other of Object.keys(BATCH_MAPS) as Batch[]) if (other !== b) expect(Object.keys(BATCH_MAPS[other])).not.toContain(effect);
    }
  });
});

function effectBatches(): Map<string, Set<Batch>> {
  const batchOf = new Map<string, Batch>();
  for (const [b, ids] of Object.entries(BATCH_SKILLS) as Array<[Batch, string[]]>) for (const id of ids) batchOf.set(id, b);
  const out = new Map<string, Set<Batch>>();
  for (const d of SKILLS) {
    const set = out.get(d.effect) ?? new Set<Batch>();
    set.add(batchOf.get(d.id)!);
    out.set(d.effect, set);
  }
  return out;
}

/** skills/OWNERS.md 的內容：只含批次歸屬（不含實作進度，避免多批並行時互相衝突） */
function ownersDoc(): string {
  const lines = [
    '# 技能批次歸屬（OWNERS）',
    '',
    '本檔由 `registry.test.ts` 產生與檢查，不要手動修改；批次表的來源是 `owners.ts`（ENGINE_DESIGN §5.2）。',
    '',
    '規則：每位批次實作者只改自己的批次檔案與對應的測試檔；需要核心變更時走 `// CORE-REQ:`（ENGINE_DESIGN §9.3）。',
    '',
  ];
  for (const b of Object.keys(BATCH_SKILLS) as Batch[]) {
    lines.push(`## 批次 ${b}（${BATCH_SKILLS[b].length} 個技能）`, '', `檔案：\`${BATCH_FILE[b]}\`　測試：\`${BATCH_FILE[b].replace(/\.ts$/, '.test.ts')}\``, '', '| 技能 | 規則組 | 種類 | 效果 |', '|---|---|---|---|');
    for (const id of BATCH_SKILLS[b]) {
      const d = SKILLS.find((x) => x.id === id)!;
      lines.push(`| ${id} | ${d.ruleset} | ${d.kind} | ${d.effect} |`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

describe('OWNERS.md', () => {
  it('與批次表一致（UPDATE_OWNERS=1 可重新產生）', () => {
    const path = fileURLToPath(new URL('./skills/OWNERS.md', import.meta.url));
    const doc = ownersDoc();
    if (process.env.UPDATE_OWNERS === '1' || !existsSync(path)) writeFileSync(path, doc);
    expect(readFileSync(path, 'utf8')).toBe(doc);
  });
});
