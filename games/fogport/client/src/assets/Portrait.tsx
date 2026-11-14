import { useId } from 'react';
import type { ReactNode } from 'react';
import { rasterFor } from './manifest';

/**
 * 人物肖像（ART §7）：參數化 SVG，viewBox 512×512。
 * 剪影＋雙色網點、3/4 側面（朝左）、左上單一光源、黃銅邊緣光。
 * 辨識度來自輪廓與道具；背景色調依人物而定，刻意避開陣營色相（青綠、琥珀、梅紫）。
 */

type Hair = 'none' | 'short' | 'side' | 'slick' | 'bob' | 'bun' | 'bunLow' | 'wave' | 'curls';
type Hat =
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
  | 'headphones';
type Torso = 'suit' | 'vest' | 'uniform' | 'coat' | 'dress' | 'apron' | 'roll' | 'open' | 'mandarin';
type Glasses = 'none' | 'round' | 'square' | 'cat';
type Facial = 'none' | 'mustache' | 'beard';
type Acc =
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
  | 'cross';
type BgKey = 'navy' | 'wine' | 'olive' | 'rust' | 'slate' | 'umber' | 'rose' | 'moss';

interface Spec {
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
  /** 放射紋條數、放射中心 y、是否畫扇形弧線 */
  rays: number;
  rc: number;
  fan: boolean;
}

/** 背景色調：[深, 中, 亮]。只用酒紅、海軍藍、橄欖、鏽紅、石板藍、深褐、玫瑰灰、苔綠 */
const BG: Record<BgKey, [string, string, string]> = {
  navy: ['#14213d', '#26407a', '#5b7fc0'],
  wine: ['#34121d', '#5c2236', '#a8566b'],
  olive: ['#26290f', '#454d1b', '#8e9c42'],
  rust: ['#37170f', '#63291a', '#b5583a'],
  slate: ['#1c2836', '#34495e', '#7a9bb8'],
  umber: ['#271b16', '#46342b', '#8a6b5a'],
  rose: ['#2c2226', '#4d3d42', '#9b7f87'],
  moss: ['#1b2916', '#31492a', '#76a05f'],
};

const DEFAULT_SPEC: Spec = {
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
};

function S(p: Partial<Spec>): Spec {
  return { ...DEFAULT_SPEC, ...p };
}

/** 21 位人物的參數表（職業對照 CONTENT_TEXT 的 characters） */
const SPECS: Record<string, Spec> = {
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
  // 地圖繪師：貝雷帽、方框眼鏡、耳後鉛筆
  h19: S({ hair: 'short', hat: 'beret', glasses: 'square', torso: 'coat', acc: ['pencil'], nose: 1.0, chin: 0.95, hs: 1.0, tilt: 5, bg: 'umber', rays: 16, rc: 350 }),
  // 燈塔看守：毛線帽、灰白落腮鬍、高領毛衣
  h20: S({ hair: 'short', hat: 'beanie', facial: 'beard', torso: 'roll', grey: true, nose: 1.2, chin: 1.0, hs: 1.08, sl: 205, sr: 190, bg: 'slate', rays: 14, rc: 420 }),
  // 菸草女郎：小圓帽加羽飾、捲髮、托盤背帶
  h21: S({ hair: 'curls', hat: 'pillbox', torso: 'dress', acc: ['strap', 'earring'], nose: 0.82, chin: 0.88, hs: 0.95, tilt: 3, sl: 168, sr: 150, bg: 'wine', rays: 18, rc: 340, fan: false }),
};

/** 未知 id：中性剪影 */
const NEUTRAL = S({ hair: 'short', torso: 'suit', bg: 'slate', rays: 16, rc: 380 });

/* ---------- 幾何工具 ---------- */

interface Shape {
  d: string;
  /** 缺省為頭／身體底色；'none' 表示只描線 */
  fill?: string;
  stroke?: string;
  sw?: number;
  /** 不參與邊緣光與網點 */
  flat?: boolean;
}

const INK = {
  hair: 'var(--ink-950)',
  hat: 'var(--ink-900)',
  head: 'var(--ink-800)',
  body: 'var(--ink-900)',
};

const ell = (cx: number, cy: number, rx: number, ry: number) =>
  `M${cx - rx},${cy}a${rx},${ry} 0 1,0 ${2 * rx},0a${rx},${ry} 0 1,0 ${-2 * rx},0Z`;
const circ = (cx: number, cy: number, r: number) => ell(cx, cy, r, r);

