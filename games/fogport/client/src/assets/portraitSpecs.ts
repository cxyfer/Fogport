/**
 * 人物肖像的參數表（純資料，不依賴 React，方便測試）。
 * Portrait.tsx 讀這裡的規格繪製；新增人物只需要在這裡加一筆 Spec。
 */

export type Hair =
  | 'none'
  | 'short'
  | 'side'
  | 'slick'
  | 'bob'
  | 'bun'
  | 'bunLow'
  | 'wave'
  | 'curls'
  | 'braid'
  | 'thin'
  | 'finger';
export type Hat =
  | 'none'
  | 'fedora'
  | 'tophat'
  | 'cap'
  | 'captain'
  | 'customs'
  | 'nurse'
  | 'melon'
  | 'boxcap'
  | 'visor'
  | 'beret'
  | 'beanie'
  | 'pillbox'
  | 'headphones'
  | 'band'
  | 'sidecap'
  | 'newsboy'
  | 'kerchief'
  | 'bamboo'
  | 'bowler'
  | 'opera'
  | 'cloche'
  | 'postcap'
  | 'turban'
  | 'boater';
export type Torso =
  | 'suit'
  | 'vest'
  | 'uniform'
  | 'coat'
  | 'dress'
  | 'apron'
  | 'roll'
  | 'open'
  | 'mandarin'
  | 'tux'
  | 'tunic'
  | 'jacket'
  | 'qipao'
  | 'overall'
  | 'labcoat'
  | 'raincape'
  | 'barber'
  | 'smock'
  | 'furcoat'
  | 'frock'
  | 'cloud'
  | 'sash';
export type Glasses = 'none' | 'round' | 'square' | 'cat' | 'pince' | 'monocle' | 'dark';
export type Facial = 'none' | 'mustache' | 'beard' | 'goatee' | 'pencil' | 'handlebar' | 'stubble';
export type Acc =
  | 'pipe'
  | 'holder'
  | 'earring'
  | 'flower'
  | 'bowtie'
  | 'tie'
  | 'mic'
  | 'pencil'
  | 'medal'
  | 'tabs'
  | 'epaulette'
  | 'pearls'
  | 'cord'
  | 'strap'
  | 'pressCard'
  | 'cross'
  | 'camera'
  | 'abacus'
  | 'cards'
  | 'whistle'
  | 'sambrowne'
  | 'ribbons'
  | 'vial'
  | 'scent'
  | 'scissors'
  | 'watch'
  | 'envelope'
  | 'palette'
  | 'brush'
  | 'cape'
  | 'dove'
  | 'cigar'
  | 'scar'
  | 'mask'
  | 'gem'
  | 'towel'
  | 'snake'
  | 'stole'
  | 'paint'
  | 'lily';
/** 背景額外的 Deco 圖樣（疊在放射紋上） */
export type Motif = 'none' | 'chevron' | 'lattice' | 'pin' | 'steps';

export interface Spec {
  hair: Hair;
  hat: Hat;
  glasses: Glasses;
  facial: Facial;
  torso: Torso;
  acc: Acc[];
  /** 鼻長、下巴突出（1 為基準） */
  nose: number;
  chin: number;
  /** 頭部縮放、傾斜（度）、位移 */
  hs: number;
  tilt: number;
  dx: number;
  dy: number;
  /** 左、右肩寬與整體上下位移 */
  sl: number;
  sr: number;
  sy: number;
  /** 灰白頭髮與鬍鬚 */
  grey: boolean;
  /** 制服領子改用淺色（護士） */
  collarLight: boolean;
  /** 制服鈕釦欄數 */
  buttons: 1 | 2;
  bg: BgKey;
  /** 放射紋條數、放射中心 y、是否畫扇形弧線、額外圖樣 */
  rays: number;
  rc: number;
  fan: boolean;
  motif: Motif;
}

/* ---------- 背景色調 ---------- */

type Tone = [string, string, string];

