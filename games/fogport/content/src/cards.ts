import type {
  ActionId,
  ActionSpec,
  CardDef,
  Dir,
  Faction,
  IdentityAction,
  IntelClass,
  Marker,
  Mode,
  RulesetKey,
  Timing,
} from './types';

// ───────────── 功能牌規格（ORIGINAL_MAP.md §3） ─────────────

const ALL_POINTS_BRISK: Timing = ['main', 'card', 'xmit', 'arrive', 'recv', 'back'];
const ALL_POINTS_CLASSIC: Timing = ['main', 'card', 'xmit', 'arrive', 'recv'];

interface SpecInput {
  action: ActionId;
  timing: Timing;
  count: number;
  turn?: ActionSpec['turn'];
  othersOnly?: boolean;
  respondsTo?: ActionId[];
  exceptElimination?: boolean;
  /** 張數待核對（預設是） */
  countOk?: boolean;
  /** 時機待核對 */
  timingProvisional?: boolean;
}

const spec = (i: SpecInput): ActionSpec => ({
  action: i.action,
  timing: i.timing,
  turn: i.turn ?? 'any',
  othersOnly: i.othersOnly ?? false,
  ...(i.respondsTo ? { respondsTo: i.respondsTo } : {}),
  ...(i.exceptElimination ? { exceptElimination: true } : {}),
  count: i.count,
  provisional: { count: !(i.countOk ?? false), timing: i.timingProvisional ?? false },
});

/** 輕快 15 種、共 87 張 */
const BRISK_SPECS: ActionSpec[] = [
  spec({ action: 'void', timing: ['card'], count: 10 }),
  spec({ action: 'peek', timing: ['xmit'], count: 6, timingProvisional: true }),
  spec({ action: 'intercept', timing: ['recv'], count: 6, turn: 'other' }),
  spec({ action: 'consign', timing: ['arrive'], count: 4 }),
  spec({ action: 'cancelRecv', timing: ['recv'], count: 6, othersOnly: true }),
  spec({ action: 'lock', timing: ['main', 'xmit'], count: 8, turn: 'own' }),
  spec({ action: 'swap', timing: ['back'], count: 6, timingProvisional: true }),
  spec({ action: 'burn', timing: ALL_POINTS_BRISK, count: 6 }),
  spec({
    action: 'divert',
    timing: ['card'],
    count: 4,
    othersOnly: true,
    respondsTo: ['probe', 'lock', 'consign', 'rummage', 'notice'],
  }),
  spec({ action: 'resupply', timing: ['main'], count: 4, turn: 'own' }),
  spec({ action: 'dossier', timing: ['main'], count: 3, turn: 'own' }),
  spec({ action: 'rummage', timing: ['main'], count: 5, turn: 'own', countOk: true }),
  spec({ action: 'probe', timing: ['main'], count: 9, turn: 'own' }),
  spec({ action: 'commission', timing: ['preXmit'], count: 6, turn: 'other', othersOnly: true }),
  spec({ action: 'notice', timing: ['main'], count: 4, turn: 'own' }),
];

/** 經典 13 種、共 119 張（張數全部待核對） */
const CLASSIC_SPECS: ActionSpec[] = [
  spec({ action: 'lock', timing: ['main', 'xmit'], count: 12, turn: 'own' }),
  spec({ action: 'probe', timing: ['main'], count: 18, turn: 'own' }),
  spec({ action: 'skip', timing: ['xmit'], count: 6 }),
  spec({ action: 'peek', timing: ['arrive'], count: 6 }),
  spec({ action: 'burn', timing: ALL_POINTS_CLASSIC, count: 6, exceptElimination: true }),
  spec({ action: 'void', timing: ['card'], count: 14, othersOnly: true }),
  spec({ action: 'intercept', timing: ['xmit'], count: 8, turn: 'other' }),
  spec({ action: 'consign', timing: ['arrive'], count: 10 }),
  spec({ action: 'wager', timing: ['main'], count: 8, turn: 'own' }),
  spec({ action: 'swap', timing: ['xmit'], count: 10 }),
  spec({ action: 'rebalance', timing: ['main'], count: 8, turn: 'own' }),
  spec({ action: 'resupply', timing: ['main'], count: 10, turn: 'own' }),
  spec({ action: 'fog', timing: ['main'], count: 3, turn: 'own' }),
];

export const ACTION_SPECS: Record<RulesetKey, ActionSpec[]> = { brisk: BRISK_SPECS, classic: CLASSIC_SPECS };

/** 全部功能牌 id（兩個規則組的聯集） */
export const ACTION_IDS: ActionId[] = [
  'void',
  'peek',
  'intercept',
  'consign',
  'cancelRecv',
  'lock',
  'swap',
  'burn',
  'divert',
  'resupply',
  'dossier',
  'rummage',
  'probe',
  'commission',
  'notice',
  'skip',
  'wager',
  'rebalance',
  'fog',
];

/** 各規則組使用的功能牌 id（依規格表順序） */
export const RULESET_ACTIONS: Record<RulesetKey, ActionId[]> = {
  brisk: BRISK_SPECS.map((s) => s.action),
  classic: CLASSIC_SPECS.map((s) => s.action),
};