type Pt = [number, number];
const cubic = (p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt => {
  const u = 1 - t;
  return [
    u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
    u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
  ];
};

/* ---------- 頭部（原點在頭部中心，朝左） ---------- */

function headD(nose: number, chin: number): string {
  const nx = -50 - 15 * nose;
  const chinY = 80 + (chin - 1) * 14;
  const chinX = -46 - (chin - 1) * 8;
  return (
    `M-50,-56 L-54,-34 L-49,-14 L${nx},10 L-47,19 L-52,30 L-47,38 L-51,46 L${chinX},66 ` +
    `Q${chinX + 2},${chinY} -26,${chinY} Q12,${chinY + 8} 38,62 L52,72 ` +
    `C74,48 86,-8 70,-50 C58,-90 14,-106 -18,-98 C-42,-92 -50,-76 -50,-56 Z`
  );
}

function hairShapes(s: Spec): Shape[] {
  const fill = s.grey ? 'var(--ink-400)' : INK.hair;
  const f = (d: string): Shape => ({ d, fill });
  switch (s.hair) {
    case 'none':
      return [];
    case 'short':
      return [f('M-52,-50 C-56,-92 -16,-112 22,-108 C68,-102 92,-58 80,-6 C72,-4 68,-30 62,-44 C46,-64 12,-68 -12,-64 C-30,-62 -44,-58 -52,-50 Z')];
    case 'side':
      return [
        f('M-60,-50 C-66,-98 -12,-120 26,-114 C72,-106 94,-60 82,-4 C74,-8 70,-32 60,-46 C44,-64 8,-60 -14,-58 C-34,-58 -50,-54 -60,-50 Z'),
        f('M-60,-50 C-72,-76 -50,-98 -22,-98 C-30,-84 -36,-68 -60,-50 Z'),
      ];
    case 'slick':
      return [
        f('M-54,-52 C-58,-96 -14,-114 24,-110 C70,-104 94,-60 82,-2 C76,-12 70,-36 58,-48 C40,-66 6,-70 -16,-68 C-34,-66 -46,-60 -54,-52 Z'),
        { d: 'M-36,-92 C-6,-104 32,-100 62,-78', fill: 'none', stroke: 'var(--brass-300)', sw: 3, flat: true },
      ];
    case 'bob':
      return [f('M-58,-46 C-62,-100 -8,-118 30,-112 C82,-104 100,-50 92,20 L90,70 C70,82 44,80 26,70 C34,40 30,0 18,-26 C6,-44 -30,-46 -58,-46 Z')];
    case 'bun':
      return [
        f('M-52,-50 C-56,-92 -16,-112 22,-108 C68,-102 92,-58 80,-6 C72,-4 68,-30 62,-44 C46,-64 12,-68 -12,-64 C-30,-62 -44,-58 -52,-50 Z'),
        f(circ(66, -80, 27)),
      ];
    case 'bunLow':
      return [
        f('M-52,-50 C-56,-92 -16,-112 22,-108 C68,-102 92,-58 80,-6 C72,-4 68,-30 62,-44 C46,-64 12,-68 -12,-64 C-30,-62 -44,-58 -52,-50 Z'),
        f(circ(74, 44, 24)),
      ];
    case 'wave':
      return [
        f('M-58,-46 C-62,-100 -8,-118 30,-112 C84,-104 108,-50 100,10 C112,40 92,60 104,90 C112,120 92,140 100,170 L70,176 C54,150 70,128 52,104 C40,84 54,66 34,54 C40,20 32,-22 16,-34 C-4,-52 -34,-52 -58,-46 Z'),
        { d: 'M-30,-90 C0,-104 40,-96 66,-62 M78,-30 C90,-4 80,16 90,40', fill: 'none', stroke: 'var(--brass-300)', sw: 2.5, flat: true },
      ];
    case 'curls':
      return [
        f('M-52,-50 C-56,-92 -16,-112 22,-108 C68,-102 92,-58 80,-6 C72,-4 68,-30 62,-44 C46,-64 12,-68 -12,-64 C-30,-62 -44,-58 -52,-50 Z'),
        ...(
          [
            [-30, -98, 15],
            [2, -108, 15],
            [34, -102, 15],
            [66, -82, 15],
            [84, -48, 15],
            [90, -14, 15],
            [86, 20, 14],
            [72, 48, 13],
          ] as Array<[number, number, number]>
        ).map(([cx, cy, r]) => f(circ(cx, cy, r))),
      ];
  }
}

function hatShapes(s: Spec): Shape[] {
  const hat = (d: string, fill: string = INK.hat): Shape => ({ d, fill });
  const line = (d: string, stroke: string, sw: number): Shape => ({ d, fill: 'none', stroke, sw, flat: true });
  switch (s.hat) {
    case 'none':
      return [];
    case 'fedora':
      return [
        hat('M-58,-60 C-62,-112 -24,-134 12,-132 C54,-130 84,-104 82,-58 Z'),
        line('M-26,-128 Q12,-106 46,-126', 'var(--ink-600)', 5),
        hat('M-58,-68 L82,-64 L82,-52 L-58,-56 Z', 'var(--brass-700)'),
        hat('M-116,-38 C-92,-64 -30,-70 30,-68 C90,-66 126,-58 134,-44 C104,-50 50,-48 -10,-44 C-56,-42 -94,-34 -116,-38 Z', INK.hair),
      ];
    case 'tophat':
      return [
        hat('M-50,-72 L-42,-196 L58,-196 L66,-72 Z'),
        hat('M-42,-196 C-20,-206 36,-206 58,-196 C36,-188 -20,-188 -42,-196 Z', 'var(--ink-700)'),
        hat('M-50,-78 L66,-76 L65,-98 L-48,-98 Z', 'var(--brass-700)'),
        hat('M-92,-62 C-50,-78 60,-80 108,-66 C84,-50 -68,-48 -92,-62 Z', INK.hair),
      ];
    case 'cap':
      return [
        hat('M-58,-60 C-64,-108 -10,-124 30,-118 C74,-112 98,-84 92,-52 C46,-62 -8,-62 -58,-60 Z'),
        line('M30,-118 Q26,-90 34,-62', 'var(--ink-600)', 3),
        hat(circ(30, -120, 6), 'var(--ink-700)'),
        hat('M-58,-60 C-84,-62 -108,-54 -114,-40 C-92,-44 -70,-44 -52,-48 Z', INK.hair),
      ];
    case 'captain':
      return [
        hat('M-66,-70 C-84,-100 -52,-128 4,-134 C54,-138 100,-124 104,-94 L96,-66 Z'),
        hat('M-68,-76 L96,-70 L94,-60 L-66,-66 Z', 'var(--ink-600)'),
        line('M-66,-72 L96,-66', 'var(--brass-500)', 2),
        hat(circ(-8, -100, 11), 'var(--brass-500)'),
        hat('M-66,-66 C-92,-62 -112,-50 -116,-38 C-90,-46 -70,-48 -52,-50 Z', INK.hair),
      ];
    case 'customs':
      return [
        hat('M-62,-68 L-82,-112 C-44,-140 76,-146 116,-110 L94,-64 Z'),
        hat('M-62,-74 L94,-70 L94,-60 L-62,-64 Z', 'var(--brass-700)'),
        hat(circ(-6, -96, 10), 'var(--brass-500)'),
        hat('M-62,-64 C-88,-64 -108,-56 -112,-46 C-92,-50 -72,-52 -56,-54 Z', INK.hair),
      ];
    case 'nurse':
      return [
        hat('M-40,-92 L-48,-126 C-20,-142 42,-142 66,-124 L56,-90 Z', 'var(--paper-200)'),
        hat('M-40,-92 L56,-90 L58,-102 L-42,-104 Z', 'var(--paper-400)'),
      ];
    case 'melon':
      return [
        hat('M-60,-58 C-66,-124 78,-132 82,-66 C42,-52 -10,-52 -60,-58 Z'),
        line('M-28,-118 Q-40,-84 -38,-58 M10,-124 Q8,-88 10,-54 M44,-116 Q54,-84 52,-56', 'var(--ink-600)', 3),
        hat(circ(10, -128, 8), 'var(--brass-500)'),
        hat('M-60,-62 C-10,-48 42,-50 82,-68 L82,-56 C42,-40 -10,-38 -60,-48 Z', INK.hair),
      ];
    case 'boxcap':
      return [
        hat('M-58,-62 L-52,-118 L76,-124 L84,-62 Z'),
        hat('M-52,-118 L-40,-130 L88,-134 L76,-124 Z', 'var(--ink-700)'),
        hat('M-58,-72 L84,-72 L84,-62 L-58,-62 Z', 'var(--ink-600)'),
        hat('M-58,-62 C-82,-62 -100,-56 -106,-48 C-86,-50 -70,-50 -56,-52 Z', INK.hair),
      ];
    case 'visor':
      return [
        hat('M-60,-64 C-10,-80 50,-76 84,-58 L84,-46 C50,-62 -10,-66 -58,-50 Z', 'var(--ink-600)'),
        hat('M-76,-62 C-50,-90 30,-96 78,-74 L88,-60 C44,-76 -26,-70 -64,-44 Z', 'var(--brass-700)'),
      ];
    case 'beret':
      return [
        hat('M-34,-80 C-76,-92 -86,-134 -34,-146 C14,-158 96,-138 104,-98 C106,-76 40,-68 -34,-80 Z'),
        hat('M-12,-148 L-4,-160 L6,-158 L2,-146 Z', INK.hair),
      ];
    case 'beanie':
      return [
        hat('M-58,-56 C-66,-124 80,-134 86,-62 Z'),
        hat('M-60,-70 C-8,-58 50,-58 88,-76 L86,-48 C50,-40 -8,-40 -60,-52 Z', 'var(--ink-700)'),
        line(
          [-40, -24, -8, 8, 24, 40, 56, 72].map((x) => `M${x},-62 L${x},-46`).join(' '),
          INK.hair,
          3,
        ),
      ];
    case 'pillbox':
      return [
        hat('M-44,-98 L-52,-128 C-24,-142 38,-138 58,-120 L50,-94 Z'),
        hat('M-44,-98 L50,-94 L52,-104 L-46,-108 Z', 'var(--brass-700)'),
        line('M46,-122 C76,-148 98,-124 102,-100', 'var(--vermilion-400)', 5),
      ];
    case 'headphones':
      return [
        { ...line('M-60,-30 C-70,-134 96,-142 92,-16', 'var(--ink-600)', 12), flat: false },
        hat(ell(24, 8, 22, 30), 'var(--brass-700)'),
        line(ell(24, 8, 22, 30), 'var(--brass-500)', 3),
        line('M24,38 C34,84 46,116 22,176', 'var(--ink-600)', 4),
      ];
  }
}

function facialShapes(s: Spec): Shape[] {
  const fill = s.grey ? 'var(--ink-400)' : INK.hair;
  const f = (d: string): Shape => ({ d, fill });
  if (s.facial === 'mustache') return [f('M-52,26 C-44,16 -22,20 -16,30 C-30,34 -42,38 -52,26 Z')];
  if (s.facial === 'beard')
    return [
      f('M-48,34 C-56,70 -46,96 -14,104 C20,108 48,90 58,56 C46,74 20,84 -4,80 C-26,72 -38,54 -48,34 Z'),
      f('M-52,26 C-44,16 -22,20 -16,30 C-30,34 -42,38 -52,26 Z'),
    ];
  return [];
}

/** 掛在頭上的道具造型（參與邊緣光） */
function propShapes(s: Spec): Shape[] {
  const out: Shape[] = [];
  if (s.acc.includes('pipe')) {
    out.push({ d: 'M-50,42 L-86,58', fill: 'none', stroke: INK.hair, sw: 6, flat: true });
    out.push({ d: 'M-86,52 L-104,50 L-108,80 L-88,82 Z', fill: INK.hair });
  }
  if (s.acc.includes('holder')) {
    out.push({ d: 'M-50,40 L-110,14', fill: 'none', stroke: INK.hair, sw: 4, flat: true });
  }
  if (s.acc.includes('mic')) {
    out.push({ d: 'M16,28 C-8,76 -38,78 -50,56', fill: 'none', stroke: INK.hair, sw: 4, flat: true });
    out.push({ d: circ(-52, 52, 7), fill: INK.hair });
  }
  return out;
}

function headDetails(s: Spec): ReactNode {
  const ear = <path d="M8,-8 C20,-14 30,-4 28,10 C26,24 18,30 8,28" fill="none" stroke="var(--paper-200)" strokeOpacity={0.3} strokeWidth={3} strokeLinecap="round" />;
  const lens = { fill: 'var(--brass-300)', fillOpacity: 0.14, stroke: 'var(--brass-300)', strokeWidth: 3.5 } as const;
  const hasPhones = s.hat === 'headphones';
  return (
    <>
      {hasPhones ? null : ear}
      {s.glasses === 'none' ? (
        <path d="M-40,-9 L-24,-12" stroke="var(--paper-200)" strokeOpacity={0.6} strokeWidth={3.5} strokeLinecap="round" />
      ) : null}
      {s.glasses === 'round' ? (
        <g fill="none" strokeLinecap="round">
          <circle cx={-30} cy={-10} r={15} {...lens} />
          <circle cx={14} cy={-12} r={12} {...lens} />
          <path d="M-15,-12 Q-8,-16 2,-13 M26,-12 L62,-6" stroke="var(--brass-300)" strokeWidth={3.5} />
        </g>
      ) : null}
      {s.glasses === 'square' ? (
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          <rect x={-47} y={-24} width={33} height={24} rx={3} {...lens} />
          <rect x={0} y={-25} width={25} height={22} rx={3} {...lens} />
          <path d="M-14,-17 L0,-17 M25,-16 L62,-6" stroke="var(--brass-300)" strokeWidth={3.5} />
        </g>
      ) : null}
      {s.glasses === 'cat' ? (
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d="M-48,-14 C-46,-26 -18,-28 -12,-18 C-10,-2 -38,2 -48,-14 Z" {...lens} />
          <path d="M2,-18 C8,-26 26,-24 30,-16 C26,-2 6,-2 2,-18 Z" {...lens} />
          <path d="M-12,-18 L2,-18 M30,-16 L62,-8 M-48,-14 L-54,-22" stroke="var(--brass-300)" strokeWidth={3.5} />
        </g>
      ) : null}
      {s.acc.includes('earring') && !hasPhones ? (
        <g>
          <path d="M20,30 v9" stroke="var(--brass-300)" strokeWidth={2.5} strokeLinecap="round" />
          <circle cx={20} cy={46} r={6.5} fill="var(--brass-300)" />
        </g>
      ) : null}
      {s.acc.includes('holder') ? (
        <g>
          <circle cx={-112} cy={13} r={4.5} fill="var(--vermilion-400)" />
          <path d="M-113,4 C-125,-14 -101,-24 -115,-46" fill="none" stroke="var(--paper-200)" strokeOpacity={0.45} strokeWidth={3} strokeLinecap="round" />
        </g>
      ) : null}
      {s.acc.includes('pipe') ? (
        <path d="M-96,42 C-106,24 -86,14 -98,-8" fill="none" stroke="var(--paper-200)" strokeOpacity={0.45} strokeWidth={3} strokeLinecap="round" />
      ) : null}
      {s.acc.includes('flower') ? (
        <g>
          <path d="M52,-70 C66,-60 78,-62 84,-72 C72,-84 58,-80 52,-70 Z" fill="var(--ok-500)" />
          {[0, 72, 144, 216, 288].map((a) => (
            <circle key={a} cx={44 + 11 * Math.cos((a * Math.PI) / 180)} cy={-88 + 11 * Math.sin((a * Math.PI) / 180)} r={8} fill="var(--vermilion-400)" />
          ))}
          <circle cx={44} cy={-88} r={5} fill="var(--brass-300)" />
        </g>
      ) : null}
      {s.acc.includes('pencil') ? <path d="M30,-40 L56,14" stroke="var(--brass-300)" strokeWidth={5} strokeLinecap="round" /> : null}
      {s.acc.includes('pressCard') ? (
        <g>
          <rect x={-14} y={-98} width={28} height={34} rx={2} fill="var(--paper-100)" transform="rotate(-6 0 -64)" />
          <path d="M-8,-90 h16 M-8,-83 h16 M-8,-76 h10" stroke="var(--ink-800)" strokeWidth={2.5} strokeLinecap="round" transform="rotate(-6 0 -64)" />
        </g>
      ) : null}
      {s.acc.includes('cross') ? <path d="M8,-130 V-106 M-4,-118 H20" stroke="var(--vermilion-600)" strokeWidth={7} strokeLinecap="round" /> : null}
      {s.hat === 'customs' ? <path d="M-14,-96 L-6,-104 L2,-96 L-6,-88 Z" fill="var(--ink-900)" /> : null}
      {s.hat === 'captain' ? <path d="M-8,-108 v16 M-14,-98 h12 M-14,-92 q6,6 12,0" fill="none" stroke="var(--ink-900)" strokeWidth={2.5} strokeLinecap="round" /> : null}
    </>
  );
}

/* ---------- 身體（絕對座標） ---------- */

const torsoD = (sl: number, sr: number) =>
  `M${260 - sl},512 L${260 - sl},440 C${260 - sl},392 ${260 - sl * 0.55},362 180,346 Q220,336 226,326 L304,326 Q310,336 340,348 ` +
  `C${260 + sr * 0.55},364 ${260 + sr},394 ${260 + sr},440 L${260 + sr},512 Z`;

const NECK_D = 'M228,246 L300,240 L306,342 L224,342 Z';

function torsoDetails(s: Spec): ReactNode {
  const brass = 'var(--brass-500)';
  const paper = 'var(--paper-200)';
  const collarWings = (
    <>
      <path d="M220,332 L246,320 L258,348 Z" fill={paper} />
      <path d="M302,332 L276,320 L264,348 Z" fill={paper} />
    </>
  );
  const bowtie = (
    <g fill="var(--vermilion-600)">
      <path d="M262,342 L228,326 L228,358 Z" />
      <path d="M262,342 L298,326 L298,358 Z" />
      <rect x={256} y={334} width={12} height={16} rx={3} />
    </g>
  );
  const tie = <path d="M255,340 L270,340 L277,406 L263,426 L249,406 Z" fill="var(--vermilion-600)" />;
  const acc = (a: Acc) => s.acc.includes(a);
  const sl = s.sl;
  let body: ReactNode = null;

  switch (s.torso) {
    case 'suit':
      body = (
        <>
          <path d="M226,330 L296,330 L263,424 Z" fill={paper} fillOpacity={0.92} />
          {collarWings}
          <path d="M222,330 L190,384 L236,412 L260,424 M300,330 L332,384 L288,412 L266,424" fill="none" stroke={brass} strokeWidth={3} strokeLinejoin="round" />
          {acc('tie') ? tie : null}
          {acc('bowtie') ? bowtie : null}
          {acc('medal') ? (
            <g>
              <path d="M324,392 l8,-16" stroke="var(--vermilion-600)" strokeWidth={5} />
              <circle cx={326} cy={400} r={9} fill={brass} stroke="var(--brass-300)" strokeWidth={2} />
            </g>
          ) : null}
        </>
      );
      break;
    case 'vest':
      body = (
        <>
          <path d="M230,330 L294,330 L263,382 Z" fill={paper} fillOpacity={0.92} />
          {collarWings}
          <path d="M224,332 L262,430 L300,332" fill="none" stroke={brass} strokeWidth={3} strokeLinejoin="round" />
          {[404, 436, 468].map((y) => (
            <circle key={y} cx={262} cy={y} r={4.5} fill={brass} />
          ))}
          {acc('tie') ? <path d="M255,340 L270,340 L275,388 L263,402 L251,388 Z" fill="var(--vermilion-600)" /> : null}
          {acc('bowtie') ? bowtie : null}
        </>
      );
      break;
    case 'uniform': {
      const cols = s.buttons === 2 ? [238, 286] : [262];
      body = (
        <>
          <path
            d="M224,332 L228,298 L262,322 L298,300 L300,334 Z"
            fill={s.collarLight ? 'var(--paper-200)' : INK.hair}
            stroke={s.collarLight ? 'var(--paper-400)' : brass}
            strokeWidth={2.5}
            strokeLinejoin="round"
          />
          <path d="M262,334 V512" stroke="var(--ink-600)" strokeWidth={3} />
          {cols.flatMap((x) => [384, 424, 464].map((y) => <circle key={`${x}-${y}`} cx={x} cy={y} r={6} fill={brass} />))}
          {acc('tabs') ? (
            <>
              <path d="M226,340 L252,328 L256,348 L230,358 Z" fill={brass} />
              <path d="M298,340 L272,328 L268,348 L294,358 Z" fill={brass} />
            </>
          ) : null}
          {acc('epaulette') ? (
            <>
              <path
                d={`M${cubic([260 - sl, 440], [260 - sl, 392], [260 - sl * 0.55, 362], [180, 346], 0.3)
                  .map((v) => v.toFixed(1))
                  .join(',')} L${cubic([260 - sl, 440], [260 - sl, 392], [260 - sl * 0.55, 362], [180, 346], 0.8)
                  .map((v) => v.toFixed(1))
                  .join(',')}`}
                transform="translate(14 14)"
                stroke="var(--brass-700)"
                strokeWidth={16}
                strokeLinecap="butt"
                fill="none"
              />
              <path d="M340,352 L398,396" stroke="var(--brass-700)" strokeWidth={16} fill="none" transform="translate(-16 8)" />
            </>
          ) : null}
          {s.collarLight ? (
            <path d="M228,332 L262,356 L296,334" fill="none" stroke="var(--vermilion-600)" strokeWidth={4} strokeLinecap="round" />
          ) : null}
        </>
      );
      break;
    }
    case 'coat':
      body = (
        <>
          <path d="M246,338 L278,338 L262,386 Z" fill={paper} fillOpacity={0.9} />
          <path d="M236,340 L262,430 L288,340" fill={INK.hair} />
          <path d="M224,334 L190,286 L240,304 L256,338 Z" fill={INK.hair} stroke={brass} strokeWidth={2.5} strokeLinejoin="round" />
          <path d="M300,334 L334,284 L284,304 L266,338 Z" fill={INK.hair} stroke={brass} strokeWidth={2.5} strokeLinejoin="round" />
          <path d="M236,340 L262,430 L288,340" fill="none" stroke={brass} strokeWidth={2.5} strokeLinejoin="round" />
          {[
            [236, 440],
            [288, 440],
            [236, 480],
            [288, 480],
          ].map(([x, y]) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r={6} fill="var(--brass-700)" />
          ))}
          <path d="M262,430 V512" stroke="var(--ink-600)" strokeWidth={3} />
        </>
      );
      break;
    case 'dress': {
      const pts = Array.from({ length: 9 }, (_, i) => cubic([214, 336], [230, 400], [296, 400], [310, 336], (i + 0.5) / 9));
      body = (
        <>
          <path d="M214,336 C230,400 296,400 310,336" fill="none" stroke={paper} strokeOpacity={0.65} strokeWidth={3.5} strokeLinecap="round" />
          {acc('pearls')
            ? pts.map(([x, y], i) => <circle key={i} cx={x} cy={y + 8} r={5.5} fill="var(--paper-50)" />)
            : null}
          {acc('bowtie') ? bowtie : null}
          {acc('strap') ? (
            <>
              <path d="M214,338 L196,452 M310,338 L330,452" stroke="var(--paper-400)" strokeOpacity={0.6} strokeWidth={10} strokeLinecap="round" />
              <path d="M170,470 H350" stroke={brass} strokeWidth={5} strokeLinecap="round" />
            </>
          ) : null}
        </>
      );
      break;
    }
    case 'apron':
      body = (
        <>
          <path d="M224,336 L300,336 L318,512 L206,512 Z" fill="var(--paper-200)" fillOpacity={0.88} stroke={brass} strokeWidth={2.5} strokeLinejoin="round" />
          <path d="M232,338 C224,326 208,330 198,350 M292,338 C300,326 316,330 326,350" fill="none" stroke="var(--paper-200)" strokeWidth={7} strokeLinecap="round" />
          <path d="M236,432 h52 v44 h-52 z" fill="none" stroke="var(--ink-600)" strokeWidth={3} />
        </>
      );
      break;
    case 'roll': {
      const ribs: string[] = [];
      for (let x = 92; x <= 428; x += 14) ribs.push(`M${x},446 L${x},512`);
      body = (
        <>
          <path d={ribs.join(' ')} stroke="var(--ink-700)" strokeWidth={3} />
          <path d="M218,316 C236,342 288,342 306,316 L314,352 C288,376 236,376 210,352 Z" fill="var(--ink-700)" stroke="var(--ink-600)" strokeWidth={2.5} strokeLinejoin="round" />
          <path d="M226,334 C244,352 282,352 300,334" fill="none" stroke="var(--ink-600)" strokeWidth={3} />
        </>
      );
      break;
    }
    case 'open':
      body = (
        <>
          <path d="M222,330 L302,330 L274,392 L252,392 Z" fill={paper} fillOpacity={0.92} />
          {collarWings}
          <path d="M206,368 L186,512 M318,368 L340,512" stroke="var(--paper-400)" strokeOpacity={0.6} strokeWidth={14} />
          {acc('cord') ? <path d="M222,340 C226,380 214,420 232,470" fill="none" stroke="var(--ink-600)" strokeWidth={4} strokeLinecap="round" /> : null}
        </>
      );
      break;
    case 'mandarin':
      body = (
        <>
          <path d="M226,326 L226,348 Q262,362 298,348 L298,326 Z" fill={INK.hair} stroke={brass} strokeWidth={2.5} strokeLinejoin="round" />
          <path d="M262,352 Q310,372 336,430" fill="none" stroke={brass} strokeWidth={3} />
          {[
            [293, 370],
            [315, 394],
            [331, 419],
          ].map(([x, y]) => (
            <circle key={x} cx={x} cy={y} r={5.5} fill={brass} />
          ))}
        </>
      );
      break;
  }

  // 電報員、技師的耳機線沿胸前垂下
  return (
    <>
      {body}
      {s.torso !== 'open' && acc('cord') ? (
        <path d="M222,340 C226,384 214,430 232,480" fill="none" stroke="var(--ink-600)" strokeWidth={4} strokeLinecap="round" />
      ) : null}
    </>
  );
}

