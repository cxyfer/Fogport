import type { ActionId, CardDef, Dir, IntelClass, Marker, Mode, RulesetKey, Timing } from './types';

/** 每種行動的使用時機（CONTENT.md §3） */
export const ACTION_TIMING: Record<RulesetKey, Record<ActionId, Timing>> = {
  brisk: {
    void: ['card', 'xmit', 'recv'],
    dispatch: 'main',
    countersign: 'main',
    frisk: 'main',
    burn: 'main',
    periscope: ['xmit'],
    switch: ['xmit'],
    reroute: ['xmit'],
    blockade: ['xmit'],
    rush: ['xmit'],
    return: ['recv'],
    intercept: ['recv'],
  },
  classic: {
    void: ['card', 'xmit', 'arrive', 'recv'],
    dispatch: 'main',
    countersign: 'main',
    frisk: 'main',
    burn: 'main',
    periscope: ['xmit', 'arrive'],
    switch: ['xmit', 'arrive'],
    reroute: ['xmit'],
    blockade: ['xmit'],
    rush: ['xmit'],
    return: ['recv'],
    intercept: ['arrive', 'recv'],
  },
};

export const ACTION_IDS: ActionId[] = [
  'void',
  'dispatch',
  'countersign',
  'frisk',
  'burn',
  'periscope',
  'switch',
  'reroute',
  'blockade',
  'rush',
  'return',
  'intercept',
];

interface DeckRecipe {
  actions: Record<ActionId, number>;
  classes: Array<[string, number]>;
  modes: Record<Mode, number>;
  /** 每 k 張非專遞牌有一張轉向標記；0＝沒有 */
  redirectEvery: number;
  /** 每 k 張牌有一張加密標記；0＝沒有 */
  encryptedEvery: number;
  /** 固定的洗牌種子：改了就是不同的牌庫，必須遞增 rulesVersion */
  shuffleSeed: number;
  tokenOffset: number;
}

const RECIPES: Record<RulesetKey, DeckRecipe> = {
  brisk: {
    actions: {
      void: 8,
      dispatch: 6,
      countersign: 4,
      frisk: 4,
      burn: 5,
      periscope: 6,
      switch: 5,
      reroute: 6,
      blockade: 5,
      rush: 5,
      return: 5,
      intercept: 5,
    },
    classes: [
      ['tide', 20],
      ['amber', 20],
      ['forgery', 16],
      ['tide+amber', 8],
    ],
    modes: { sealed: 32, open: 16, courier: 16 },
    redirectEvery: 4,
    encryptedEvery: 8,
    shuffleSeed: 0x5eedaf19,
    tokenOffset: 0,
  },
  classic: {
    actions: {
      void: 9,
      dispatch: 7,
      countersign: 5,
      frisk: 5,
      burn: 6,
      periscope: 7,
      switch: 6,
      reroute: 6,
      blockade: 6,
      rush: 5,
      return: 5,
      intercept: 5,
    },
    classes: [
      ['tide', 20],
      ['amber', 20],
      ['forgery', 16],
      ['tide+forgery', 8],
      ['amber+forgery', 8],
    ],
    modes: { sealed: 36, open: 18, courier: 18 },
    redirectEvery: 0,
    encryptedEvery: 0,
    shuffleSeed: 0x5eed1fbe,
    tokenOffset: 100,
  },
};

/**
 * 依數量把項目均勻散開（最大餘數法），結果是確定的。
 * 例如 {a:2,b:1} → [a,b,a]
 */
export function spread<K extends string>(counts: Array<[K, number]>): K[] {
  const total = counts.reduce((s, [, n]) => s + n, 0);
  const placed = counts.map(() => 0);
  const out: K[] = [];
  for (let i = 0; i < total; i++) {
    let best = -1;
    let bestScore = -Infinity;
    counts.forEach(([, n], k) => {
      if (placed[k]! >= n) return;
      const score = (n * (i + 1)) / total - placed[k]!;
      if (score > bestScore + 1e-9) {
        bestScore = score;
        best = k;
      }
    });
    placed[best]!++;
    out.push(counts[best]![0]);
  }
  return out;
}

/** 牌庫內容專用的固定洗牌（mulberry32），讓內容套件不依賴引擎 */
function fixedShuffle<T>(xs: T[], seed: number): T[] {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = xs.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * 組牌方式（D-CONT-02）：
 * 1. 每個情報類別依全牌庫的比例分配傳遞方式，所以每種類別都有暗傳、明傳、專遞
 * 2. 同一（類別、傳遞方式）組內，方向順位／逆位交替
 * 3. 依固定間隔加上轉向（只加在非專遞）與加密標記
 * 4. 情報面用固定種子洗牌，再與行動面配對，讓行動與情報互不相關
 */
export function buildDeck(key: RulesetKey, seed?: number): CardDef[] {
  const r = RECIPES[key];
  const actions = spread(Object.entries(r.actions) as Array<[ActionId, number]>);
  const n = actions.length;
  const modeEntries = Object.entries(r.modes) as Array<[Mode, number]>;
  const intel: Array<{ classes: IntelClass[]; mode: Mode; dir: Dir; markers: Marker[] }> = [];
  for (const [cls, count] of r.classes) {
    for (const [mode, total] of modeEntries) {
      const k = (total * count) / n;
      if (!Number.isInteger(k)) throw new Error(`deck ${key}: ${cls}/${mode} share ${k} is not an integer`);
      for (let i = 0; i < k; i++)
        intel.push({ classes: cls.split('+') as IntelClass[], mode, dir: i % 2 === 0 ? 'cw' : 'ccw', markers: [] });
    }
  }
  if (intel.length !== n) throw new Error(`deck ${key}: ${intel.length} intel faces for ${n} actions`);
  let nonCourier = 0;
  intel.forEach((c, i) => {
    if (r.redirectEvery && c.mode !== 'courier' && nonCourier++ % r.redirectEvery === 1) c.markers.push('redirect');
    if (r.encryptedEvery && i % r.encryptedEvery === r.encryptedEvery - 3) c.markers.push('encrypted');
  });
  const faces = fixedShuffle(intel, seed ?? r.shuffleSeed);
  return actions.map((action, i) => ({
    token: `c${String(r.tokenOffset + i).padStart(3, '0')}`,
    action,
    intel: faces[i]!,
  }));
}

export const DECKS: Record<RulesetKey, CardDef[]> = {
  brisk: buildDeck('brisk'),
  classic: buildDeck('classic'),
};

const CARD_INDEX = new Map<string, CardDef>();
for (const deck of Object.values(DECKS)) for (const c of deck) CARD_INDEX.set(c.token, c);

export function cardDef(token: string): CardDef {
  const c = CARD_INDEX.get(token);
  if (!c) throw new Error(`unknown card ${token}`);
  return c;
}

export function isCardToken(token: string): boolean {
  return CARD_INDEX.has(token);
}
