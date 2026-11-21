import { useId } from 'react';
import type { ReactNode } from 'react';
import { rasterFor } from './manifest';
import { BG, NEUTRAL_SPEC, PORTRAIT_SPECS } from './portraitSpecs';
import type { Acc, Motif, Spec } from './portraitSpecs';

/**
 * 人物肖像（ART §7）：參數化 SVG，viewBox 512×512。
 * 剪影＋雙色網點、3/4 側面（朝左）、左上單一光源、黃銅邊緣光。
 * 辨識度來自輪廓與道具；背景色調依人物而定，刻意避開陣營色相（青綠、琥珀、梅紫）。
 */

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
    case 'braid':
      // 短髮加一條垂過肩頭的長辮，尾端綁紅繩
      return [
        f('M-52,-50 C-56,-92 -16,-112 22,-108 C68,-102 92,-58 80,-6 C72,-4 68,-30 62,-44 C46,-64 12,-68 -12,-64 C-30,-62 -44,-58 -52,-50 Z'),
        ...Array.from({ length: 9 }, (_, i): Shape => {
          const t = i / 8;
          return f(circ(78 + 20 * t + (i % 2 ? 5 : -3), 4 + 160 * t, 15 - 4 * t));
        }),
        { d: circ(94, 172, 6), fill: 'var(--vermilion-400)' },
      ];
    case 'thin':
      // 頭頂光禿，只剩耳後與腦後一圈稀疏的髮
      return [f('M10,-96 C40,-98 70,-76 82,-30 C88,-6 84,14 74,20 C72,-20 62,-54 34,-72 C22,-80 14,-86 10,-96 Z')];
    case 'finger':
      // 鮑伯頭加指波紋
      return [
        f('M-58,-46 C-62,-100 -8,-118 30,-112 C82,-104 100,-50 92,20 L90,70 C70,82 44,80 26,70 C34,40 30,0 18,-26 C6,-44 -30,-46 -58,-46 Z'),
        { d: 'M-42,-84 C-14,-104 28,-102 56,-82 M-50,-62 C-24,-82 10,-82 34,-66 M70,-60 C84,-30 74,0 84,30 M66,-6 C74,14 66,40 76,58', fill: 'none', stroke: 'var(--brass-300)', sw: 2.5, flat: true },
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
    case 'band':
      // 亮片頭帶加一根高聳的羽飾
      return [
        hat('M30,-72 C40,-112 36,-160 82,-206 C96,-150 84,-104 56,-64 Z', INK.hair),
        line('M42,-72 C54,-116 56,-158 82,-200', 'var(--brass-300)', 2.5),
        hat('M-58,-48 C-30,-74 44,-82 88,-48 L84,-36 C44,-64 -28,-58 -56,-34 Z', 'var(--brass-700)'),
        line('M-50,-50 C-24,-68 40,-72 80,-48', 'var(--brass-300)', 2.5),
        hat(circ(-8, -66, 9), 'var(--vermilion-400)'),
      ];
    case 'sidecap':
      // 船形帽：前高後低、頂上一道帽縫與滾邊
      return [
        hat('M-64,-54 L-50,-104 C-26,-112 -8,-124 6,-142 C32,-128 70,-104 90,-56 C42,-48 -14,-46 -64,-54 Z'),
        line('M6,-142 C4,-110 -8,-80 -20,-52', 'var(--ink-600)', 3),
        line('M-62,-58 C-14,-52 42,-54 90,-60', 'var(--brass-700)', 2.5),
        hat(circ(-42, -84, 8), 'var(--brass-500)'),
      ];
    case 'newsboy':
      // 報童帽：蓬鬆的八片帽身加短帽簷
      return [
        hat('M-62,-54 C-82,-106 -22,-128 38,-124 C98,-118 114,-82 94,-48 C44,-56 -10,-54 -62,-54 Z'),
        line('M38,-124 C28,-98 20,-76 18,-52 M-24,-118 C-30,-92 -34,-72 -34,-54 M82,-102 C72,-84 64,-68 62,-50', 'var(--ink-600)', 3),
        hat(circ(38, -126, 6), 'var(--ink-700)'),
        hat('M-62,-54 C-90,-54 -110,-46 -116,-34 C-92,-36 -70,-38 -54,-42 Z', INK.hair),
      ];
    case 'kerchief':
      // 包頭巾：腦後打結、兩片巾尾，布面有圓點
      return [
        hat('M-56,-50 C-60,-98 -16,-116 24,-112 C72,-106 94,-62 86,-6 C74,-2 68,-30 62,-46 C46,-66 12,-70 -12,-66 C-30,-64 -46,-58 -56,-50 Z', 'var(--ink-700)'),
        hat('M56,-100 L98,-134 L106,-102 Z', 'var(--ink-700)'),
        hat('M56,-100 L90,-72 L102,-88 Z', 'var(--ink-700)'),
        hat(circ(56, -100, 11), 'var(--ink-600)'),
        line('M-48,-62 C-22,-84 20,-92 50,-86', 'var(--brass-300)', 2.5),
        { ...line('M-30,-90 h0.1 M-8,-100 h0.1 M16,-98 h0.1 M-40,-74 h0.1 M-12,-80 h0.1 M12,-84 h0.1 M72,-62 h0.1', 'var(--paper-200)', 6), fill: 'none' },
      ];
    case 'bamboo':
      // 斗笠：寬大的圓錐、放射編紋、繫在下巴的帽繩
      return [
        hat('M-126,-44 C-62,-72 -22,-150 8,-198 C40,-150 86,-72 142,-42 C82,-26 -52,-26 -126,-44 Z', 'var(--kraft-600)'),
        line('M8,-198 L-74,-48 M8,-198 L-28,-40 M8,-198 L28,-38 M8,-198 L100,-46', 'var(--kraft-400)', 2.5),
        line('M-96,-46 C-40,-36 30,-34 112,-44', 'var(--kraft-400)', 2.5),
        line('M-64,-42 C-70,10 -52,56 -34,74', 'var(--ink-600)', 3),
      ];
    case 'bowler':
      // 圓頂禮帽：半球帽身、窄帽簷兩側上捲
      return [
        hat('M-58,-58 C-64,-134 82,-138 84,-58 Z'),
        line('M-30,-98 C-10,-108 30,-108 52,-96', 'var(--ink-600)', 4),
        hat('M-60,-72 L84,-72 L84,-58 L-58,-58 Z', 'var(--brass-700)'),
        hat('M-100,-50 C-60,-72 60,-72 108,-48 C70,-38 -56,-34 -100,-50 Z', INK.hair),
      ];
    case 'opera':
      // 戲冠：小冠、兩根長翎與絨球
      return [
        line('M-14,-118 C-36,-176 -84,-200 -130,-196', 'var(--ink-600)', 6),
        line('M36,-118 C58,-176 104,-198 148,-190', 'var(--ink-600)', 6),
        line('M-122,-190 C-128,-162 -122,-142 -126,-124', 'var(--brass-300)', 2.5),
        hat(circ(-132, -196, 11), 'var(--vermilion-400)'),
        hat(circ(150, -190, 11), 'var(--brass-300)'),
        hat('M-36,-84 L-44,-118 L-14,-108 L10,-134 L36,-108 L66,-118 L58,-84 Z'),
        line('M-36,-84 L58,-84', 'var(--brass-300)', 3),
        hat(circ(10, -104, 9), 'var(--vermilion-400)'),
      ];
    case 'cloche':
      // 鐘形帽：緊貼頭型、帽簷壓到眉上，帽帶別一枚胸針
      return [
        hat('M-62,-28 C-72,-98 -22,-124 30,-120 C86,-114 98,-52 92,-18 C76,-44 20,-52 -22,-48 C-44,-44 -58,-34 -62,-28 Z'),
        line('M-58,-44 C-20,-62 40,-64 90,-44', 'var(--brass-700)', 6),
        hat(circ(-34, -58, 7), 'var(--brass-500)'),
      ];
    case 'postcap':
      // 直筒制帽：平頂、寬帽帶、翼形徽章
      return [
        hat('M-56,-58 L-52,-124 C-20,-134 56,-134 86,-122 L92,-58 Z'),
        hat('M-52,-124 C-20,-138 56,-138 86,-122 C60,-110 -22,-110 -52,-124 Z', 'var(--ink-700)'),
        hat('M-56,-78 L92,-74 L92,-62 L-56,-66 Z', 'var(--brass-700)'),
        hat('M-58,-60 C-88,-58 -106,-46 -110,-36 C-86,-40 -66,-42 -54,-46 Z', INK.hair),
        hat(circ(-4, -98, 10), 'var(--brass-500)'),
        line('M-22,-98 h-12 M14,-98 h12', 'var(--brass-300)', 3),
      ];
    case 'turban':
      // 纏頭巾：層層斜纏、前端一顆寶石與翎羽
      return [
        hat('M-58,-46 C-72,-108 -14,-142 40,-138 C102,-132 112,-70 90,-38 C46,-54 -10,-50 -58,-46 Z', 'var(--ink-700)'),
        line('M-52,-66 C-12,-92 44,-96 94,-66 M-56,-52 C-14,-76 44,-80 98,-54 M-30,-110 C0,-120 40,-116 70,-96', 'var(--brass-700)', 4),
        line('M-28,-96 C-30,-120 -20,-140 -8,-158', 'var(--brass-300)', 3),
        hat(circ(-28, -88, 9), 'var(--brass-500)'),
      ];
    case 'boater':
      // 硬草帽：平頂圓筒、寬平帽簷、紅白帽帶
      return [
        hat('M-48,-60 L-46,-106 C-20,-114 50,-114 72,-106 L74,-60 Z', 'var(--kraft-600)'),
        hat('M-46,-106 C-20,-118 50,-118 72,-106 C50,-98 -20,-98 -46,-106 Z', 'var(--kraft-400)'),
        hat('M-48,-76 L74,-74 L74,-60 L-48,-62 Z', 'var(--vermilion-600)'),
        line('M-48,-69 L74,-67', 'var(--paper-200)', 3),
        hat('M-110,-54 C-60,-68 60,-70 114,-52 C70,-40 -60,-38 -110,-54 Z', 'var(--kraft-600)'),
      ];
  }
}