/** 各規則組各功能牌的使用時機；沒有該牌的規則組不會有鍵 */
export const ACTION_TIMING: Record<RulesetKey, Partial<Record<ActionId, Timing>>> = {
  brisk: Object.fromEntries(BRISK_SPECS.map((s) => [s.action, s.timing])),
  classic: Object.fromEntries(CLASSIC_SPECS.map((s) => [s.action, s.timing])),
};

export function actionSpec(key: RulesetKey, action: ActionId): ActionSpec {
  const s = ACTION_SPECS[key].find((x) => x.action === action);
  if (!s) throw new Error(`action ${action} is not in ruleset ${key}`);
  return s;
}

// ───────────── 牌庫配方（ORIGINAL_MAP.md §3、§4） ─────────────

interface FaceSeed {
  classes: IntelClass[];
  mode: Mode;
  anyMode?: boolean;
}

interface MatrixRow {
  classes: IntelClass[];
  counts: Record<Mode, number>;
}

interface DeckRecipe {
  /** 一般牌的情報面：類別 × 傳遞方式的張數 */
  matrix: MatrixRow[];
  /** 情報面固定的功能牌：該功能的第 i 張牌用第 i 個情報面 */
  fixedFaces: Partial<Record<ActionId, FaceSeed[]>>;
  /** 加密標記張數 */
  encrypted: number;
  /** 轉向標記張數（只放在暗傳、明傳上） */
  redirect: number;
  /** 固定的洗牌種子：改了就是不同的牌庫，必須遞增 rulesVersion */
  shuffleSeed: number;
  tokenOffset: number;
}

const RECIPES: Record<RulesetKey, DeckRecipe> = {
  // 87 張：暗傳 41／專遞 31／明傳 10／任選 5；青、琥各 21、偽 42（含 5 張任選）、青＋琥 3
  brisk: {
    matrix: [
      { classes: ['tide'], counts: { sealed: 11, courier: 8, open: 2 } },
      { classes: ['amber'], counts: { sealed: 11, courier: 8, open: 2 } },
      { classes: ['forgery'], counts: { sealed: 18, courier: 14, open: 5 } },
    ],
    fixedFaces: {
      // 密卷＝雙色（青＋琥）3 張，三種傳遞方式各一
      dossier: [
        { classes: ['tide', 'amber'], mode: 'sealed' },
        { classes: ['tide', 'amber'], mode: 'courier' },
        { classes: ['tide', 'amber'], mode: 'open' },
      ],
      // 抄檢當情報時是偽報、傳遞方式任選
      rummage: Array.from({ length: 5 }, () => ({ classes: ['forgery'] as IntelClass[], mode: 'sealed' as Mode, anyMode: true })),
    },
    encrypted: 15,
    redirect: 12,
    shuffleSeed: 0x5eeda0d6,
    tokenOffset: 0,
  },
  // 119 張：暗傳 47／明傳 25／專遞 47，類別含青、琥、偽、青＋偽、琥＋偽（暫代配置）
  classic: {
    matrix: [
      { classes: ['tide'], counts: { sealed: 12, open: 6, courier: 12 } },
      { classes: ['amber'], counts: { sealed: 12, open: 6, courier: 12 } },
      { classes: ['forgery'], counts: { sealed: 11, open: 6, courier: 12 } },
      { classes: ['tide', 'forgery'], counts: { sealed: 6, open: 3, courier: 6 } },
      { classes: ['amber', 'forgery'], counts: { sealed: 6, open: 4, courier: 5 } },
    ],
    fixedFaces: {},
    encrypted: 0,
    redirect: 0,
    shuffleSeed: 0x5eef15b4,
    tokenOffset: 100,
  },
};

/** 暫代的探口風、布告身分動作表：六種混合排列輪流使用，三種身分各占一半的 draw2 */
const IDENTITY_PATTERNS: Array<Record<Faction, IdentityAction>> = [
  { tide: 'draw2', amber: 'discard1', drifter: 'discard1' },
  { tide: 'discard1', amber: 'draw2', drifter: 'discard1' },
  { tide: 'discard1', amber: 'discard1', drifter: 'draw2' },
  { tide: 'draw2', amber: 'draw2', drifter: 'discard1' },
  { tide: 'draw2', amber: 'discard1', drifter: 'draw2' },
  { tide: 'discard1', amber: 'draw2', drifter: 'draw2' },
];

/** 帶有身分動作表的功能牌 */
export const IDENTITY_TABLE_ACTIONS: ActionId[] = ['probe', 'notice'];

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

/** 從清單中均勻挑出 k 個（位置等距），結果是確定的 */
function pickEvenly<T>(xs: T[], k: number): T[] {
  if (k > xs.length) throw new Error(`cannot pick ${k} of ${xs.length}`);
  return Array.from({ length: k }, (_, i) => xs[Math.floor(((i + 0.5) * xs.length) / k)]!);
}

