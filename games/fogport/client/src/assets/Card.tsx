import { useId } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { ACTION_TIMING, CONTENT_TEXT, cardDef, isCardToken } from '@fogport/content';
import type { ActionId, Dir, IntelClass, Marker, Mode, RulesetKey } from '@fogport/content';
import type { Locale } from '@platform/ui-kit';
import { ICON_SHAPES } from './icons';
import type { IconName } from './icons';
import { classShape } from './marks';
import { rasterFor } from './manifest';

/** 卡面比例 63:88（ART §6） */
export type CardSize = 'sm' | 'md' | 'lg';

/** 各尺寸的寬（px），高 = 寬 × 88 / 63 */
export const CARD_WIDTH: Record<CardSize, number> = { sm: 56, md: 96, lg: 160 };

const W = 630;
const H = 880;

/** 圖示（嵌入其他 svg，用 24 格座標） */
function IconAt(p: { name: IconName; x: number; y: number; size: number; color: string; sw?: number }) {
  return (
    <svg
      x={p.x}
      y={p.y}
      width={p.size}
      height={p.size}
      viewBox="0 0 24 24"
      overflow="visible"
      fill="none"
      stroke={p.color}
      strokeWidth={p.sw ?? 2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {ICON_SHAPES[p.name]}
    </svg>
  );
}

function ShapeAt(p: { cls: IntelClass; x: number; y: number; size: number }) {
  return (
    <svg x={p.x} y={p.y} width={p.size} height={p.size} viewBox="0 0 24 24" overflow="visible">
      {classShape(p.cls, 'onBand')}
    </svg>
  );
}

/* ---------- 文字量測與折行 ---------- */

const CJK = /[⺀-鿿＀-￯　-〿]/;
const NO_LINE_START = new Set(['，', '。', '；', '：', '、', '）', '」', '』', '！', '？', ',', '.', ';', ':', '!', '?', ')']);

function charEm(ch: string): number {
  if (CJK.test(ch)) return 1;
  if (ch === ' ') return 0.3;
  if (/[A-Z]/.test(ch)) return 0.74;
  if (/[iljtfI.,;:'!|]/.test(ch)) return 0.32;
  if (/[mwMW]/.test(ch)) return 0.9;
  return 0.6;
}

/** 以 em 為單位估計寬度 */
function measure(text: string): number {
  let w = 0;
  for (const ch of text) w += charEm(ch);
  return w;
}

function wrap(text: string, fs: number, maxW: number): string[] {
  const tokens = text.match(/[⺀-鿿＀-￯　-〿]|[^\s⺀-鿿＀-￯　-〿]+|\s+/g) ?? [];
  const lines: string[] = [];
  let cur: string[] = [];
  const width = (xs: string[]) => measure(xs.join('').trimEnd()) * fs;
  for (const tk of tokens) {
    if (/^\s+$/.test(tk)) {
      if (cur.length) cur.push(' ');
      continue;
    }
    if (cur.length && width([...cur, tk]) > maxW) {
      if (NO_LINE_START.has(tk) && cur.length > 1) {
        // 禁則：標點不能行首，把前一個字一起帶到下一行
        const last = cur.pop()!;
        lines.push(cur.join('').trimEnd());
        cur = [last, tk];
      } else {
        lines.push(cur.join('').trimEnd());
        cur = [tk];
      }
    } else {
      cur.push(tk);
    }
  }
  if (cur.join('').trim()) lines.push(cur.join('').trim());
  return lines;
}

/** 由大到小試字級，直到行數不超過上限；仍超過就截斷加刪節號 */
function fitText(text: string, maxW: number, maxLines: number, sizes: number[]): { lines: string[]; fs: number } {
  for (const fs of sizes) {
    const lines = wrap(text, fs, maxW);
    if (lines.length <= maxLines) return { lines, fs };
  }
  const fs = sizes[sizes.length - 1]!;
  const lines = wrap(text, fs, maxW).slice(0, maxLines);
  lines[maxLines - 1] = lines[maxLines - 1]!.replace(/.$/, '…');
  return { lines, fs };
}

/* ---------- 12 種行動的中央圖騰（座標 ±90，原點在中心） ---------- */

const K = 'var(--ink-800)';
const B = 'var(--brass-500)';
const P = 'var(--paper-50)';

function diamondTicks(r: number): ReactNode {
  return [0, 90, 180, 270].map((a) => (
    <path key={a} d={`M0,${-r} l6,8 l-6,8 l-6,-8 z`} fill={B} transform={`rotate(${a})`} />
  ));
}

const TOTEMS: Record<ActionId, ReactNode> = {
  // 作廢：禁止符號
  void: (
    <g strokeLinecap="round" strokeLinejoin="round">
      <circle r={62} fill={P} stroke={K} strokeWidth={8} />
      <circle r={46} fill="none" stroke={B} strokeWidth={3} />
      <path d="M-44,-44 L44,44" stroke={K} strokeWidth={15} strokeLinecap="butt" />
      <path d="M-44,-44 L44,44" stroke={B} strokeWidth={5} strokeLinecap="butt" />
      {diamondTicks(94)}
    </g>
  ),
  // 密函：封蠟信封
  dispatch: (
    <g strokeLinecap="round" strokeLinejoin="round">
      <rect x={-80} y={-52} width={160} height={104} rx={6} fill={P} stroke={K} strokeWidth={7} />
      <path d="M-80,52 L-22,-2 M80,52 L22,-2" fill="none" stroke={K} strokeWidth={4} />
      <path d="M-80,-52 L0,14 L80,-52" fill="none" stroke={K} strokeWidth={7} />
      <circle cx={0} cy={14} r={21} fill="var(--vermilion-600)" stroke={K} strokeWidth={4} />
      <path d="M0,4 V24 M-10,14 H10" stroke={P} strokeWidth={4} />
    </g>
  ),
  // 對暗號：兩半圓互相扣合
  countersign: (
    <g strokeLinecap="round" strokeLinejoin="round">
      <path d="M-6,-62 A62,62 0 0 0 -6,62 Z" fill={P} stroke={K} strokeWidth={7} />
      <path d="M6,-62 A62,62 0 0 1 6,62 Z" fill={B} stroke={K} strokeWidth={7} />
      <circle cx={-36} cy={-16} r={6} fill={K} />
      <circle cx={-36} cy={16} r={6} fill={K} />
      <path d="M22,-16 h24 M22,16 h24" stroke={K} strokeWidth={7} />
    </g>
  ),
  // 搜身：放大鏡
  frisk: (
    <g strokeLinecap="round" strokeLinejoin="round">
      <path d="M22,22 L74,74" stroke={K} strokeWidth={16} />
      <circle cx={-14} cy={-14} r={50} fill={P} stroke={K} strokeWidth={9} />
      <circle cx={-14} cy={-14} r={35} fill="none" stroke={B} strokeWidth={3} />
      <path d="M-36,-14 H8 M-14,-36 V8" stroke={B} strokeWidth={4} />
    </g>
  ),
  // 焚毀：火焰
  burn: (
    <g strokeLinecap="round" strokeLinejoin="round">
      <path d="M0,-86 C26,-50 62,-26 58,24 C54,62 26,86 0,86 C-26,86 -54,62 -58,24 C-62,-26 -26,-50 0,-86 Z" fill={B} stroke={K} strokeWidth={7} />
      <path d="M0,-18 C14,2 30,14 28,38 C26,56 12,64 0,64 C-12,64 -26,56 -28,38 C-30,14 -14,2 0,-18 Z" fill="var(--vermilion-600)" stroke={K} strokeWidth={4} />
    </g>
  ),
  // 窺鏡：潛望鏡
  periscope: (
    <g strokeLinecap="round" strokeLinejoin="round">
      <path d="M-88,10 q11,-11 22,0 t22,0 t22,0 t22,0 t22,0 t22,0 t22,0 t22,0" fill="none" stroke={B} strokeWidth={4} />
      <rect x={-14} y={-56} width={28} height={112} fill={P} stroke={K} strokeWidth={7} />
      <path d="M-14,-54 V-84 H58 V-54 Z" fill={P} stroke={K} strokeWidth={7} />
      <circle cx={43} cy={-69} r={9} fill={B} stroke={K} strokeWidth={3} />
      <path d="M14,54 V84 H-58 V54 Z" fill={P} stroke={K} strokeWidth={7} />
      <circle cx={-43} cy={69} r={9} fill={B} stroke={K} strokeWidth={3} />
    </g>
  ),
  // 調包：兩張牌互換
  switch: (
    <g strokeLinecap="round" strokeLinejoin="round">
      <g transform="rotate(-12 -30 0)">
        <rect x={-70} y={-58} width={64} height={96} rx={6} fill={P} stroke={K} strokeWidth={7} />
      </g>
      <g transform="rotate(12 30 0)">
        <rect x={6} y={-38} width={64} height={96} rx={6} fill={B} stroke={K} strokeWidth={7} />
      </g>
      <path d="M-22,-76 Q10,-98 44,-74 M34,-86 L46,-74 L32,-66" fill="none" stroke={K} strokeWidth={6} />
      <path d="M22,78 Q-10,100 -44,76 M-34,88 L-46,76 L-32,68" fill="none" stroke={K} strokeWidth={6} />
    </g>
  ),
  // 改道：岔路
  reroute: (
    <g fill="none" stroke={K} strokeWidth={9} strokeLinecap="round" strokeLinejoin="round">
      <path d="M0,76 V8" />
      <path d="M0,8 C0,-26 -30,-36 -52,-58" />
      <path d="M0,8 C0,-26 30,-36 52,-58" />
      <path d="M-30,-51 L-54,-60 L-51,-36" />
      <path d="M30,-51 L54,-60 L51,-36" />
      <circle cx={0} cy={76} r={9} fill={B} strokeWidth={5} />
      <path d="M0,-2 l8,10 l-8,10 l-8,-10 z" fill={B} strokeWidth={4} />
    </g>
  ),
  // 封鎖：路障
  blockade: (
    <g strokeLinecap="round" strokeLinejoin="round">
      <path d="M-60,18 L-70,70 M60,18 L70,70 M-84,70 h28 M56,70 h28" fill="none" stroke={K} strokeWidth={8} />
      <rect x={-84} y={-26} width={168} height={44} rx={4} fill={P} stroke={K} strokeWidth={7} />
      {[-64, -24, 16, 56].map((x) => (
        <path key={x} d={`M${x},-24 h20 l-14,40 h-20 z`} fill={B} />
      ))}
      <path d="M0,-26 V-42" stroke={K} strokeWidth={6} />
      <circle cx={0} cy={-52} r={10} fill="var(--vermilion-600)" stroke={K} strokeWidth={4} />
    </g>
  ),
  // 急件：帶速度線的信封
  rush: (
    <g strokeLinecap="round" strokeLinejoin="round">
      <path d="M-88,-24 h40 M-76,0 h28 M-88,24 h40" fill="none" stroke={B} strokeWidth={8} />
      <rect x={-30} y={-42} width={108} height={80} rx={6} fill={P} stroke={K} strokeWidth={7} />
      <path d="M-30,-42 L24,0 L78,-42" fill="none" stroke={K} strokeWidth={7} />
      <path d="M24,30 v2" stroke="var(--vermilion-600)" strokeWidth={10} />
    </g>
  ),
  // 退件：回頭箭頭加信封
  return: (
    <g strokeLinecap="round" strokeLinejoin="round">
      <rect x={34} y={-74} width={50} height={36} rx={4} fill={P} stroke={K} strokeWidth={5} />
      <path d="M34,-74 L59,-56 L84,-74" fill="none" stroke={K} strokeWidth={5} />
      <path d="M34,-52 H-12 A46,46 0 0 0 -12,40 H32" fill="none" stroke={K} strokeWidth={11} />
      <path d="M14,22 L36,40 L14,58" fill="none" stroke={K} strokeWidth={11} />
      <path d="M34,-52 H-12 A46,46 0 0 0 -12,40 H32" fill="none" stroke={B} strokeWidth={3.5} />
    </g>
  ),
  // 攔截：四方向內收
  intercept: (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      <circle r={86} stroke={B} strokeWidth={3.5} strokeDasharray="6 9" />
      <path d="M-24,-74 L0,-50 L24,-74 M-24,74 L0,50 L24,74 M-74,-24 L-50,0 L-74,24 M74,-24 L50,0 L74,24" stroke={K} strokeWidth={9} />
      <path d="M0,-44 V-28 M0,44 V28 M-44,0 H-28 M44,0 H28" stroke={K} strokeWidth={6} />
      <path d="M0,-20 L20,0 L0,20 L-20,0 Z" fill={B} stroke={K} strokeWidth={6} />
    </g>
  ),
};

/* ---------- 底部電報紙條色帶（卡面與 IntelStrip 共用） ---------- */

const ZONE_FILL: Record<IntelClass, string> = {
  tide: 'var(--class-a)',
  amber: 'var(--class-b)',
  forgery: 'var(--class-false)',
};

interface BandGeo {
  x: number;
  y: number;
  w: number;
  h: number;
  /** 左右內距、類別形狀大小、形狀間距、右側圖示塊大小、線寬比例 */
  pad: number;
  shape: number;
  chip: number;
  u: number;
  labelFs: number;
}

interface BandProps {
  geo: BandGeo;
  classes: IntelClass[] | null;
  mode?: Mode;
  dir?: Dir;
  markers: Marker[];
  label?: string;
  showDir: boolean;
  showMarkers: boolean;
  stripeId: string;
  hatchId: string;
}

function BandContent(p: BandProps) {
  const { geo, classes } = p;
  const { x, y, w, h, pad, shape, chip, u } = geo;
  const cy = y + h / 2;
  const ax = x + pad;
  const compound = !!classes && classes.length === 2;
  const gap = shape * 0.7;
  const bx = ax + shape + gap;
  const mid = ax + shape + gap / 2;
  const dx = h * 0.4;

  let leftEnd = ax + shape;
  if (compound) leftEnd = bx + shape;

  // 色帶底色：單一類別整條、複合情報對角線分割、背面用牛皮紙色
  let zones: ReactNode;
  if (!classes) {
    zones = (
      <>
        <rect x={x} y={y} width={w} height={h} fill="var(--kraft-400)" />
        <rect x={x} y={y} width={w} height={h} fill={`url(#${p.hatchId})`} />
      </>
    );
  } else if (compound) {
    const [a, b] = classes as [IntelClass, IntelClass];
    const polyA = `M${x},${y} H${mid + dx / 2} L${mid - dx / 2},${y + h} H${x} Z`;
    zones = (
      <>
        <rect x={x} y={y} width={w} height={h} fill={ZONE_FILL[b]} />
        {b === 'forgery' ? <rect x={x} y={y} width={w} height={h} fill={`url(#${p.stripeId})`} /> : null}
        <path d={polyA} fill={ZONE_FILL[a]} />
        {a === 'forgery' ? <path d={polyA} fill={`url(#${p.stripeId})`} /> : null}
        <path d={`M${mid + dx / 2},${y} L${mid - dx / 2},${y + h}`} stroke="var(--ink-950)" strokeWidth={2.5 * u} />
      </>
    );
  } else {
    const c = classes[0]!;
    zones = (
      <>
        <rect x={x} y={y} width={w} height={h} fill={ZONE_FILL[c]} />
        {c === 'forgery' ? <rect x={x} y={y} width={w} height={h} fill={`url(#${p.stripeId})`} /> : null}
      </>
    );
  }

  // 左側：類別形狀（背面改畫空心菱形表示未知）與類別名稱
  let left: ReactNode = null;
  let labelNode: ReactNode = null;
  if (classes) {
    left = classes.map((c, i) => <ShapeAt key={c} cls={c} x={i === 0 ? ax : bx} y={cy - shape / 2} size={shape} />);
    if (!compound && p.label) {
      leftEnd = ax + shape + 12 * u;
    }
  } else {
    left = (
      <g fill="none" stroke="var(--brass-700)" strokeWidth={2.4 * u} strokeLinejoin="round">
        <path d={`M${ax + shape / 2},${cy - shape / 2} l${shape / 2},${shape / 2} l${-shape / 2},${shape / 2} l${-shape / 2},${-shape / 2} z`} />
        <path d={`M${ax + shape / 2},${cy - shape * 0.22} l${shape * 0.22},${shape * 0.22} l${-shape * 0.22},${shape * 0.22} l${-shape * 0.22},${-shape * 0.22} z`} />
      </g>
    );
  }

  // 右側：傳遞方式、方向、標記，由右往左靠齊；空間不夠時等比縮小
  const items: Array<{ name: IconName; wd: number }> = [];
  if (p.mode) items.push({ name: p.mode, wd: chip * 1.15 });
  if (p.showDir && p.dir && (p.mode === 'sealed' || p.mode === 'open')) items.push({ name: p.dir, wd: chip });
  if (p.showMarkers) for (const m of p.markers) items.push({ name: m, wd: chip });
  const gapR = 10 * u;
  const rightEdge = x + w - pad * 0.7;

  // 單一類別的名稱放在形狀右側，名稱寬度依右側剩餘空間縮字
  const total = items.reduce((s, it) => s + it.wd, 0) + Math.max(0, items.length - 1) * gapR;
  let f = 1;
  if (!(!compound && p.label)) {
    const room = rightEdge - (leftEnd + 12 * u);
    if (total > room) f = Math.max(0.6, room / total);
  }
  if (!compound && classes && p.label) {
    const labelX = ax + shape + 12 * u;
    const room = rightEdge - total - gapR * 2 - labelX;
    const fs = Math.min(geo.labelFs, Math.max(14 * u, (room - 28 * u) / Math.max(1, measure(p.label) * 1.12)));
    const lw = measure(p.label) * 1.12 * fs + 28 * u;
    const lh = shape * 0.78;
    labelNode = (
      <g>
        <rect x={labelX} y={cy - lh / 2} width={lw} height={lh} rx={lh * 0.22} fill="var(--paper-50)" stroke="var(--ink-950)" strokeWidth={2.5 * u} />
        <text
          x={labelX + lw / 2}
          y={cy + fs * 0.35}
          textAnchor="middle"
          fontFamily="var(--font-display)"
          fontWeight={900}
          fontSize={fs}
          fill="var(--ink-950)"
        >
          {p.label}
        </text>
      </g>
    );
  }

  let cursor = rightEdge;
  const chips = [...items].reverse().map((it, i) => {
    const wd = it.wd * f;
    const hh = chip * f;
    cursor -= wd;
    const cx0 = cursor;
    cursor -= gapR * f;
    return (
      <g key={`${it.name}-${i}`}>
        <rect x={cx0} y={cy - hh / 2} width={wd} height={hh} rx={hh * 0.2} fill="var(--paper-50)" stroke="var(--ink-950)" strokeWidth={2.5 * u} />
        <IconAt name={it.name} x={cx0 + (wd - hh * 0.72) / 2} y={cy - hh * 0.36} size={hh * 0.72} color="var(--ink-950)" sw={2.3} />
      </g>
    );
  });

  return (
    <g>
      {zones}
      {left}
      {labelNode}
      {chips}
    </g>
  );
}

/** 區塊文字（類別名稱、傳遞方式、標記、方向）的共用組裝 */
function intelNames(locale: Locale, classes: IntelClass[], mode: Mode, dir: Dir | null, markers: Marker[]) {
  const t = CONTENT_TEXT[locale];
  const sep = locale === 'en' ? ' + ' : '＋';
  return {
    cls: classes.map((c) => t.classes[c]).join(sep),
    mode: t.modes[mode],
    dir: dir ? t.dirs[dir] : null,
    markers: markers.map((m) => t.markers[m]),
  };
}

/* ---------- CardFace ---------- */

const FRAME = 'M38,14 H592 L616,38 V842 L592,866 H38 L14,842 V38 Z';

/** 4:3 展開的放射底紋 */
function sunRays(cx: number, cy: number, n: number, r: number): string {
  let d = '';
  const da = (2 * Math.PI) / n;
  for (let i = 0; i < n; i += 2) {
    const a = i * da;
    const b = a + da;
    d += `M${cx},${cy}L${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}L${(cx + r * Math.cos(b)).toFixed(1)},${(cy + r * Math.sin(b)).toFixed(1)}Z`;
  }
  return d;
}

function rootStyle(size: CardSize): CSSProperties {
  const w = CARD_WIDTH[size];
  return { '--fa-card-w': `${w}px`, width: w, height: (w * 88) / 63 } as CSSProperties;
}

function cardClass(size: CardSize, extra: string[]): string {
  return ['fa-card', `fa-card--${size}`, ...extra.filter(Boolean)].join(' ');
}

export function CardFace(props: {
  token: string;
  ruleset: RulesetKey;
  locale: Locale;
  size?: CardSize;
  selected?: boolean;
  disabled?: boolean;
  highlight?: boolean;
  onClick?: () => void;
  ariaLabel?: string;
}) {
  const { token, ruleset, locale, size = 'md', selected, disabled, highlight, onClick, ariaLabel } = props;
  const uid = useId().replace(/:/g, '');
  const u = (n: string) => `${uid}-${n}`;
  const ref = (n: string) => `url(#${u(n)})`;

  if (!isCardToken(token)) return <CardBack size={size} />;

  const def = cardDef(token);
  const t = CONTENT_TEXT[locale];
  const action = t.actions[def.action];
  const timing = ACTION_TIMING[ruleset][def.action];
  const isMain = timing === 'main';
  const timingName = isMain ? t.timing.main : t.timing.response;
  const timingTitle = isMain ? timingName : `${timingName}：${(timing as string[]).map((pt) => t.points[pt as keyof typeof t.points]).join('、')}`;
  const names = intelNames(locale, def.intel.classes, def.intel.mode, def.intel.mode === 'courier' ? null : def.intel.dir, def.intel.markers);
  const compact = size === 'sm';
  const label = ariaLabel ?? [action.name, names.cls, names.mode].join(locale === 'en' ? ', ' : '，');

  const nameEm = Math.max(1, measure(action.name));
  const nameFs = compact ? Math.min(104, 520 / nameEm) : Math.min(54, 440 / nameEm);
  const effect = compact ? null : fitText(action.text, 546, 4, [38, 34, 31, 28]);

  const geo: BandGeo = { x: 14, y: 716, w: 602, h: 150, pad: 28, shape: 84, chip: 76, u: 1, labelFs: 38 };
  const classLabel = def.intel.classes.length === 1 ? names.cls : undefined;

  const cx = 315;
  const cyTotem = compact ? 438 : 287;
  const totemScale = compact ? 1.9 : 1.15;
  const medR = compact ? 214 : 130;

  const svg = (
    <svg className="fa-card__art" viewBox={`0 0 ${W} ${H}`} width="100%" height="100%" aria-hidden="true" focusable="false">
      <defs>
        <clipPath id={u('card')}>
          <path d={FRAME} />
        </clipPath>
        <clipPath id={u('panel')}>
          <rect x={40} y={compact ? 190 : 118} width={550} height={compact ? 500 : 338} />
        </clipPath>
        <pattern id={u('stripe')} width={26} height={26} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width={11} height={26} fill="var(--ink-950)" fillOpacity={0.42} />
        </pattern>
        <pattern id={u('hatch')} width={20} height={20} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width={4} height={20} fill="var(--kraft-600)" fillOpacity={0.5} />
        </pattern>
        <pattern id={u('dots')} width={9} height={9} patternUnits="userSpaceOnUse" patternTransform="rotate(30)">
          <circle cx={4.5} cy={4.5} r={1.5} fill="var(--paper-400)" fillOpacity={0.55} />
        </pattern>
        {/* 紙纖維顆粒 */}
        <filter id={u('grain')} x={0} y={0} width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.8 0.5" numOctaves={2} seed={5} />
          <feColorMatrix type="matrix" values="0 0 0 0 0.45  0 0 0 0 0.36  0 0 0 0 0.22  0 0 0 0.5 -0.17" />
        </filter>
      </defs>
      <rect width={W} height={H} rx={36} fill="var(--ink-950)" />
      <g clipPath={ref('card')}>
        <rect width={W} height={H} fill="var(--paper-50)" />
        <rect width={W} height={H} filter={ref('grain')} opacity={0.5} />

        {/* 行動部分：牌名、時機、圖騰 */}
        <text
          x={compact ? cx : 44}
          y={compact ? 150 : 86}
          textAnchor={compact ? 'middle' : 'start'}
          fontFamily="var(--font-display)"
          fontWeight={900}
          fontSize={nameFs}
          fill="var(--text-on-paper)"
        >
          {action.name}
        </text>
        {!compact ? (
          <g>
            <title>{timingTitle}</title>
            <circle cx={560} cy={68} r={34} fill="var(--ink-800)" stroke="var(--brass-500)" strokeWidth={3} />
            <IconAt name={isMain ? 'turn' : 'response'} x={540} y={48} size={40} color="var(--paper-50)" sw={1.9} />
          </g>
        ) : null}

        <g clipPath={ref('panel')}>
          <rect x={40} y={compact ? 190 : 118} width={550} height={compact ? 500 : 338} fill="var(--paper-100)" />
          <path d={sunRays(cx, cyTotem, 28, 460)} fill="var(--paper-200)" fillOpacity={0.75} />
          <rect x={40} y={compact ? 190 : 118} width={550} height={compact ? 500 : 338} fill={ref('dots')} />
        </g>
        <rect x={40} y={compact ? 190 : 118} width={550} height={compact ? 500 : 338} fill="none" stroke="var(--brass-500)" strokeWidth={2.5} />
        <circle cx={cx} cy={cyTotem} r={medR} fill="var(--paper-50)" stroke="var(--brass-500)" strokeWidth={4} />
        <circle cx={cx} cy={cyTotem} r={medR - 10} fill="none" stroke="var(--brass-500)" strokeWidth={1.5} />
        <g transform={`translate(${cx} ${cyTotem}) scale(${totemScale})`}>{TOTEMS[def.action]}</g>

        {effect ? (
          <g>
            <path d="M44,482 H300 M330,482 H586" stroke="var(--brass-500)" strokeWidth={2} />
            <path d="M315,474 l8,8 l-8,8 l-8,-8 z" fill="var(--brass-500)" />
            {effect.lines.map((ln, i) => (
              <text
                key={i}
                x={44}
                y={522 + i * effect.fs * 1.42}
                fontFamily="var(--font-body)"
                fontWeight={500}
                fontSize={effect.fs}
                fill="var(--text-on-paper)"
              >
                {ln}
              </text>
            ))}
          </g>
        ) : null}

        {/* 情報部分：底部電報紙條色帶 */}
        <g>
          <BandContent
            geo={geo}
            classes={def.intel.classes}
            mode={def.intel.mode}
            dir={def.intel.dir}
            markers={def.intel.markers}
            label={compact ? undefined : classLabel}
            showDir={!compact}
            showMarkers={!compact}
            stripeId={u('stripe')}
            hatchId={u('hatch')}
          />
          <path d="M14,716 H616" stroke="var(--ink-950)" strokeWidth={5} />
          <path d="M14,730 H616 M14,852 H616" stroke="var(--paper-50)" strokeOpacity={0.55} strokeWidth={5} strokeLinecap="round" strokeDasharray="0.1 15" />
        </g>
      </g>
      <path d={FRAME} fill="none" stroke="var(--brass-500)" strokeWidth={4} />
      <path d="M44,28 H586 L602,44 V836 L586,852 H44 L28,836 V44 Z" fill="none" stroke="var(--brass-500)" strokeOpacity={0.55} strokeWidth={1.5} />
    </svg>
  );

  const cls = cardClass(size, [
    selected ? 'fa-card--selected' : '',
    disabled ? 'fa-card--disabled' : '',
    highlight ? 'fa-card--highlight' : '',
    onClick ? 'fa-card--button' : '',
  ]);

  if (onClick) {
    return (
      <button
        type="button"
        className={cls}
        style={rootStyle(size)}
        aria-label={label}
        aria-pressed={selected === undefined ? undefined : selected}
        disabled={disabled}
        onClick={onClick}
      >
        {svg}
      </button>
    );
  }
  return (
    <div className={cls} style={rootStyle(size)} role="img" aria-label={label} aria-disabled={disabled || undefined}>
      {svg}
    </div>
  );
}

/* ---------- CardBack ---------- */

export function CardBack(props: { size?: CardSize }) {
  const { size = 'md' } = props;
  const uid = useId().replace(/:/g, '');
  const u = (n: string) => `${uid}-${n}`;
  const ref = (n: string) => `url(#${u(n)})`;
  const raster = rasterFor('card/back');
  const cls = cardClass(size, ['fa-card--back']);
  if (raster) {
    return (
      <div className={cls} style={rootStyle(size)} aria-hidden="true">
        <img src={raster} width="100%" height="100%" alt="" draggable={false} />
      </div>
    );
  }
  return (
    <div className={cls} style={rootStyle(size)} aria-hidden="true">
      <svg className="fa-card__art" viewBox={`0 0 ${W} ${H}`} width="100%" height="100%" focusable="false">
        <defs>
          <clipPath id={u('card')}>
            <path d={FRAME} />
          </clipPath>
          {/* Deco 魚鱗紋 */}
          <pattern id={u('scale')} width={48} height={24} patternUnits="userSpaceOnUse">
            <g fill="none" stroke="var(--brass-700)" strokeWidth={1.6}>
              <circle cx={24} cy={24} r={24} />
              <circle cx={24} cy={24} r={16} />
              <circle cx={24} cy={24} r={8} />
              <circle cx={0} cy={12} r={24} />
              <circle cx={0} cy={12} r={16} />
              <circle cx={0} cy={12} r={8} />
              <circle cx={48} cy={12} r={24} />
              <circle cx={48} cy={12} r={16} />
              <circle cx={48} cy={12} r={8} />
            </g>
          </pattern>
        </defs>
        <rect width={W} height={H} rx={36} fill="var(--ink-950)" />
        <g clipPath={ref('card')}>
          <rect width={W} height={H} fill="var(--ink-800)" />
          <rect x={40} y={40} width={550} height={800} fill={ref('scale')} />
          <rect x={40} y={40} width={550} height={800} fill="none" stroke="var(--brass-500)" strokeWidth={3} />
          {/* 中央徽記：放射線、八角框、菱形 */}
          <circle cx={315} cy={440} r={190} fill="var(--ink-900)" stroke="var(--brass-500)" strokeWidth={4} />
          <path d={sunRays(315, 440, 32, 190)} fill="var(--brass-700)" fillOpacity={0.55} />
          <path d="M315,276 L431,324 L479,440 L431,556 L315,604 L199,556 L151,440 L199,324 Z" fill="var(--ink-800)" stroke="var(--brass-500)" strokeWidth={4} />
          <path d="M315,336 L395,440 L315,544 L235,440 Z" fill="none" stroke="var(--brass-300)" strokeWidth={4} />
          <path d="M315,386 L355,440 L315,494 L275,440 Z" fill="var(--brass-500)" />
          <circle cx={315} cy={440} r={9} fill="var(--ink-900)" />
          <path d="M315,70 V150 M315,730 V810" stroke="var(--brass-500)" strokeWidth={4} />
          <path d="M315,150 l14,18 l-14,18 l-14,-18 z M315,694 l14,18 l-14,18 l-14,-18 z" fill="var(--brass-500)" />
        </g>
        <path d={FRAME} fill="none" stroke="var(--brass-500)" strokeWidth={4} />
        <path d="M44,28 H586 L602,44 V836 L586,852 H44 L28,836 V44 Z" fill="none" stroke="var(--brass-500)" strokeOpacity={0.55} strokeWidth={1.5} />
      </svg>
    </div>
  );
}

/* ---------- IntelStrip ---------- */

const STRIP_W = 280;
const STRIP_H = 80;
const STRIP_SIZE: Record<'sm' | 'md', { w: number; h: number }> = { sm: { w: 72, h: 21 }, md: { w: 120, h: 34 } };

/** 情報傳出或進入情報區時「摺起來只露出紙條」的樣子（ART §6） */
export function IntelStrip(props: {
  token: string | null;
  ruleset: RulesetKey;
  locale: Locale;
  mode?: Mode;
  dir?: Dir;
  size?: 'sm' | 'md';
  faceDown?: boolean;
  highlight?: boolean;
  onClick?: () => void;
  title?: string;
}) {
  const { token, locale, size = 'md', faceDown, highlight, onClick, title } = props;
  const uid = useId().replace(/:/g, '');
  const u = (n: string) => `${uid}-${n}`;
  const ref = (n: string) => `url(#${u(n)})`;

  const def = token && isCardToken(token) ? cardDef(token) : null;
  const down = !def || !!faceDown;
  const mode: Mode | undefined = props.mode ?? (down ? undefined : def?.intel.mode);
  const dir: Dir | undefined = props.dir ?? (down ? undefined : def?.intel.dir);
  const classes = down ? null : def!.intel.classes;
  const markers = down ? [] : def!.intel.markers;

  const t = CONTENT_TEXT[locale];
  const parts: string[] = [];
  if (classes) parts.push(classes.map((c) => t.classes[c]).join(locale === 'en' ? ' + ' : '＋'));
  if (mode) parts.push(t.modes[mode]);
  if (mode && mode !== 'courier' && dir) parts.push(t.dirs[dir]);
  for (const m of markers) parts.push(t.markers[m]);
  const label = title ?? parts.join(locale === 'en' ? ', ' : '，');

  const { w, h } = STRIP_SIZE[size];
  const geo: BandGeo = { x: 6, y: 6, w: STRIP_W - 12, h: STRIP_H - 12, pad: 12, shape: 38, chip: 40, u: 0.5, labelFs: 20 };
  const band = `M${geo.x + 8},${geo.y} H${geo.x + geo.w - 8} Q${geo.x + geo.w},${geo.y} ${geo.x + geo.w},${geo.y + 8} V${geo.y + geo.h - 8} Q${geo.x + geo.w},${geo.y + geo.h} ${geo.x + geo.w - 8},${geo.y + geo.h} H${geo.x + 8} Q${geo.x},${geo.y + geo.h} ${geo.x},${geo.y + geo.h - 8} V${geo.y + 8} Q${geo.x},${geo.y} ${geo.x + 8},${geo.y} Z`;

  const svg = (
    <svg className="fa-strip__art" viewBox={`0 0 ${STRIP_W} ${STRIP_H}`} width={w} height={h} aria-hidden="true" focusable="false">
      <defs>
        <clipPath id={u('clip')}>
          <path d={band} />
        </clipPath>
        <pattern id={u('stripe')} width={14} height={14} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width={6} height={14} fill="var(--ink-950)" fillOpacity={0.42} />
        </pattern>
        <pattern id={u('hatch')} width={12} height={12} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width={3} height={12} fill="var(--kraft-600)" fillOpacity={0.5} />
        </pattern>
      </defs>
      <path d={band} fill="var(--ink-950)" transform="translate(2 3)" fillOpacity={0.35} />
      <g clipPath={ref('clip')}>
        <BandContent
          geo={geo}
          classes={classes}
          mode={mode}
          dir={dir}
          markers={markers}
          showDir
          showMarkers={size === 'md'}
          stripeId={u('stripe')}
          hatchId={u('hatch')}
        />
        {/* 摺痕與翻角：摺起來的紙條 */}
        <path d={`M${geo.x},${geo.y + 14} H${geo.x + geo.w}`} stroke="var(--paper-50)" strokeOpacity={0.4} strokeWidth={2} />
        <path d={`M${geo.x},${geo.y + geo.h - 12} H${geo.x + geo.w}`} stroke="var(--ink-950)" strokeOpacity={0.25} strokeWidth={2} />
        <path d={`M${geo.x + geo.w - 20},${geo.y} H${geo.x + geo.w} V${geo.y + 20} Z`} fill="var(--ink-900)" />
        <path d={`M${geo.x + geo.w - 20},${geo.y} L${geo.x + geo.w},${geo.y + 20} H${geo.x + geo.w - 20} Z`} fill="var(--paper-200)" stroke="var(--ink-950)" strokeWidth={1.5} strokeLinejoin="round" />
      </g>
      <path d={band} fill="none" stroke="var(--ink-950)" strokeWidth={3} />
    </svg>
  );

  const cls = ['fa-strip', `fa-strip--${size}`, highlight ? 'fa-strip--highlight' : '', onClick ? 'fa-strip--button' : '']
    .filter(Boolean)
    .join(' ');
  const style = { width: w, height: h } as CSSProperties;

  if (onClick) {
    return (
      <button type="button" className={cls} style={style} aria-label={label} onClick={onClick}>
        {svg}
      </button>
    );
  }
  return (
    <span className={cls} style={style} role="img" aria-label={label}>
      {svg}
    </span>
  );
}