function facialShapes(s: Spec): Shape[] {
  const fill = s.grey ? 'var(--ink-400)' : INK.hair;
  const f = (d: string): Shape => ({ d, fill });
  if (s.facial === 'mustache') return [f('M-52,26 C-44,16 -22,20 -16,30 C-30,34 -42,38 -52,26 Z')];
  // 翹鬍：八字鬍加上翹的鬍尖
  if (s.facial === 'handlebar')
    return [f('M-52,26 C-44,16 -22,20 -16,30 C-30,34 -42,38 -52,26 Z'), f('M-52,26 C-60,24 -66,16 -64,6 C-60,12 -54,14 -50,16 Z')];
  if (s.facial === 'pencil') return [f('M-52,27 C-40,22 -24,24 -14,29 L-16,32 C-26,30 -40,29 -52,31 Z')];
  if (s.facial === 'goatee') return [f('M-47,52 C-58,78 -44,98 -16,100 C-10,86 -18,64 -47,52 Z')];
  // 鬍渣：下巴一圈較淡的陰影
  if (s.facial === 'stubble')
    return [{ d: 'M-47,38 C-40,70 -22,92 18,92 C46,88 60,72 60,60 C40,76 10,82 -14,76 C-30,68 -42,54 -47,38 Z', fill: 'var(--ink-600)' }];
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
  if (s.acc.includes('cigar')) {
    out.push({ d: 'M-50,42 L-102,52', fill: 'none', stroke: 'var(--kraft-600)', sw: 8, flat: true });
    out.push({ d: circ(-104, 52, 5), fill: 'var(--vermilion-400)', flat: true });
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
      {s.glasses === 'pince' ? (
        <g fill="none" strokeLinecap="round">
          <circle cx={-28} cy={-10} r={11} {...lens} />
          <circle cx={10} cy={-12} r={10} {...lens} />
          <path d="M-17,-13 Q-8,-20 0,-14" stroke="var(--brass-300)" strokeWidth={3} />
          <path d="M18,-6 C40,0 44,36 26,54" stroke="var(--brass-300)" strokeWidth={2.5} />
        </g>
      ) : null}
      {s.glasses === 'monocle' ? (
        <g fill="none" strokeLinecap="round">
          <circle cx={-30} cy={-10} r={17} {...lens} />
          <path d="M-14,2 C2,40 8,90 -4,130" stroke="var(--brass-300)" strokeWidth={2.5} />
        </g>
      ) : null}
      {s.glasses === 'dark' ? (
        <g fill="none" strokeLinecap="round">
          <circle cx={-30} cy={-10} r={15} fill="var(--brass-700)" fillOpacity={0.95} stroke="var(--brass-300)" strokeWidth={4} />
          <circle cx={14} cy={-12} r={12} fill="var(--brass-700)" fillOpacity={0.95} stroke="var(--brass-300)" strokeWidth={4} />
          <path d="M-15,-12 Q-8,-16 2,-13 M26,-12 L62,-6" stroke="var(--brass-300)" strokeWidth={3.5} />
          <path d="M-40,-18 L-33,-23" stroke="var(--paper-100)" strokeWidth={2.5} />
        </g>
      ) : null}
      {s.acc.includes('mask') ? (
        <g>
          <path
            d="M-56,-26 C-40,-36 -14,-28 -2,-24 C10,-28 40,-36 64,-20 L58,2 C36,-8 14,-6 2,0 C-10,-6 -32,-6 -52,6 Z M-42,-12 a12,6 -8 1,0 24,-3 a12,6 -8 1,0 -24,3 Z M10,-14 a10,6 -8 1,0 20,-3 a10,6 -8 1,0 -20,3 Z"
            fill="var(--ink-950)"
            fillRule="evenodd"
            stroke="var(--brass-300)"
            strokeWidth={2}
            strokeLinejoin="round"
          />
          <path d="M-38,-11 L-26,-13" stroke="var(--paper-200)" strokeOpacity={0.85} strokeWidth={3} strokeLinecap="round" />
        </g>
      ) : null}
      {s.acc.includes('paint') ? (
        <g fill="none" stroke="var(--vermilion-600)" strokeLinecap="round">
          <path d="M-50,-26 C-34,-38 -8,-34 8,-18" strokeWidth={7} />
          <path d="M-46,8 C-32,-2 -16,8 -12,22" strokeWidth={5} />
          <path d="M-34,-50 L-28,-38" strokeWidth={5} />
        </g>
      ) : null}
      {s.acc.includes('scar') ? (
        <path d="M-24,10 L-4,52 M-24,20 l-7,2 M-19,30 l-7,2 M-14,40 l-7,2" fill="none" stroke="var(--paper-200)" strokeOpacity={0.85} strokeWidth={3} strokeLinecap="round" />
      ) : null}
      {s.acc.includes('cigar') ? (
        <path d="M-108,44 C-118,26 -98,18 -110,0" fill="none" stroke="var(--paper-200)" strokeOpacity={0.45} strokeWidth={3} strokeLinecap="round" />
      ) : null}
      {s.acc.includes('brush') ? (
        <g strokeLinecap="round">
          <path d="M30,-40 L56,14" stroke="var(--brass-300)" strokeWidth={4} />
          <path d="M52,6 L58,18" stroke="var(--vermilion-400)" strokeWidth={7} />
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
    case 'tux':
      // 燕尾禮服：硬襯衫前襟、緞面尖領、三顆襯衫釦
      body = (
        <>
          <path d="M238,330 L286,330 L284,512 L240,512 Z" fill={paper} fillOpacity={0.95} />
          {collarWings}
          <path d="M218,334 L244,424 L214,474 L190,404 Z" fill="var(--ink-700)" stroke={brass} strokeWidth={2.5} strokeLinejoin="round" />
          <path d="M306,334 L280,424 L310,474 L334,404 Z" fill="var(--ink-700)" stroke={brass} strokeWidth={2.5} strokeLinejoin="round" />
          {[380, 412, 444].map((y) => (
            <circle key={y} cx={262} cy={y} r={4.5} fill={brass} />
          ))}
          {acc('bowtie') ? bowtie : null}
        </>
      );
      break;
    case 'tunic':
      // 立領制服：兩個貼袋與一排銅釦
      body = (
        <>
          <path d="M222,336 L224,300 L302,302 L304,338 Z" fill={INK.hair} stroke={brass} strokeWidth={2.5} strokeLinejoin="round" />
          <path d="M246,338 L262,352 L278,338" fill="none" stroke={paper} strokeWidth={3} strokeLinejoin="round" />
          <path d="M262,352 V512" stroke="var(--ink-600)" strokeWidth={3} />
          {[376, 410, 444, 478].map((y) => (
            <circle key={y} cx={262} cy={y} r={5.5} fill={brass} />
          ))}
          <path d="M194,416 h48 v44 h-48 z M282,416 h48 v44 h-48 z" fill="none" stroke={brass} strokeWidth={2.5} strokeLinejoin="round" />
          <path d="M194,426 h48 M282,426 h48" stroke="var(--ink-600)" strokeWidth={3} />
        </>
      );
      break;
    case 'jacket':
      // 工作夾克：寬翻領、拉鍊、斜口袋
      body = (
        <>
          <path d="M240,334 L284,334 L280,396 L244,396 Z" fill={paper} fillOpacity={0.9} />
          {collarWings}
          <path d="M222,330 L194,368 L238,398 Z" fill={INK.hair} stroke={brass} strokeWidth={2.5} strokeLinejoin="round" />
          <path d="M302,330 L330,368 L286,398 Z" fill={INK.hair} stroke={brass} strokeWidth={2.5} strokeLinejoin="round" />
          <path d="M262,396 V512" stroke="var(--brass-700)" strokeWidth={4} strokeDasharray="4 5" />
          <path d="M196,436 L240,446 M328,436 L284,446" stroke="var(--ink-600)" strokeWidth={5} strokeLinecap="round" />
        </>
      );
      break;
    case 'qipao':
      // 旗袍：高立領、斜襟盤扣、胸前繡花
      body = (
        <>
          <path d="M224,320 L224,350 Q262,366 300,350 L300,320 Z" fill={INK.hair} stroke={brass} strokeWidth={2.5} strokeLinejoin="round" />
          <path d="M262,360 C294,366 322,386 336,424" fill="none" stroke={paper} strokeOpacity={0.8} strokeWidth={3.5} strokeLinecap="round" />
          {[
            [286, 372],
            [308, 388],
            [326, 408],
          ].map(([x, y]) => (
            <circle key={x} cx={x} cy={y} r={5} fill={brass} />
          ))}
          <g fill="none" stroke={brass} strokeWidth={2.5} strokeLinecap="round">
            <circle cx={214} cy={420} r={9} />
            <circle cx={214} cy={420} r={3.5} />
            <path d="M200,440 C206,432 212,436 214,446 M226,440 C220,432 216,436 214,446" />
          </g>
        </>
      );
      break;
    case 'overall':
      // 吊帶工作裙：胸袋裡插著幾枚鉛字
      body = (
        <>
          {collarWings}
          <path d="M220,372 L304,372 L312,512 L212,512 Z" fill="var(--ink-700)" stroke={brass} strokeWidth={2.5} strokeLinejoin="round" />
          <path d="M232,336 L230,376 M294,336 L296,376" stroke="var(--ink-700)" strokeWidth={13} />
          <rect x={223} y={366} width={14} height={14} rx={2} fill={brass} />
          <rect x={287} y={366} width={14} height={14} rx={2} fill={brass} />
          {Array.from({ length: 6 }, (_, i) => (
            <rect key={i} x={242 + 7.5 * i} y={410} width={5} height={28} fill={paper} fillOpacity={0.9} />
          ))}
          <path d="M238,430 h48 v40 h-48 z" fill="var(--ink-700)" stroke={brass} strokeWidth={2.5} />
        </>
      );
      break;
    case 'labcoat':
      // 藥房白袍：寬大的白色前襟，胸口一只口袋
      body = (
        <>
          <path d="M240,332 L284,332 L262,372 Z" fill="var(--ink-800)" />
          <path d="M222,330 L262,376 L262,512 L194,512 L188,404 Z" fill={paper} fillOpacity={0.93} />
          <path d="M302,330 L262,376 L262,512 L330,512 L336,404 Z" fill={paper} fillOpacity={0.93} />
          <path d="M262,376 V512 M222,330 L246,348 L262,376 M302,330 L278,348 L262,376" fill="none" stroke="var(--paper-400)" strokeWidth={3} strokeLinejoin="round" />
          {[414, 450, 486].map((y) => (
            <circle key={y} cx={252} cy={y} r={4} fill="var(--paper-400)" />
          ))}
          <path d="M288,424 h34 v40 h-34 z" fill="none" stroke="var(--paper-400)" strokeWidth={3} />
        </>
      );
      break;
    case 'raincape': {
      // 稻草蓑衣：兩層鋸齒下擺與一排排草紋
      const zig = (x0: number, x1: number, y: number, n: number, amp: number) =>
        Array.from({ length: n + 1 }, (_, i) => `L${(x0 + ((x1 - x0) * i) / n).toFixed(1)},${y + (i % 2 ? amp : 0)}`).join(' ');
      const straw: string[] = [];
      for (let x = 96; x <= 428; x += 12) {
        const d = Math.abs(x - 262);
        straw.push(`M${x},${(345 + 0.0035 * d * d).toFixed(1)} L${x},464`);
      }
      body = (
        <>
          <path d="M84,456 H440 L452,512 H72 Z" fill="var(--kraft-600)" stroke="var(--ink-900)" strokeWidth={2.5} strokeLinejoin="round" />
          <path d={`M92,436 C100,380 166,350 226,340 L298,340 C358,350 424,380 432,436 ${zig(432, 92, 470, 18, 16)} Z`} fill="var(--kraft-600)" stroke="var(--ink-900)" strokeWidth={2.5} strokeLinejoin="round" />
          <path d={straw.join(' ')} stroke="var(--kraft-400)" strokeOpacity={0.7} strokeWidth={3} />
          <path d="M226,340 C240,368 284,368 298,340" fill="none" stroke={brass} strokeWidth={4} strokeLinecap="round" />
        </>
      );
      break;
    }
    case 'barber': {
      // 理髮圍布：紅白直條紋，從頸下罩到兩肩
      const top = (x: number) => (x < 222 ? 334 + (222 - x) * 0.94 : x > 302 ? 334 + (x - 302) * 0.94 : 334);
      const stripes: string[] = [];
      for (let x0 = 112; x0 < 412; x0 += 26) {
        const x1 = Math.min(x0 + 13, 412);
        stripes.push(`M${x0},${top(x0).toFixed(1)} L${x1},${top(x1).toFixed(1)} L${x1},512 L${x0},512 Z`);
      }
      body = (
        <>
          <path d="M222,334 L112,438 L112,512 L412,512 L412,438 L302,334 Z" fill={paper} fillOpacity={0.92} />
          <path d={stripes.join(' ')} fill="var(--vermilion-600)" fillOpacity={0.88} />
          <path d="M222,334 L112,438 L112,512 M302,334 L412,438 L412,512" fill="none" stroke={brass} strokeWidth={2.5} />
          <path d="M222,332 Q262,356 302,332 L304,346 Q262,372 220,346 Z" fill="var(--ink-800)" stroke={brass} strokeWidth={2} strokeLinejoin="round" />
        </>
      );
      break;
    }
    case 'smock':
      // 畫師罩衫：外翻寬領、貼袋、沾滿顏料點
      body = (
        <>
          <path d="M212,330 C226,368 298,368 312,330 L298,326 C284,352 240,352 226,326 Z" fill={paper} fillOpacity={0.9} />
          <path d="M262,362 L248,384 M262,362 L276,384" stroke="var(--paper-400)" strokeWidth={3} strokeLinecap="round" />
          <path d="M196,440 h50 v44 h-50 z" fill="none" stroke={brass} strokeWidth={2.5} />
          {[
            [214, 462, 'var(--vermilion-400)', 7],
            [232, 450, 'var(--brass-300)', 5],
            [182, 420, 'var(--brass-300)', 6],
            [330, 470, 'var(--ok-500)', 6],
            [352, 430, 'var(--paper-200)', 5],
            [304, 488, 'var(--vermilion-400)', 5],
          ].map(([x, y, c, r]) => (
            <circle key={`${x}-${y}`} cx={x as number} cy={y as number} r={r as number} fill={c as string} />
          ))}
        </>
      );
      break;
    case 'furcoat': {
      // 皮草領大衣：兩圈蓬鬆的毛領罩住肩頸
      const tufts = (rx: number, ry: number) =>
        Array.from({ length: 13 }, (_, i) => {
          const a = Math.PI * (0.08 + (0.84 * i) / 12);
          return [262 - Math.cos(a) * rx, 340 + Math.sin(a) * ry] as const;
        });
      body = (
        <>
          <path d="M236,340 L262,436 L288,340" fill={INK.hair} />
          <path d="M248,338 L276,338 L262,378 Z" fill={paper} fillOpacity={0.9} />
          {tufts(118, 92).map(([x, y], i) => (
            <circle key={`a${i}`} cx={x} cy={y} r={20} fill="var(--ink-700)" stroke={brass} strokeOpacity={0.7} strokeWidth={2} />
          ))}
          {tufts(88, 62).map(([x, y], i) => (
            <circle key={`b${i}`} cx={x} cy={y} r={17} fill="var(--ink-800)" stroke={brass} strokeOpacity={0.6} strokeWidth={2} />
          ))}
        </>
      );
      break;
    }
    case 'frock':
      // 殮房黑禮服：硬挺白領、黑領巾、細長翻領
      body = (
        <>
          <path d="M238,334 L286,334 L276,412 L248,412 Z" fill={paper} fillOpacity={0.95} />
          <path d="M226,330 L246,338 L238,356 L222,344 Z M298,330 L278,338 L286,356 L302,344 Z" fill={paper} />
          <path d="M248,346 L276,346 L282,396 L262,412 L242,396 Z" fill="var(--ink-950)" stroke={brass} strokeWidth={2} strokeLinejoin="round" />
          <path d="M224,334 L262,512 M300,334 L262,512" fill="none" stroke={brass} strokeWidth={3} strokeLinejoin="round" />
        </>
      );
      break;
    case 'cloud':
      // 雲肩：四合如意的繡花披肩，下緣掛流蘇
      body = (
        <>
          <path d="M154,380 C150,342 200,330 226,332 L298,332 C324,330 374,342 370,380 C372,424 330,442 262,458 C194,442 152,424 154,380 Z" fill="var(--ink-700)" stroke={brass} strokeWidth={3} strokeLinejoin="round" />
          <path d="M172,384 C186,408 214,412 232,396 M292,396 C310,412 338,408 352,384 M226,430 C244,448 280,448 298,430 M226,332 Q262,372 298,332" fill="none" stroke="var(--brass-700)" strokeWidth={3} strokeLinecap="round" />
          <path d="M164,426 V450 M262,462 V490 M360,426 V450" stroke="var(--vermilion-400)" strokeWidth={3} />
          {[
            [164, 454],
            [262, 494],
            [360, 454],
          ].map(([x, y]) => (
            <circle key={x} cx={x} cy={y} r={6} fill="var(--vermilion-400)" />
          ))}
          {[
            [196, 372],
            [328, 372],
            [262, 414],
          ].map(([x, y]) => (
            <circle key={x} cx={x} cy={y} r={6} fill="none" stroke={brass} strokeWidth={2.5} />
          ))}
        </>
      );
      break;
    case 'sash':
      // 敞胸背心加紅色寬腰帶
      body = (
        <>
          <path d="M226,330 L298,330 L336,430 L262,476 L188,430 Z" fill="var(--ink-800)" />
          <path d="M214,330 L184,420 L196,512 L232,512 L240,440 Z M310,330 L340,420 L328,512 L292,512 L284,440 Z" fill={INK.hair} stroke={brass} strokeWidth={2.5} strokeLinejoin="round" />
          <path d="M92,470 H432 V512 H92 Z" fill="var(--vermilion-600)" />
          <path d="M92,482 H432 M92,496 H432" stroke="var(--ink-900)" strokeOpacity={0.45} strokeWidth={3} />
        </>
      );
      break;
  }

  // 其他道具：畫在身體之上
  const extras = (
    <>
      {acc('ribbons') ? (
        <g>
          {[
            [290, 380, 'var(--vermilion-600)'],
            [310, 380, 'var(--brass-500)'],
            [330, 380, 'var(--ok-500)'],
            [290, 392, 'var(--paper-200)'],
            [310, 392, 'var(--vermilion-600)'],
            [330, 392, 'var(--brass-500)'],
          ].map(([x, y, c]) => (
            <rect key={`${x}-${y}`} x={x as number} y={y as number} width={17} height={9} fill={c as string} />
          ))}
        </g>
      ) : null}
      {acc('sambrowne') ? (
        <g>
          <path d="M206,340 L318,484" stroke="var(--kraft-600)" strokeWidth={15} />
          <path d="M200,344 L312,488 M212,336 L324,480" stroke={brass} strokeWidth={2} />
          <rect x={252} y={400} width={20} height={16} rx={2} fill="none" stroke="var(--brass-300)" strokeWidth={3} transform="rotate(52 262 408)" />
        </g>
      ) : null}
      {acc('whistle') ? (
        <g>
          <path d="M232,336 C216,380 230,424 252,442" fill="none" stroke={paper} strokeWidth={3} strokeLinecap="round" />
          <rect x={246} y={438} width={24} height={12} rx={5} fill="var(--brass-300)" />
          <circle cx={258} cy={444} r={3} fill="var(--ink-900)" />
        </g>
      ) : null}
      {acc('camera') ? (
        <g>
          <path d="M232,336 L236,432 M292,336 L288,432" stroke="var(--ink-600)" strokeWidth={6} strokeLinecap="round" />
          <rect x={216} y={430} width={92} height={58} rx={5} fill="var(--ink-700)" stroke={brass} strokeWidth={3} />
          <path d="M216,436 q0,-6 6,-6 h80 q6,0 6,6 v8 h-92 z" fill="var(--brass-700)" />
          <circle cx={262} cy={466} r={20} fill="var(--ink-950)" stroke="var(--brass-300)" strokeWidth={4} />
          <circle cx={262} cy={466} r={10} fill="none" stroke="var(--brass-500)" strokeWidth={2.5} />
          <path d="M254,458 L259,461" stroke="var(--paper-100)" strokeWidth={3} strokeLinecap="round" />
          <ellipse cx={292} cy={424} rx={8} ry={6} fill="var(--paper-200)" />
          <rect x={226} y={420} width={16} height={10} rx={2} fill="var(--ink-600)" />
        </g>
      ) : null}
      {acc('abacus') ? (
        <g>
          <rect x={214} y={430} width={96} height={66} rx={3} fill="var(--ink-800)" stroke={brass} strokeWidth={3} />
          <path d="M214,452 H310" stroke={brass} strokeWidth={2.5} />
          {Array.from({ length: 7 }, (_, i) => {
            const x = 228 + 13 * i;
            const up = 1 + ((i * 5) % 2);
            return (
              <g key={i}>
                <path d={`M${x},432 V494`} stroke="var(--ink-600)" strokeWidth={2} />
                {Array.from({ length: up }, (_, j) => (
                  <ellipse key={`u${j}`} cx={x} cy={445 - 8 * j} rx={5.5} ry={3.6} fill="var(--brass-300)" />
                ))}
                {Array.from({ length: 4 - (i % 2) }, (_, j) => (
                  <ellipse key={`d${j}`} cx={x} cy={460 + 9 * j + (i % 2) * 8} rx={5.5} ry={3.6} fill="var(--brass-300)" />
                ))}
              </g>
            );
          })}
        </g>
      ) : null}
      {acc('cards') ? (
        <g>
          {[-22, 0, 22].map((a) => (
            <g key={a} transform={`rotate(${a} 334 504)`}>
              <rect x={316} y={446} width={36} height={56} rx={3} fill="var(--paper-100)" stroke="var(--ink-600)" strokeWidth={2} />
              <path d="M334,462 l7,9 l-7,9 l-7,-9 Z" fill="var(--vermilion-600)" />
            </g>
          ))}
        </g>
      ) : null}
      {acc('vial') ? (
        <g>
          <path d="M296,404 h14 v6 l5,8 v20 h-24 v-20 l5,-8 Z" fill="var(--brass-700)" stroke="var(--brass-300)" strokeWidth={2.5} strokeLinejoin="round" />
          <rect x={298} y={396} width={10} height={9} rx={2} fill="var(--paper-400)" />
        </g>
      ) : null}
      {acc('scent') ? (
        <g>
          <path d="M240,338 L262,414 L284,338" fill="none" stroke={brass} strokeWidth={2.5} strokeLinejoin="round" />
          <path d="M251,426 h22 v24 q0,6 -6,6 h-10 q-6,0 -6,-6 Z" fill="var(--brass-700)" stroke="var(--brass-300)" strokeWidth={2.5} strokeLinejoin="round" />
          <rect x={256} y={414} width={12} height={12} rx={2} fill="var(--brass-300)" />
          <circle cx={280} cy={422} r={7} fill="var(--vermilion-400)" />
          <path d="M268,420 h6" stroke="var(--brass-300)" strokeWidth={2.5} />
        </g>
      ) : null}
      {acc('scissors') ? (
        <g fill="none" strokeLinecap="round">
          <path d="M318,388 L342,452 M342,388 L318,452" stroke="var(--ink-800)" strokeWidth={5} />
          <circle cx={342} cy={460} r={8} stroke="var(--ink-800)" strokeWidth={4} />
          <circle cx={318} cy={460} r={8} stroke="var(--ink-800)" strokeWidth={4} />
          <circle cx={330} cy={420} r={3.5} fill="var(--brass-500)" stroke="none" />
        </g>
      ) : null}
      {acc('watch') ? (
        <g>
          <path d="M230,416 C236,438 262,446 284,430" fill="none" stroke="var(--brass-300)" strokeWidth={3} />
          <circle cx={286} cy={430} r={10} fill="var(--brass-500)" stroke="var(--brass-300)" strokeWidth={2.5} />
          <path d="M286,424 V430 L291,432" fill="none" stroke="var(--ink-900)" strokeWidth={2} strokeLinecap="round" />
        </g>
      ) : null}
      {acc('envelope') ? (
        <g>
          <rect x={228} y={308} width={24} height={16} rx={1.5} fill="var(--paper-100)" />
          <path d="M228,308 L240,318 L252,308" fill="none" stroke="var(--ink-800)" strokeWidth={2} />
        </g>
      ) : null}
      {acc('palette') ? (
        <g>
          <path d="M300,424 C340,396 392,410 394,448 C396,488 344,500 318,482 C300,468 332,458 320,446 C308,438 298,432 300,424 Z" fill="var(--kraft-400)" stroke="var(--kraft-600)" strokeWidth={3} strokeLinejoin="round" />
          <circle cx={368} cy={468} r={6} fill="var(--ink-900)" />
          {[
            [336, 420, 'var(--vermilion-400)'],
            [358, 424, 'var(--brass-300)'],
            [378, 438, 'var(--ok-500)'],
            [380, 458, 'var(--paper-100)'],
          ].map(([x, y, c]) => (
            <circle key={`${x}-${y}`} cx={x as number} cy={y as number} r={8} fill={c as string} />
          ))}
        </g>
      ) : null}
      {acc('towel') ? (
        <g>
          <path d="M210,340 C238,370 286,370 314,340" fill="none" stroke="var(--paper-100)" strokeWidth={16} strokeLinecap="round" />
          <path d="M206,346 C194,396 200,446 190,494 L228,498 C234,446 232,402 246,354 Z" fill="var(--paper-100)" stroke="var(--paper-400)" strokeWidth={2} strokeLinejoin="round" />
          <path d="M192,470 L230,474 M190,484 L229,488" stroke="var(--vermilion-600)" strokeWidth={4} />
        </g>
      ) : null}
      {acc('gem') ? (
        <g>
          <path d="M232,338 C240,382 284,382 292,338" fill="none" stroke="var(--paper-400)" strokeWidth={2.5} />
          <path d="M262,376 L277,391 L262,412 L247,391 Z" fill="var(--paper-50)" stroke="var(--brass-300)" strokeWidth={2.5} strokeLinejoin="round" />
          <path d="M247,391 H277 M262,376 L255,391 L262,412 M262,376 L269,391 L262,412" fill="none" stroke="var(--paper-400)" strokeWidth={1.5} />
        </g>
      ) : null}
      {acc('lily') ? (
        <g>
          <path d="M230,430 L236,462" stroke="var(--ok-500)" strokeWidth={3.5} strokeLinecap="round" />
          {[0, 72, 144, 216, 288].map((a) => (
            <ellipse key={a} cx={228 + 9 * Math.cos((a * Math.PI) / 180)} cy={424 + 9 * Math.sin((a * Math.PI) / 180)} rx={7} ry={4.5} fill="var(--paper-50)" transform={`rotate(${a} ${228 + 9 * Math.cos((a * Math.PI) / 180)} ${424 + 9 * Math.sin((a * Math.PI) / 180)})`} />
          ))}
          <circle cx={228} cy={424} r={3.5} fill="var(--brass-300)" />
        </g>
      ) : null}
      {acc('snake') ? (
        <g>
          <path d="M176,372 C150,420 238,438 262,396 C282,360 338,372 346,336 C350,316 332,302 320,308" fill="none" stroke="var(--brass-700)" strokeWidth={17} strokeLinecap="round" />
          <path d="M176,372 C150,420 238,438 262,396 C282,360 338,372 346,336 C350,316 332,302 320,308" fill="none" stroke="var(--brass-300)" strokeWidth={4} strokeLinecap="round" strokeDasharray="1 16" />
          <ellipse cx={314} cy={306} rx={15} ry={10} transform="rotate(-28 314 306)" fill="var(--brass-700)" />
          <circle cx={310} cy={302} r={2.6} fill="var(--paper-50)" />
          <path d="M300,308 l-18,-2 m10,0 l-8,-8 m8,8 l-8,8" fill="none" stroke="var(--vermilion-400)" strokeWidth={2.5} strokeLinecap="round" />
        </g>
      ) : null}
      {acc('dove') ? (
        <g fill="var(--paper-100)" stroke="var(--paper-400)" strokeWidth={1.5} strokeLinejoin="round">
          <ellipse cx={356} cy={334} rx={26} ry={15} transform="rotate(-8 356 334)" />
          <circle cx={332} cy={318} r={10} />
          <path d="M376,336 L410,350 L382,350 Z" />
          <path d="M346,334 C358,320 376,324 384,334 C370,342 356,342 346,334 Z" fill="var(--paper-200)" />
          <path d="M323,318 L312,321 L323,324 Z" fill="var(--vermilion-400)" stroke="none" />
          <circle cx={330} cy={316} r={2} fill="var(--ink-900)" stroke="none" />
        </g>
      ) : null}
      {acc('stole') ? (
        <g fill="var(--paper-200)" stroke="var(--paper-400)" strokeWidth={1.5}>
          <path d="M96,428 C112,384 172,348 226,336 L298,336 C352,348 412,384 428,428 C384,402 340,392 320,400 L324,490 L294,490 L290,410 L234,410 L230,490 L200,490 L204,400 C184,392 140,402 96,428 Z" />
          {(() => {
            // 沿肩線與前襟垂片排出一圈大小不一的毛簇，邊緣呈蓬鬆的波浪
            const pts: Array<[number, number, number]> = [];
            for (let i = 0; i <= 13; i++) {
              const t = i / 13;
              const x = 92 + 136 * t;
              const y = 430 - 96 * Math.pow(t, 0.8);
              const r = 9 + 3 * Math.sin(i * 2.1);
              pts.push([x, y, r], [524 - x, y, r]);
            }
            for (let i = 0; i <= 7; i++) {
              const y = 404 + 12 * i;
              const r = 8 + 2.5 * Math.sin(i * 1.7);
              pts.push([203, y, r], [321, y, r]);
            }
            pts.push([215, 492, 9], [309, 492, 9], [243, 408, 8], [281, 408, 8]);
            return pts.map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} />);
          })()}
        </g>
      ) : null}
    </>
  );

  // 電報員、技師的耳機線沿胸前垂下
  return (
    <>
      {body}
      {s.torso !== 'open' && acc('cord') ? (
        <path d="M222,340 C226,384 214,430 232,480" fill="none" stroke="var(--ink-600)" strokeWidth={4} strokeLinecap="round" />
      ) : null}
      {extras}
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

/** 背景的額外 Deco 圖樣（疊在放射紋上，線色取背景亮色） */
function motifLayer(m: Motif, glow: string): ReactNode {
  const props = { fill: 'none', stroke: glow, strokeOpacity: 0.32, strokeWidth: 2.5, strokeLinecap: 'round' } as const;
  switch (m) {
    case 'none':
      return null;
    case 'chevron': {
      let d = '';
      for (let y = 20; y <= 330; y += 34) d += `M0,${y} L256,${y + 72} L512,${y}`;
      return <path d={d} {...props} />;
    }
    case 'lattice': {
      let d = '';
      for (let k = -512; k <= 1024; k += 56) d += `M${k},0 L${k + 512},512 M${k},512 L${k + 512},0`;
      return <path d={d} {...props} strokeWidth={2} />;
    }
    case 'pin': {
      let d = '';
      for (let x = 14; x < 512; x += 26) d += `M${x},0 V512`;
      return <path d={d} {...props} strokeWidth={3} />;
    }
    case 'steps': {
      // 三層階梯拱門
      return (
        <g {...props}>
          {[
            [34, 70, 96],
            [76, 112, 74],
            [118, 154, 52],
          ].map(([a, top, r]) => (
            <path key={a} d={`M${a},512 V${top! + r!} A${r},${r} 0 0 1 ${a! + r!},${top} H${512 - a! - r!} A${r},${r} 0 0 1 ${512 - a!},${top! + r!} V512`} />
          ))}
        </g>
      );
    }
  }
}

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

  const spec = PORTRAIT_SPECS[id] ?? NEUTRAL_SPEC;
  const [bgDeep, bgMid, bgGlow] = BG[spec.bg];
  const u = (n: string) => `${uid}-${n}`;
  const ref = (n: string) => `url(#${u(n)})`;

  // 身體各層（絕對座標）與頭部各層（原點在頭部中心）
  const bodyShapes: Shape[] = [
    ...(spec.acc.includes('cape')
      ? [
          // 魔術師的立領披風：兩側高高豎起、向外張開，紅色內裡
          { d: 'M186,258 L236,336 L170,350 C116,372 60,440 20,512 L504,512 C464,440 408,372 354,350 L292,336 L338,258 L300,316 L262,342 L224,316 Z', fill: 'var(--vermilion-600)' },
        ]
      : []),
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
        {motifLayer(spec.motif, bgGlow)}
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