/* ---------- 背景 ---------- */

function rayPath(n: number, cx: number, cy: number): string {
  const R = 900;
  const da = (2 * Math.PI) / n;
  let d = '';
  for (let i = 0; i < n; i += 2) {
    const a = i * da;
    const b = a + da;
    d += `M${cx},${cy}L${(cx + R * Math.cos(a)).toFixed(1)},${(cy + R * Math.sin(a)).toFixed(1)}L${(cx + R * Math.cos(b)).toFixed(1)},${(cy + R * Math.sin(b)).toFixed(1)}Z`;
  }
  return d;
}

const FRAME_OUTER = 'M38,10 H474 L502,38 V474 L474,502 H38 L10,474 V38 Z';
const FRAME_INNER = 'M44,22 H468 L490,44 V468 L468,490 H44 L22,468 V44 Z';

/** 角落的階梯式 Deco 裝飾 */
const CORNERS = 'M34,34 h22 M34,34 v22 M42,42 h12 M42,42 v12 M478,34 h-22 M478,34 v22 M470,42 h-12 M470,42 v12 M34,478 h22 M34,478 v-22 M42,470 h12 M42,470 v-12 M478,478 h-22 M478,478 v-22 M470,470 h-12 M470,470 v-12';

function renderShapes(shapes: Shape[], mode: 'base' | 'rim' | 'lit', litFill: string): ReactNode {
  return shapes.map((sh, i) => {
    const hasFill = sh.fill !== 'none';
    if (mode === 'lit') {
      if (!hasFill || sh.flat) return null;
      return <path key={i} d={sh.d} fill={litFill} />;
    }
    if (mode === 'rim') {
      if (sh.flat) return null;
      return (
        <path
          key={i}
          d={sh.d}
          fill={hasFill ? 'var(--brass-500)' : 'none'}
          stroke={sh.stroke ? 'var(--brass-500)' : undefined}
          strokeWidth={sh.sw}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    }
    return (
      <path
        key={i}
        d={sh.d}
        fill={hasFill ? (sh.fill ?? INK.head) : 'none'}
        stroke={sh.stroke}
        strokeWidth={sh.sw}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    );
  });
}

export function Portrait(props: { id: string; size?: number; title?: string; dimmed?: boolean }) {
  const { id, size = 96, title, dimmed } = props;
  const uid = useId().replace(/:/g, '');
  const raster = rasterFor(`portrait/${id}`);
  const cls = dimmed ? 'fa-portrait fa-dimmed' : 'fa-portrait';
  if (raster) {
    return <img className={cls} src={raster} width={size} height={size} alt={title ?? ''} draggable={false} />;
  }

  const spec = SPECS[id] ?? NEUTRAL;
  const [bgDeep, bgMid, bgGlow] = BG[spec.bg];
  const u = (n: string) => `${uid}-${n}`;
  const ref = (n: string) => `url(#${u(n)})`;

  // 身體各層（絕對座標）與頭部各層（原點在頭部中心）
  const bodyShapes: Shape[] = [
    { d: torsoD(spec.sl, spec.sr), fill: INK.body },
    { d: NECK_D, fill: INK.head },
  ];
  const headShapes: Shape[] = [
    { d: headD(spec.nose, spec.chin), fill: INK.head },
    ...facialShapes(spec),
    ...hairShapes(spec),
    ...hatShapes(spec),
    ...propShapes(spec),
  ];
  const headT = `translate(${250 + spec.dx} ${208 + spec.dy}) rotate(${spec.tilt}) scale(${spec.hs})`;
  const bodyT = `translate(0 ${spec.sy})`;

  const layers = (mode: 'base' | 'rim' | 'lit') => (
    <>
      <g transform={bodyT}>{renderShapes(bodyShapes, mode, ref('dots'))}</g>
      <g transform={headT}>{renderShapes(headShapes, mode, ref('dots'))}</g>
    </>
  );

  return (
    <svg
      className={cls}
      viewBox="0 0 512 512"
      width={size}
      height={size}
      focusable="false"
      {...(title ? { role: 'img' as const } : { 'aria-hidden': true as const })}
    >
      {title ? <title>{title}</title> : null}
      <defs>
        <clipPath id={u('clip')}>
          <rect width={512} height={512} rx={28} />
        </clipPath>
        {/* 網點：光照側的亮部與背景的網點漸層 */}
        <pattern id={u('dots')} width={8} height={8} patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
          <circle cx={4} cy={4} r={1.9} fill="var(--paper-200)" fillOpacity={0.55} />
        </pattern>
        <pattern id={u('bgdots')} width={12} height={12} patternUnits="userSpaceOnUse" patternTransform="rotate(-20)">
          <circle cx={6} cy={6} r={2.6} fill={bgGlow} fillOpacity={0.6} />
        </pattern>
        <pattern id={u('blinds')} width={512} height={38} patternUnits="userSpaceOnUse" patternTransform="rotate(-16)">
          <rect width={512} height={15} fill="#000" fillOpacity={0.2} />
        </pattern>
        <radialGradient id={u('lit')} cx={110} cy={100} r={380} gradientUnits="userSpaceOnUse">
          <stop offset={0} stopColor="#fff" />
          <stop offset={0.55} stopColor="#777" />
          <stop offset={1} stopColor="#000" />
        </radialGradient>
        <mask id={u('litmask')} maskUnits="userSpaceOnUse" x={0} y={0} width={512} height={512}>
          <rect width={512} height={512} fill={ref('lit')} />
        </mask>
        <linearGradient id={u('fade')} x1={0} y1={0} x2={0} y2={1}>
          <stop offset={0.35} stopColor="#000" />
          <stop offset={1} stopColor="#fff" />
        </linearGradient>
        <mask id={u('fademask')} maskUnits="userSpaceOnUse" x={0} y={0} width={512} height={512}>
          <rect width={512} height={512} fill={ref('fade')} />
        </mask>
        <linearGradient id={u('side')} x1={0} y1={0} x2={1} y2={0}>
          <stop offset={0} stopColor="#fff" />
          <stop offset={0.7} stopColor="#000" />
        </linearGradient>
        <mask id={u('sidemask')} maskUnits="userSpaceOnUse" x={0} y={0} width={512} height={512}>
          <rect width={512} height={512} fill={ref('side')} />
        </mask>
        <radialGradient id={u('glow')} cx={256} cy={210} r={270} gradientUnits="userSpaceOnUse">
          <stop offset={0} stopColor={bgGlow} stopOpacity={0.85} />
          <stop offset={1} stopColor={bgGlow} stopOpacity={0} />
        </radialGradient>
        {/* 紙纖維顆粒 */}
        <filter id={u('grain')} x={0} y={0} width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency={0.85} numOctaves={2} seed={4} />
          <feColorMatrix type="matrix" values="0 0 0 0 0.95  0 0 0 0 0.9  0 0 0 0 0.8  0 0 0 0.4 -0.12" />
        </filter>
      </defs>

      <g clipPath={ref('clip')}>
        {/* 背景：放射紋、光暈、扇形弧、網點漸層、百葉窗投影 */}
        <rect width={512} height={512} fill={bgDeep} />
        <path d={rayPath(spec.rays, 256, spec.rc)} fill={bgMid} />
        <rect width={512} height={512} fill={ref('glow')} />
        {spec.fan ? (
          <g fill="none" stroke={bgGlow} strokeOpacity={0.4} strokeWidth={3}>
            <circle cx={256} cy={spec.rc - 140} r={150} />
            <circle cx={256} cy={spec.rc - 140} r={190} strokeWidth={1.5} />
            <circle cx={256} cy={spec.rc - 140} r={230} />
          </g>
        ) : null}
        <rect width={512} height={512} fill={ref('bgdots')} mask={ref('fademask')} />
        <rect width={512} height={512} fill={ref('blinds')} mask={ref('sidemask')} />

        {/* 人物：邊緣光（往左上偏移的黃銅色複本）→ 本體 → 亮部網點 → 細節 */}
        <g transform="translate(-4 -4)">{layers('rim')}</g>
        {layers('base')}
        <g mask={ref('litmask')}>{layers('lit')}</g>
        <g transform={bodyT}>{torsoDetails(spec)}</g>
        <g transform={headT}>{headDetails(spec)}</g>

        {/* 紙纖維與框線 */}
        <rect width={512} height={512} filter={ref('grain')} opacity={0.6} />
        <path d={FRAME_OUTER} fill="none" stroke="var(--brass-500)" strokeWidth={3} />
        <path d={FRAME_INNER} fill="none" stroke="var(--brass-500)" strokeOpacity={0.7} strokeWidth={1.5} />
        <path d={CORNERS} fill="none" stroke="var(--brass-300)" strokeOpacity={0.8} strokeWidth={2} strokeLinecap="round" />
      </g>
    </svg>
  );
}

/** 人物蓋著時的牛皮紙檔案夾背面（ART §5.1、§7） */
export function FolderBack(props: { size?: number; title?: string }) {
  const { size = 96, title } = props;
  const uid = useId().replace(/:/g, '');
  const u = (n: string) => `${uid}-${n}`;
  const ref = (n: string) => `url(#${u(n)})`;
  const raster = rasterFor('portrait/folder-back');
  if (raster) return <img className="fa-portrait" src={raster} width={size} height={size} alt={title ?? ''} draggable={false} />;

  // 放射線（扇形壓紋）
  const fan: string[] = [];
  for (let i = 0; i <= 12; i++) {
    const a = Math.PI + (i * Math.PI) / 12;
    fan.push(`M256,380L${(256 + 190 * Math.cos(a)).toFixed(1)},${(380 + 190 * Math.sin(a)).toFixed(1)}`);
  }
  return (
    <svg
      className="fa-portrait fa-folder"
      viewBox="0 0 512 512"
      width={size}
      height={size}
      focusable="false"
      {...(title ? { role: 'img' as const } : { 'aria-hidden': true as const })}
    >
      {title ? <title>{title}</title> : null}
      <defs>
        {/* 牛皮紙纖維：拉長的雜訊 */}
        <filter id={u('fiber')} x={0} y={0} width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.015 0.7" numOctaves={3} seed={7} />
          <feColorMatrix type="matrix" values="0 0 0 0 0.35  0 0 0 0 0.25  0 0 0 0 0.12  0 0 0 0.9 -0.32" />
        </filter>
        {/* 印章的粗糙邊 */}
        <filter id={u('rough')} x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency={0.04} numOctaves={2} seed={3} result="warp" />
          <feDisplacementMap in="SourceGraphic" in2="warp" scale={4} xChannelSelector="R" yChannelSelector="G" result="r" />
          <feTurbulence type="fractalNoise" baseFrequency={0.9} numOctaves={1} seed={8} result="speck" />
          <feColorMatrix in="speck" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -20 13.5" result="holes" />
          <feComposite in="r" in2="holes" operator="in" />
        </filter>
        <clipPath id={u('clip')}>
          <rect width={512} height={512} rx={28} />
        </clipPath>
      </defs>
      <g clipPath={ref('clip')}>
        <rect width={512} height={512} fill="var(--ink-800)" />
        {/* 檔案夾本體與標籤頁 */}
        <path d="M40,96 V60 Q40,48 52,48 H198 Q208,48 214,56 L232,96 Z" fill="var(--kraft-600)" />
        <rect x={28} y={92} width={456} height={400} rx={14} fill="var(--kraft-400)" />
        <rect x={28} y={92} width={456} height={400} rx={14} filter={ref('fiber')} opacity={0.7} />
        <path d="M28,92 H484" stroke="var(--paper-200)" strokeOpacity={0.5} strokeWidth={3} />
        {/* Deco 細線框與扇形 */}
        <path d="M52,116 H460 V468 H52 Z" fill="none" stroke="var(--brass-700)" strokeWidth={3} />
        <path d="M64,128 H448 V456 H64 Z" fill="none" stroke="var(--brass-700)" strokeWidth={1.5} />
        <path d={fan.join(' ')} stroke="var(--kraft-600)" strokeWidth={2.5} fill="none" />
        <path d="M66,380 A190,190 0 0 1 446,380" fill="none" stroke="var(--kraft-600)" strokeWidth={2.5} />
        <path d="M110,380 A146,146 0 0 1 402,380" fill="none" stroke="var(--kraft-600)" strokeWidth={2.5} />
        {/* 「機密」印章 */}
        <g transform="rotate(-9 256 286)" filter={ref('rough')} fill="var(--vermilion-600)" stroke="var(--vermilion-600)">
          <rect x={112} y={206} width={288} height={146} rx={8} fill="none" strokeWidth={8} />
          <rect x={124} y={218} width={264} height={122} rx={4} fill="none" strokeWidth={2.5} />
          <text x={256} y={300} textAnchor="middle" fontFamily="var(--font-display)" fontWeight={900} fontSize={84} stroke="none" letterSpacing={14}>
            機密
          </text>
          <text x={256} y={332} textAnchor="middle" fontFamily="var(--font-deco)" fontSize={18} stroke="none" letterSpacing={5}>
            CONFIDENTIAL
          </text>
        </g>
      </g>
    </svg>
  );
}