interface Face {
  classes: IntelClass[];
  mode: Mode;
  anyMode: boolean;
  dir: Dir;
  markers: Marker[];
  fixedFor?: ActionId;
}

const MODES: Mode[] = ['sealed', 'courier', 'open'];

/**
 * 組牌方式（D-CONT-02）：
 * 1. 一般牌的情報面依「類別 × 傳遞方式」配方產生，組內方向順位／逆位交替
 * 2. 固定情報面的功能牌（密卷、抄檢）直接取用專屬的面
 * 3. 加密與轉向標記在情報面清單上等距挑選，所以各類別、各傳遞方式都有
 * 4. 一般牌的情報面用固定種子洗牌，再與功能牌配對，讓功能與情報互不相關
 */
export function buildDeck(key: RulesetKey, seed?: number): CardDef[] {
  const r = RECIPES[key];
  const specs = ACTION_SPECS[key];
  const seq = spread(specs.map((s): [ActionId, number] => [s.action, s.count]));

  const faces: Face[] = [];
  for (const row of r.matrix)
    for (const mode of MODES)
      for (let i = 0; i < row.counts[mode]; i++)
        faces.push({ classes: row.classes, mode, anyMode: false, dir: i % 2 === 0 ? 'cw' : 'ccw', markers: [] });
  for (const [action, seeds] of Object.entries(r.fixedFaces) as Array<[ActionId, FaceSeed[]]>) {
    const need = specs.find((s) => s.action === action)?.count;
    if (need !== seeds.length) throw new Error(`deck ${key}: ${action} needs ${need} fixed faces, got ${seeds.length}`);
    seeds.forEach((f, i) =>
      faces.push({ classes: f.classes, mode: f.mode, anyMode: f.anyMode ?? false, dir: i % 2 === 0 ? 'cw' : 'ccw', markers: [], fixedFor: action }),
    );
  }
  if (faces.length !== seq.length) throw new Error(`deck ${key}: ${faces.length} intel faces for ${seq.length} actions`);

  for (const f of pickEvenly(faces, r.encrypted)) f.markers.push('encrypted');
  const redirectable = faces.filter((f) => f.mode !== 'courier' && !f.anyMode && f.markers.length === 0);
  for (const f of pickEvenly(redirectable, r.redirect)) f.markers.push('redirect');

  const queues = new Map<ActionId, Face[]>();
  for (const f of faces) if (f.fixedFor) queues.set(f.fixedFor, [...(queues.get(f.fixedFor) ?? []), f]);
  const pool = fixedShuffle(
    faces.filter((f) => !f.fixedFor),
    seed ?? r.shuffleSeed,
  );

  let next = 0;
  const tableIndex = new Map<ActionId, number>();
  return seq.map((action, i) => {
    const face = queues.get(action)?.shift() ?? pool[next++]!;
    const card: CardDef = {
      token: `c${String(r.tokenOffset + i).padStart(3, '0')}`,
      action,
      intel: { classes: face.classes, mode: face.mode, anyMode: face.anyMode, dir: face.dir, markers: face.markers },
    };
    if (IDENTITY_TABLE_ACTIONS.includes(action)) {
      const n = tableIndex.get(action) ?? 0;
      tableIndex.set(action, n + 1);
      card.identityTable = { byFaction: IDENTITY_PATTERNS[n % IDENTITY_PATTERNS.length]!, provisional: true };
    }
    return card;
  });
}

/**
 * 檢查一副牌的情報面是否合理散開（D-CONT-02）：
 * 每種功能（情報面固定者除外）的各張牌至少有 min(3, n) 種類別組合、min(2, n) 種傳遞方式，
 * 而且偽報不超過一半再加一張。回傳違規描述，空陣列＝通過。
 */
export function deckScatterIssues(deck: CardDef[], key: RulesetKey): string[] {
  const issues: string[] = [];
  const fixed = new Set(Object.keys(RECIPES[key].fixedFaces));
  for (const { action } of ACTION_SPECS[key]) {
    if (fixed.has(action)) continue;
    const of = deck.filter((c) => c.action === action);
    const classes = new Set(of.map((c) => c.intel.classes.join('+')));
    const modes = new Set(of.map((c) => c.intel.mode));
    const forgery = of.filter((c) => c.intel.classes.includes('forgery')).length;
    if (classes.size < Math.min(3, of.length)) issues.push(`${key}/${action}: ${classes.size} class combos in ${of.length} cards`);
    if (modes.size < Math.min(2, of.length)) issues.push(`${key}/${action}: ${modes.size} modes in ${of.length} cards`);
    if (forgery * 2 > of.length + 1) issues.push(`${key}/${action}: ${forgery} forgery faces in ${of.length} cards`);
  }
  return issues;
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

/** 牌庫配方用到的規格（供待核對清單與文件產生器讀取） */
export const DECK_RECIPE_INFO: Record<RulesetKey, { encrypted: number; redirect: number }> = {
  brisk: { encrypted: RECIPES.brisk.encrypted, redirect: RECIPES.brisk.redirect },
  classic: { encrypted: RECIPES.classic.encrypted, redirect: RECIPES.classic.redirect },
};