function hslHex(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

/** 由中間色的色相、飽和、明度推出 [深, 中, 亮] */
export function tone(h: number, s: number, l: number): Tone {
  return [hslHex(h, s * 0.9, l * 0.52), hslHex(h, s, l), hslHex(h, s * 0.85, Math.min(0.72, l + 0.24))];
}

/**
 * 舊 21 位的背景色調：[深, 中, 亮]。
 * 只用酒紅、海軍藍、橄欖、鏽紅、石板藍、深褐、玫瑰灰、苔綠。
 */
const LEGACY_BG = {
  navy: ['#14213d', '#26407a', '#5b7fc0'],
  wine: ['#34121d', '#5c2236', '#a8566b'],
  olive: ['#26290f', '#454d1b', '#8e9c42'],
  rust: ['#37170f', '#63291a', '#b5583a'],
  slate: ['#1c2836', '#34495e', '#7a9bb8'],
  umber: ['#271b16', '#46342b', '#8a6b5a'],
  rose: ['#2c2226', '#4d3d42', '#9b7f87'],
  moss: ['#1b2916', '#31492a', '#76a05f'],
} satisfies Record<string, Tone>;

/**
 * 新 25 位的背景色調（每位一種，兩兩不同）。
 * 色相避開陣營色相：青綠（約 140–204）、琥珀（約 22–60）與藍紫、梅紫（約 228–332）。
 * 以最遠點取樣選出，色差（CIE Lab ΔE）至少約 16。
 */
const NEW_BG = {
  cobalt: tone(222, 0.5, 0.32),
  grass: tone(120, 0.56, 0.38),
  terracotta: tone(18, 0.56, 0.38),
  bottle: tone(132, 0.5, 0.14),
  khaki: tone(66, 0.2, 0.5),
  maroon: tone(342, 0.56, 0.14),
  blush: tone(336, 0.35, 0.5),
  fog: tone(210, 0.05, 0.44),
  fern: tone(90, 0.56, 0.26),
  lime: tone(66, 0.56, 0.38),
  midnight: tone(210, 0.56, 0.14),
  steel: tone(210, 0.35, 0.5),
  lichen: tone(132, 0.2, 0.38),
  dusty: tone(6, 0.2, 0.5),
  crimson: tone(354, 0.5, 0.32),
  sage: tone(132, 0.35, 0.44),
  cocoa: tone(18, 0.2, 0.26),
  pewter: tone(210, 0.35, 0.32),
  drab: tone(66, 0.5, 0.2),
  brick: tone(12, 0.56, 0.2),
  rosewood: tone(336, 0.35, 0.32),
  mire: tone(90, 0.35, 0.5),
  coral: tone(0, 0.35, 0.5),
  loden: tone(84, 0.2, 0.14),
  scarlet: tone(0, 0.56, 0.38),
} satisfies Record<string, Tone>;

export const BG = { ...LEGACY_BG, ...NEW_BG };
export type BgKey = keyof typeof BG;
/** 新 25 位使用的背景色調鍵（測試用） */
export const NEW_BG_KEYS = Object.keys(NEW_BG) as BgKey[];

/* ---------- 規格 ---------- */

export const DEFAULT_SPEC: Spec = {
  hair: 'short',
  hat: 'none',
  glasses: 'none',
  facial: 'none',
  torso: 'suit',
  acc: [],
  nose: 1,
  chin: 1,
  hs: 1,
  tilt: 0,
  dx: 0,
  dy: 0,
  sl: 185,
  sr: 165,
  sy: 0,
  grey: false,
  collarLight: false,
  buttons: 1,
  bg: 'slate',
  rays: 16,
  rc: 380,
  fan: true,
  motif: 'none',
};

function S(p: Partial<Spec>): Spec {
  return { ...DEFAULT_SPEC, ...p };
}

/** 舊 21 位人物的參數表（保留到整合時再移除） */
const LEGACY_SPECS: Record<string, Spec> = {
  // 電報員：耳機、側分短髮、領帶
  h01: S({ hair: 'side', hat: 'headphones', torso: 'suit', acc: ['tie', 'cord'], tilt: -2, bg: 'navy', rays: 16, rc: 390 }),
  // 碼頭工頭：鴨舌帽、寬肩、粗下巴、吊帶
  h02: S({ hair: 'short', hat: 'cap', torso: 'open', nose: 1.15, chin: 1.18, hs: 1.07, sl: 205, sr: 190, bg: 'rust', rays: 12, rc: 400, fan: false }),
  // 爵士歌手：鮑伯頭、耳環、禮服
  h03: S({ hair: 'bob', torso: 'dress', acc: ['earring'], nose: 0.85, chin: 0.9, hs: 0.97, tilt: 4, sl: 170, sr: 150, bg: 'wine', rays: 20, rc: 360 }),
  // 領事：高帽、灰白髮、八字鬍、勳章
  h04: S({ hair: 'short', hat: 'tophat', facial: 'mustache', torso: 'suit', acc: ['medal', 'tie'], grey: true, nose: 1.1, hs: 1.02, bg: 'olive', rays: 14, rc: 380 }),
  // 報社記者：軟呢帽、帽帶插記者證、鬆領帶
  h05: S({ hat: 'fedora', torso: 'suit', acc: ['pressCard', 'tie'], tilt: -5, dx: 4, bg: 'umber', rays: 18, rc: 370 }),
  // 護士：護士帽、低髮髻、淺色領
  h06: S({ hair: 'bunLow', hat: 'nurse', torso: 'uniform', acc: ['cross'], collarLight: true, nose: 0.88, chin: 0.92, hs: 0.96, sl: 168, sr: 148, bg: 'rose', rays: 14, rc: 400 }),
  // 當鋪老闆：圓眼鏡、背心
  h07: S({ hair: 'short', glasses: 'round', torso: 'vest', acc: ['tie'], nose: 1.2, chin: 0.95, hs: 1.0, tilt: 3, bg: 'moss', rays: 12, rc: 370, fan: false }),
  // 貨輪船長：船長帽、菸斗、八字鬍、雙排扣
  h08: S({ hat: 'captain', facial: 'mustache', torso: 'uniform', acc: ['pipe'], buttons: 2, nose: 1.1, chin: 1.12, hs: 1.05, sl: 200, sr: 182, bg: 'slate', rays: 16, rc: 395 }),
  // 打字員：低髮髻、貓眼眼鏡、洋裝加領結
  h09: S({ hair: 'bunLow', glasses: 'cat', torso: 'dress', acc: ['bowtie'], nose: 0.82, chin: 0.9, hs: 0.95, tilt: -3, sl: 165, sr: 145, bg: 'navy', rays: 22, rc: 350 }),
  // 私家偵探：壓低的軟呢帽、立領風衣
  h10: S({ hat: 'fedora', torso: 'coat', nose: 1.12, chin: 1.1, tilt: 6, dx: -4, sy: 4, bg: 'umber', rays: 24, rc: 420, fan: false }),
  // 茶樓掌櫃：瓜皮帽、立領長衫
  h11: S({ hat: 'melon', torso: 'mandarin', nose: 0.95, chin: 0.95, hs: 1.0, sl: 172, sr: 158, bg: 'wine', rays: 12, rc: 380 }),
  // 海關官員：大盤帽、領章、肩章
  h12: S({ hat: 'customs', torso: 'uniform', acc: ['tabs', 'epaulette'], nose: 1.05, chin: 1.08, hs: 1.04, sl: 196, sr: 176, bg: 'olive', rays: 18, rc: 360, fan: false }),
  // 電影女星：波浪長髮、菸嘴、珍珠項鍊、耳環
  h13: S({ hair: 'wave', torso: 'dress', acc: ['holder', 'pearls', 'earring'], nose: 0.84, chin: 0.88, hs: 0.97, tilt: 5, dx: 6, sl: 172, sr: 152, bg: 'rose', rays: 20, rc: 340 }),
  // 人力車夫：平頂帽、捲袖襯衫
  h14: S({ hair: 'short', hat: 'boxcap', torso: 'open', nose: 1.0, chin: 1.05, hs: 1.0, tilt: -3, sl: 190, sr: 175, bg: 'rust', rays: 14, rc: 410 }),
  // 無線電技師：耳機加麥克風、方框眼鏡
  h15: S({ hair: 'short', hat: 'headphones', glasses: 'square', torso: 'open', acc: ['mic', 'cord'], nose: 0.95, chin: 0.95, hs: 0.99, tilt: 4, bg: 'slate', rays: 24, rc: 370 }),
  // 花店老闆娘：髮髻插花、圍裙
  h16: S({ hair: 'bun', torso: 'apron', acc: ['flower'], nose: 0.9, chin: 1.0, hs: 1.02, tilt: -2, sl: 178, sr: 160, bg: 'moss', rays: 16, rc: 380 }),
  // 鋼琴手：油頭、背心加領結
  h17: S({ hair: 'slick', torso: 'vest', acc: ['bowtie'], nose: 1.0, chin: 1.0, hs: 1.0, tilt: -4, bg: 'navy', rays: 12, rc: 400, fan: false }),
  // 銀行出納：遮光帽簷、領帶
  h18: S({ hair: 'short', hat: 'visor', torso: 'suit', acc: ['tie'], nose: 0.95, chin: 0.92, hs: 0.98, sl: 175, sr: 158, bg: 'moss', rays: 20, rc: 360, fan: false }),
  // 地圖繪師：圓扁帽、方框眼鏡、耳後鉛筆
  h19: S({ hair: 'short', hat: 'beret', glasses: 'square', torso: 'coat', acc: ['pencil'], nose: 1.0, chin: 0.95, hs: 1.0, tilt: 5, bg: 'umber', rays: 16, rc: 350 }),
  // 燈塔看守：毛線帽、灰白落腮鬍、高領毛衣
  h20: S({ hair: 'short', hat: 'beanie', facial: 'beard', torso: 'roll', grey: true, nose: 1.2, chin: 1.0, hs: 1.08, sl: 205, sr: 190, bg: 'slate', rays: 14, rc: 420 }),
  // 菸草女郎：小圓帽加羽飾、捲髮、托盤背帶
  h21: S({ hair: 'curls', hat: 'pillbox', torso: 'dress', acc: ['strap', 'earring'], nose: 0.82, chin: 0.88, hs: 0.95, tilt: 3, sl: 168, sr: 150, bg: 'wine', rays: 18, rc: 340, fan: false }),
};

/**
 * 新 25 位人物（c01–c25）：依職業與性別原創設計，背景色調兩兩不同。
 * 辨識度來自剪影（髮型＋帽子＋肩線）與道具，見 docs/design/ART.md「新人物肖像」。
 */
const NEW_SPECS: Record<string, Spec> = {
  // 衛蘭，舞廳領班（女）：指波短髮、羽飾頭帶、燕尾禮服加黑領結
  c01: S({ hair: 'finger', hat: 'band', torso: 'tux', acc: ['bowtie', 'earring'], nose: 0.85, chin: 0.9, hs: 0.97, tilt: 4, sl: 170, sr: 150, bg: 'maroon', rays: 20, rc: 360, motif: 'chevron' }),
  // 賀震，退伍軍士（男）：灰髮、船形帽、八字鬍、頰上舊疤、肩章與勳條
  c02: S({ hair: 'short', hat: 'sidecap', facial: 'mustache', torso: 'uniform', acc: ['epaulette', 'ribbons', 'scar'], grey: true, nose: 1.1, chin: 1.2, hs: 1.06, sl: 208, sr: 192, bg: 'drab', rays: 12, rc: 400, fan: false, motif: 'steps' }),
  // 凌霜，攝影記者（女）：鮑伯頭、報童帽、夾克、胸前相機
  c03: S({ hair: 'bob', hat: 'newsboy', torso: 'jacket', acc: ['camera'], nose: 0.9, chin: 0.9, hs: 0.97, tilt: -4, dx: 4, sl: 174, sr: 156, bg: 'fog', rays: 16, rc: 380 }),
  // 方塵，賭坊荷官（男）：綠色遮光帽簷、細鬍、領結、胸前一扇撲克牌
  c04: S({ hair: 'short', hat: 'visor', facial: 'pencil', torso: 'suit', acc: ['bowtie', 'cards'], nose: 1.0, chin: 0.95, hs: 0.99, tilt: -3, bg: 'bottle', rays: 18, rc: 360, fan: false, motif: 'lattice' }),
  // 嚴恕，錢莊掌櫃（男）：瓜皮帽、圓眼鏡、山羊鬍、立領長衫、算盤
  c05: S({ hair: 'short', hat: 'melon', glasses: 'round', facial: 'goatee', torso: 'mandarin', acc: ['abacus'], grey: true, nose: 1.05, chin: 0.95, hs: 1.0, tilt: 2, sl: 172, sr: 158, bg: 'cocoa', rays: 12, rc: 380 }),
  // 鍾棠，排字女工（女）：包頭巾、髮髻、吊帶工作裙與胸袋裡的鉛字
  c06: S({ hair: 'bun', hat: 'kerchief', torso: 'overall', nose: 0.85, chin: 0.92, hs: 0.96, tilt: -3, sl: 168, sr: 150, bg: 'pewter', rays: 22, rc: 350, motif: 'pin' }),
  // 瞿鈞，港務警衛（男）：大盤帽、斜肩皮帶、警哨
  c07: S({ hair: 'short', hat: 'customs', torso: 'uniform', acc: ['sambrowne', 'whistle'], buttons: 2, nose: 1.05, chin: 1.12, hs: 1.05, sl: 200, sr: 182, bg: 'cobalt', rays: 16, rc: 395, motif: 'steps' }),
  // 蕭箋，電訊所接線員（女）：捲髮、耳機加麥克風、洋裝領結
  c08: S({ hair: 'curls', hat: 'headphones', torso: 'dress', acc: ['mic', 'cord', 'bowtie'], nose: 0.82, chin: 0.88, hs: 0.95, tilt: 3, sl: 168, sr: 150, bg: 'coral', rays: 24, rc: 340, fan: false }),
  // 厲璇，藥房店員（女）：側垂長辮、圓眼鏡、白袍與口袋裡的藥瓶
  c09: S({ hair: 'braid', glasses: 'round', torso: 'labcoat', acc: ['vial'], nose: 0.88, chin: 0.92, hs: 0.97, tilt: -2, sl: 176, sr: 160, bg: 'sage', rays: 14, rc: 390 }),
  // 葉渡，渡船船娘（女）：斗笠、稻草蓑衣
  c10: S({ hair: 'none', hat: 'bamboo', torso: 'raincape', nose: 0.9, chin: 0.95, hs: 0.98, tilt: 2, sl: 190, sr: 176, bg: 'steel', rays: 18, rc: 410, motif: 'chevron' }),
  // 嵇崢，理髮師（男）：油亮分邊頭髮、翹鬍、條紋圍布、剪刀
  c11: S({ hair: 'slick', facial: 'handlebar', torso: 'barber', acc: ['scissors'], nose: 1.05, chin: 1.0, hs: 1.0, tilt: 3, sl: 176, sr: 162, bg: 'mire', rays: 14, rc: 370 }),
  // 柳慎，洋行買辦（男）：圓頂禮帽、夾鼻眼鏡、小鬍子、背心加懷錶鏈
  c12: S({ hair: 'short', hat: 'bowler', glasses: 'pince', facial: 'mustache', torso: 'vest', acc: ['tie', 'watch'], nose: 1.1, chin: 1.0, hs: 1.01, tilt: -2, bg: 'khaki', rays: 20, rc: 360, fan: false, motif: 'pin' }),
  // 邵野，街頭畫師（男）：圓扁帽、落腮鬍、沾彩罩衫、調色盤、耳後畫筆
  c13: S({ hair: 'short', hat: 'beret', facial: 'beard', torso: 'smock', acc: ['palette', 'brush'], nose: 1.0, chin: 0.98, hs: 1.0, tilt: 5, bg: 'lime', rays: 16, rc: 350 }),
  // 敖澄，舞台魔術師（男）：高禮帽、單片眼鏡、細鬍、斗篷、肩上白鴿
  c14: S({ hair: 'short', hat: 'tophat', glasses: 'monocle', facial: 'pencil', torso: 'tux', acc: ['bowtie', 'cape', 'dove'], nose: 1.1, chin: 1.05, hs: 1.02, tilt: -3, bg: 'midnight', rays: 16, rc: 370, motif: 'lattice' }),
  // 莊策，碼頭幫頭目（男）：光頭、墨鏡、臉上刀疤、雪茄、皮草領大衣
  c15: S({ hair: 'none', glasses: 'dark', torso: 'furcoat', acc: ['cigar', 'scar'], nose: 1.15, chin: 1.25, hs: 1.1, sl: 218, sr: 204, bg: 'crimson', rays: 12, rc: 400, fan: false }),
  // 鄧濤，黃包車行老闆（男）：硬草帽、八字鬍、捲袖襯衫、肩上毛巾
  c16: S({ hair: 'short', hat: 'boater', facial: 'mustache', torso: 'open', acc: ['towel'], nose: 1.2, chin: 1.1, hs: 1.08, tilt: -2, sl: 206, sr: 196, bg: 'terracotta', rays: 14, rc: 410 }),
  // 宋琬，診所護士長（女）：護士帽、低髮髻、貓眼眼鏡、淺色領與紅十字
  c17: S({ hair: 'bunLow', hat: 'nurse', glasses: 'cat', torso: 'uniform', acc: ['cross'], collarLight: true, nose: 0.88, chin: 0.92, hs: 0.96, sl: 168, sr: 148, bg: 'lichen', rays: 14, rc: 400 }),
  // 沈燼，珠寶竊賊（男）：眼罩面具、高領黑衫、胸前一顆寶石
  c18: S({ hair: 'short', torso: 'roll', acc: ['mask', 'gem'], nose: 0.95, chin: 0.95, hs: 0.99, tilt: -5, sl: 176, sr: 160, bg: 'loden', rays: 22, rc: 380, fan: false }),
  // 辛夷，戲班雜角（中性）：戲冠加雙翎、臉譜紅紋、雲肩
  c19: S({ hair: 'short', hat: 'opera', torso: 'cloud', acc: ['paint'], nose: 0.85, chin: 0.88, hs: 0.98, tilt: 3, bg: 'rosewood', rays: 18, rc: 350 }),
  // 玄鶴，殮房管事（男）：稀疏灰髮、方框眼鏡、硬領黑禮服、襟上白百合
  c20: S({ hair: 'thin', glasses: 'square', torso: 'frock', acc: ['lily'], grey: true, nose: 1.2, chin: 0.92, hs: 1.0, tilt: 2, sl: 170, sr: 156, bg: 'fern', rays: 24, rc: 420, fan: false, motif: 'chevron' }),
  // 令狐菀，調香師（女）：鐘形帽、鮑伯頭、旗袍、香水瓶墜飾
  c21: S({ hair: 'bob', hat: 'cloche', torso: 'qipao', acc: ['scent', 'earring'], nose: 0.85, chin: 0.9, hs: 0.96, tilt: 4, sl: 166, sr: 148, bg: 'dusty', rays: 20, rc: 340 }),
  // 司徒謹，郵政局長（男）：直筒制帽、灰髮、圓眼鏡、小鬍子、懷錶與信封徽
  c22: S({ hair: 'short', hat: 'postcap', glasses: 'round', facial: 'mustache', torso: 'tunic', acc: ['watch', 'envelope'], grey: true, nose: 1.05, chin: 1.0, hs: 1.0, sl: 180, sr: 164, bg: 'scarlet', rays: 16, rc: 390, motif: 'steps' }),
  // 洛桐，私家偵探（男）：壓低的軟呢帽、鬍渣、立領風衣、菸斗
  c23: S({ hair: 'short', hat: 'fedora', facial: 'stubble', torso: 'coat', acc: ['pipe'], nose: 1.12, chin: 1.1, tilt: 6, dx: -4, sy: 4, bg: 'brick', rays: 24, rc: 420, fan: false, motif: 'pin' }),
  // 巫延，馴蛇雜耍（男）：纏頭巾、小鬍子、敞胸背心加腰帶、頸上盤蛇
  c24: S({ hair: 'none', hat: 'turban', facial: 'mustache', torso: 'sash', acc: ['snake', 'earring'], nose: 1.1, chin: 1.0, hs: 1.02, tilt: -3, sl: 190, sr: 176, bg: 'grass', rays: 16, rc: 360 }),
  // 紀嫣，電影女星（女）：波浪長髮、菸嘴、耳環、白毛披肩
  c25: S({ hair: 'wave', torso: 'dress', acc: ['holder', 'earring', 'stole'], nose: 0.84, chin: 0.88, hs: 0.97, tilt: 5, dx: 6, sl: 174, sr: 154, bg: 'blush', rays: 20, rc: 340, motif: 'lattice' }),
};

export const PORTRAIT_SPECS: Record<string, Spec> = { ...LEGACY_SPECS, ...NEW_SPECS };

/** 未知 id：中性剪影 */
export const NEUTRAL_SPEC = S({ hair: 'short', torso: 'suit', bg: 'slate', rays: 16, rc: 380 });

/** 肖像編號：新 25 位為字面常數，不依賴 @fogport/content */
export const NEW_PORTRAIT_IDS: readonly string[] = Object.keys(NEW_SPECS);
export const LEGACY_PORTRAIT_IDS: readonly string[] = Object.keys(LEGACY_SPECS);

/** 新 25 位的顯示名、職業與性別（Gallery 標籤用；正式文字以 content 為準） */
export interface PortraitRosterEntry {
  id: string;
  name: string;
  title: string;
  gender: 'f' | 'm' | 'x';
}

export const NEW_PORTRAIT_ROSTER: readonly PortraitRosterEntry[] = [
  { id: 'c01', name: '衛蘭', title: '舞廳領班', gender: 'f' },
  { id: 'c02', name: '賀震', title: '退伍軍士', gender: 'm' },
  { id: 'c03', name: '凌霜', title: '攝影記者', gender: 'f' },
  { id: 'c04', name: '方塵', title: '賭坊荷官', gender: 'm' },
  { id: 'c05', name: '嚴恕', title: '錢莊掌櫃', gender: 'm' },
  { id: 'c06', name: '鍾棠', title: '排字女工', gender: 'f' },
  { id: 'c07', name: '瞿鈞', title: '港務警衛', gender: 'm' },
  { id: 'c08', name: '蕭箋', title: '電訊所接線員', gender: 'f' },
  { id: 'c09', name: '厲璇', title: '藥房店員', gender: 'f' },
  { id: 'c10', name: '葉渡', title: '渡船船娘', gender: 'f' },
  { id: 'c11', name: '嵇崢', title: '理髮師', gender: 'm' },
  { id: 'c12', name: '柳慎', title: '洋行買辦', gender: 'm' },
  { id: 'c13', name: '邵野', title: '街頭畫師', gender: 'm' },
  { id: 'c14', name: '敖澄', title: '舞台魔術師', gender: 'm' },
  { id: 'c15', name: '莊策', title: '碼頭幫頭目', gender: 'm' },
  { id: 'c16', name: '鄧濤', title: '黃包車行老闆', gender: 'm' },
  { id: 'c17', name: '宋琬', title: '診所護士長', gender: 'f' },
  { id: 'c18', name: '沈燼', title: '珠寶竊賊', gender: 'm' },
  { id: 'c19', name: '辛夷', title: '戲班雜角', gender: 'x' },
  { id: 'c20', name: '玄鶴', title: '殮房管事', gender: 'm' },
  { id: 'c21', name: '令狐菀', title: '調香師', gender: 'f' },
  { id: 'c22', name: '司徒謹', title: '郵政局長', gender: 'm' },
  { id: 'c23', name: '洛桐', title: '私家偵探', gender: 'm' },
  { id: 'c24', name: '巫延', title: '馴蛇雜耍', gender: 'm' },
  { id: 'c25', name: '紀嫣', title: '電影女星', gender: 'f' },
];
