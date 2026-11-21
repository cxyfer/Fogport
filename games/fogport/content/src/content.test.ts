import { describe, expect, it } from 'vitest';
import {
  ACTION_IDS,
  ACTION_SPECS,
  ACTION_TIMING,
  BRISK_POOLS,
  CLASSIC_TABLES,
  DECKS,
  IDENTITY_TABLE_ACTIONS,
  RULESET_ACTIONS,
  actionSpec,
  buildDeck,
  cardDef,
  deckScatterIssues,
  isCardToken,
  type ActionId,
  type CardDef,
  type RulesetKey,
} from './index';

const tally = (xs: string[]) => xs.reduce<Record<string, number>>((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {});
const RULESETS: RulesetKey[] = ['brisk', 'classic'];
const combo = (c: CardDef) => c.intel.classes.join('+');

/** 兩套規則組各功能牌的張數（ORIGINAL_MAP.md §3） */
const COUNTS: Record<RulesetKey, Partial<Record<ActionId, number>>> = {
  brisk: {
    void: 10, peek: 6, intercept: 6, consign: 4, cancelRecv: 6, lock: 8, swap: 6, burn: 6,
    divert: 4, resupply: 4, dossier: 3, rummage: 5, probe: 9, commission: 6, notice: 4,
  },
  classic: {
    lock: 12, probe: 18, skip: 6, peek: 6, burn: 6, void: 14, intercept: 8, consign: 10,
    wager: 8, swap: 10, rebalance: 8, resupply: 10, fog: 3,
  },
};

describe('功能牌規格', () => {
  it('輕快 15 種、經典 13 種，全部 19 種牌 id 都有使用', () => {
    expect(RULESET_ACTIONS.brisk).toHaveLength(15);
    expect(RULESET_ACTIONS.classic).toHaveLength(13);
    expect(new Set([...RULESET_ACTIONS.brisk, ...RULESET_ACTIONS.classic]).size).toBe(19);
    expect(ACTION_IDS).toHaveLength(19);
    expect([...new Set([...RULESET_ACTIONS.brisk, ...RULESET_ACTIONS.classic])].sort()).toEqual([...ACTION_IDS].sort());
  });
  it('每種牌的張數、時機都資料化，且與對照表一致', () => {
    for (const key of RULESETS) {
      for (const s of ACTION_SPECS[key]) {
        expect(s.count, `${key}/${s.action}`).toBe(COUNTS[key][s.action]);
        expect(s.timing.length, `${key}/${s.action}`).toBeGreaterThan(0);
        expect(ACTION_TIMING[key][s.action]).toBe(s.timing);
      }
      expect(Object.keys(COUNTS[key]).sort()).toEqual(ACTION_SPECS[key].map((s) => s.action).sort());
    }
  });
  it('回應點 arrive 與 back 的使用：back 只有輕快，arrive 兩邊都有', () => {
    const slots = (k: RulesetKey) => new Set(ACTION_SPECS[k].flatMap((s) => s.timing));
    expect(slots('brisk').has('back')).toBe(true);
    expect(slots('classic').has('back')).toBe(false);
    expect(slots('brisk').has('arrive')).toBe(true);
    expect(slots('classic').has('arrive')).toBe(true);
  });
  it('焚毀可在出牌階段與所有回應點使用；抄檢、探口風只能在自己的出牌階段', () => {
    expect(actionSpec('brisk', 'burn').timing).toEqual(['main', 'card', 'xmit', 'arrive', 'recv', 'back']);
    expect(actionSpec('classic', 'burn').timing).toEqual(['main', 'card', 'xmit', 'arrive', 'recv']);
    expect(actionSpec('classic', 'burn').exceptElimination).toBe(true);
    expect(actionSpec('brisk', 'swap').timing).toEqual(['back']);
    expect(actionSpec('brisk', 'consign').timing).toEqual(['arrive']);
    for (const k of RULESETS) {
      expect(actionSpec(k, 'probe').timing).toEqual(['main']);
      expect(actionSpec(k, 'probe').turn).toBe('own');
    }
    expect(actionSpec('brisk', 'rummage').timing).toEqual(['main']);
  });
});

describe('牌庫（ORIGINAL_MAP.md §3、§4）', () => {
  it('輕快 87 張、經典 119 張', () => {
    expect(DECKS.brisk).toHaveLength(87);
    expect(DECKS.classic).toHaveLength(119);
  });
  for (const key of RULESETS) {
    const deck = DECKS[key];
    it(`${key}：每種功能牌的張數符合規格`, () => {
      expect(tally(deck.map((c) => c.action))).toEqual(COUNTS[key]);
    });
    it(`${key}：token 唯一且都能查到；兩套牌庫不重疊`, () => {
      expect(new Set(deck.map((c) => c.token)).size).toBe(deck.length);
      for (const c of deck) {
        expect(isCardToken(c.token)).toBe(true);
        expect(cardDef(c.token)).toBe(c);
      }
    });
    it(`${key}：情報面散得開（同一功能不全擠在同一顏色或傳遞方式，D-CONT-02）`, () => {
      expect(deckScatterIssues(deck, key)).toEqual([]);
    });
    it(`${key}：牌庫確定性（同種子同結果；預設種子結果穩定）`, () => {
      expect(buildDeck(key)).toEqual(deck);
      expect(buildDeck(key, 12345)).toEqual(buildDeck(key, 12345));
      expect(buildDeck(key, 1)).not.toEqual(buildDeck(key, 2));
    });
    it(`${key}：專遞與任選牌沒有轉向標記`, () => {
      for (const c of deck) {
        if (c.intel.mode === 'courier' || c.intel.anyMode) expect(c.intel.markers).not.toContain('redirect');
        if (key === 'classic') expect(c.intel.markers).toEqual([]);
      }
    });
  }
  it('兩套牌庫的 token 不重疊', () => {
    const b = new Set(DECKS.brisk.map((c) => c.token));
    expect(DECKS.classic.some((c) => b.has(c.token))).toBe(false);
  });

  it('輕快總量：暗傳 41／專遞 31／明傳 10／任選 5；青、琥各 21；偽報 42；雙色 3；加密 15', () => {
    const deck = DECKS.brisk;
    const mode = tally(deck.map((c) => (c.intel.anyMode ? 'any' : c.intel.mode)));
    expect(mode).toEqual({ sealed: 41, courier: 31, open: 10, any: 5 });
    const cls = tally(deck.map(combo));
    expect(cls).toEqual({ tide: 21, amber: 21, forgery: 42, 'tide+amber': 3 });
    expect(deck.filter((c) => c.intel.markers.includes('encrypted'))).toHaveLength(15);
    expect(deck.filter((c) => c.intel.markers.includes('redirect'))).toHaveLength(12);
  });
  it('輕快：抄檢＝偽報且傳遞方式任選；密卷＝青＋琥雙色；只有任選牌是抄檢', () => {
    const rummage = DECKS.brisk.filter((c) => c.action === 'rummage');
    expect(rummage).toHaveLength(5);
    for (const c of rummage) {
      expect(c.intel.classes).toEqual(['forgery']);
      expect(c.intel.anyMode).toBe(true);
    }
    expect(DECKS.brisk.filter((c) => c.intel.anyMode)).toHaveLength(5);
    const dossier = DECKS.brisk.filter((c) => c.action === 'dossier');
    expect(dossier).toHaveLength(3);
    for (const c of dossier) expect(c.intel.classes).toEqual(['tide', 'amber']);
    expect(DECKS.brisk.filter((c) => c.intel.classes.length === 2)).toHaveLength(3);
  });
  it('輕快：每種類別都有三種傳遞方式（加密與轉向標記散在各類別）', () => {
    for (const cls of ['tide', 'amber', 'forgery']) {
      const of = DECKS.brisk.filter((c) => combo(c) === cls && !c.intel.anyMode);
      expect(new Set(of.map((c) => c.intel.mode)).size, cls).toBe(3);
      expect(of.some((c) => c.intel.markers.includes('encrypted')), cls).toBe(true);
    }
  });
  it('經典：暗傳 47／明傳 25／專遞 47；類別含青、琥、偽、青＋偽、琥＋偽；沒有任選牌與標記', () => {
    const deck = DECKS.classic;
    expect(tally(deck.map((c) => c.intel.mode))).toEqual({ sealed: 47, open: 25, courier: 47 });
    expect(tally(deck.map(combo))).toEqual({ tide: 30, amber: 30, forgery: 29, 'tide+forgery': 15, 'amber+forgery': 15 });
    expect(deck.some((c) => c.intel.anyMode)).toBe(false);
    expect(deck.some((c) => c.intel.markers.length > 0)).toBe(false);
  });
  it('探口風與布告每張牌都有身分動作表，三種身分都有對應，且為暫代配置；其餘牌沒有', () => {
    for (const key of RULESETS)
      for (const c of DECKS[key]) {
        if (IDENTITY_TABLE_ACTIONS.includes(c.action)) {
          const t = c.identityTable!;
          expect(Object.keys(t.byFaction).sort()).toEqual(['amber', 'drifter', 'tide']);
          for (const a of Object.values(t.byFaction)) expect(['draw2', 'discard1']).toContain(a);
          expect(t.provisional).toBe(true);
        } else expect(c.identityTable).toBeUndefined();
      }
    // 同一種牌的動作表不全相同
    for (const key of RULESETS) {
      const tables = DECKS[key].filter((c) => c.action === 'probe').map((c) => JSON.stringify(c.identityTable!.byFaction));
      expect(new Set(tables).size).toBeGreaterThan(1);
    }
    expect(DECKS.brisk.filter((c) => c.action === 'notice')).toHaveLength(4);
    expect(DECKS.classic.filter((c) => c.action === 'notice')).toHaveLength(0);
  });
});

describe('身分分配（CONTENT.md §5）', () => {
  it('輕快的身分池不少於人數；經典的分配表剛好等於人數，且兩大組織人數相同', () => {
    for (let n = 3; n <= 7; n++) expect(BRISK_POOLS[n]!.length).toBeGreaterThanOrEqual(n);
    for (let n = 4; n <= 9; n++) {
      const t = tally(CLASSIC_TABLES[n]!);
      expect(CLASSIC_TABLES[n]!.length).toBe(n);
      expect(t.tide).toBe(t.amber);
    }
  });
});
