import { useId } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { ACTION_SPECS, CONTENT_TEXT, actionText, cardDef, isCardToken } from '@fogport/content';
import type { ActionId, ActionSpec, CardDef, Dir, Faction, IdentityAction, IntelClass, Marker, Mode, Point, RulesetKey } from '@fogport/content';
import type { Locale } from '@platform/ui-kit';
import { ACTION_ICON_SHAPES, ACTION_TOTEM_FILLS, ICON_SHAPES } from './icons';
import type { IconName } from './icons';
import { classShape, factionShape } from './marks';
import { rasterFor } from './manifest';
import { EFFECT_LINE_HEIGHT, EFFECT_TOP, EFFECT_X, layoutEffectText, measure, nameFontSize } from './cardText';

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

/* ---------- 19 種功能牌的中央圖騰 ---------- */

const K = 'var(--ink-800)';
const B = 'var(--brass-500)';
const P = 'var(--paper-50)';

/** 圖騰與圖示共用同一組輪廓（icons.tsx）：放大 7 倍填滿約 ±84 的範圍，底下加上紙、黃銅、朱紅的底色層 */
const TOTEM_UNIT = 7;

function Totem(props: { action: ActionId; scale: number }) {
  const s = TOTEM_UNIT * props.scale;
  return (
    <g transform={`scale(${s.toFixed(3)}) translate(-12 -12)`} color={K} strokeLinecap="round" strokeLinejoin="round">
      {ACTION_TOTEM_FILLS[props.action]}
      <g fill="none" stroke={K} strokeWidth={1.0}>
        {ACTION_ICON_SHAPES[props.action]}
      </g>
    </g>
  );
}

/* ---------- 使用時機：右上角徽記與圖騰下方的時機軌 ---------- */

type ContentText = (typeof CONTENT_TEXT)['zh-TW'];

/** 回應點依「牌堆疊 → 選牌之前 → 傳出 → 抵達 → 接收 → 傳回」的順序排列 */
const RESPONSE_SLOTS: Point[] = ['card', 'preXmit', 'xmit', 'arrive', 'recv', 'back'];

/** 時機軌上各回應點的 x 座標（卡面座標）；牌堆疊與傳遞流程之間多空一格 */
const PIP_X: Record<Point, number> = { card: 404, preXmit: 437, xmit: 470, arrive: 504, recv: 538, back: 572 };

/** 該規則組的功能牌規格；牌不在這個規則組時，改取另一個規則組的規格 */
function specFor(ruleset: RulesetKey, action: ActionId): ActionSpec | undefined {
  const other: RulesetKey = ruleset === 'brisk' ? 'classic' : 'brisk';
  return ACTION_SPECS[ruleset].find((x) => x.action === action) ?? ACTION_SPECS[other].find((x) => x.action === action);
}

/** 圖騰下方的時機軌：左側標出限定回合，右側五個點亮起的是可回應的時機 */
function TimingTrack(props: { spec: ActionSpec; points: Point[]; t: ContentText; y: number }) {
  const { spec, points, t, y } = props;
  const scope = spec.turn === 'any' ? null : t.turn[spec.turn];
  return (
    <g>
      {scope ? (
        <text x={44} y={y + 9} fontFamily="var(--font-body)" fontWeight={700} fontSize={26} fill="var(--text-on-paper)">
          {scope}
        </text>
      ) : null}
      {points.length ? (
        <g>
          <path d={`M${PIP_X.card},${y} H${PIP_X.back}`} stroke={B} strokeOpacity={0.55} strokeWidth={2} />
          {RESPONSE_SLOTS.map((pt) => {
            const x = PIP_X[pt];
            const lit = points.includes(pt);
            const fill = lit ? B : P;
            const stroke = lit ? K : 'var(--ink-600)';
            const sw = lit ? 3 : 2;
            const op = lit ? 1 : 0.5;
            return (
              <g key={pt}>
                <title>{t.points[pt]}</title>
                {pt === 'card' ? (
                  <rect x={x - 10} y={y - 14} width={20} height={28} rx={3} fill={fill} stroke={stroke} strokeOpacity={op} strokeWidth={sw} />
                ) : (
                  <path d={`M${x},${y - 12} l12,12 l-12,12 l-12,-12 z`} fill={fill} stroke={stroke} strokeOpacity={op} strokeWidth={sw} strokeLinejoin="round" />
                )}
              </g>
            );
          })}
        </g>
      ) : null}
    </g>
  );
}

/* ---------- 身分動作表（探口風、布告） ---------- */

const FACTION_ORDER: Faction[] = ['tide', 'amber', 'drifter'];

const IDENTITY_SIGN: Record<IdentityAction, { text: string; color: string }> = {
  draw2: { text: '+2', color: 'var(--paper-50)' },
  discard1: { text: '−1', color: 'var(--vermilion-400)' },
};

/** 一列：左邊是身分記號（形狀加陣營色），右邊是一張牌與 +2／−1 */
function IdentityChip(props: { x: number; y: number; w: number; h: number; faction: Faction; action: IdentityAction; title: string }) {
  const { x, y, w, h, faction, action, title } = props;
  const shape = h * 0.56;
  const sign = IDENTITY_SIGN[action];
  const bodyX = h * 0.95;
  const gw = h * 0.3;
  const gh = h * 0.46;
  const mid = bodyX + (w - bodyX) / 2;
  const fs = h * 0.5;
  return (
    <g transform={`translate(${x} ${y})`} data-identity-chip={faction}>
      <title>{title}</title>
      <rect width={w} height={h} rx={h * 0.22} fill={K} stroke={B} strokeWidth={2.5} />
      <svg x={h * 0.2} y={(h - shape) / 2} width={shape} height={shape} viewBox="0 0 24 24" overflow="visible">
        {factionShape(faction)}
      </svg>
      <path d={`M${bodyX - 6},${h * 0.2} V${h * 0.8}`} stroke="var(--paper-400)" strokeOpacity={0.5} strokeWidth={2} />
      <rect x={mid - gw - fs * 0.35} y={(h - gh) / 2} width={gw} height={gh} rx={3} fill={P} stroke={B} strokeWidth={2} />
      <text
        x={mid + fs * 0.05}
        y={h / 2 + fs * 0.36}
        fontFamily="var(--font-display)"
        fontWeight={900}
        fontSize={fs}
        fill={sign.color}
      >
        {sign.text}
      </text>
    </g>
  );
}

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

/** 卡面的無障礙標籤：牌名、情報類別、傳遞方式；探口風與布告另外列出各身分的動作 */
export function cardLabel(locale: Locale, def: CardDef): string {
  const t = CONTENT_TEXT[locale];
  const names = intelNames(locale, def.intel.classes, def.intel.mode, null, []);
  const parts = [t.actions[def.action].name, names.cls, names.mode];
  if (def.identityTable) {
    const table = def.identityTable.byFaction;
    parts.push(FACTION_ORDER.map((f) => `${t.factions[f].name}：${t.identityActions[table[f]]}`).join(locale === 'en' ? '; ' : '；'));
  }
  return parts.join(locale === 'en' ? ', ' : '，');
}

/** 圖騰區的幾何：一般牌圖騰置中；帶身分動作表的牌圖騰靠左（精簡版靠上），讓出空間放三列身分動作 */
interface TotemGeo {
  cx: number;
  cy: number;
  medR: number;
  scale: number;
}

function totemGeo(compact: boolean, hasTable: boolean): TotemGeo {
  if (compact) return hasTable ? { cx: 315, cy: 385, medR: 168, scale: 1.8 } : { cx: 315, cy: 440, medR: 214, scale: 2.4 };
  return hasTable ? { cx: 190, cy: 268, medR: 108, scale: 1.05 } : { cx: 315, cy: 268, medR: 124, scale: 1.3 };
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
  const action = actionText(locale, ruleset, def.action);
  const spec = specFor(ruleset, def.action);
  const hasMain = !!spec?.timing.includes('main');
  const points = spec ? RESPONSE_SLOTS.filter((pt) => spec.timing.includes(pt)) : [];
  const names = intelNames(locale, def.intel.classes, def.intel.mode, def.intel.mode === 'courier' ? null : def.intel.dir, def.intel.markers);
  const compact = size === 'sm';
  const label = ariaLabel ?? cardLabel(locale, def);
  const table = def.identityTable?.byFaction;

  // 右上角時機徽記：出牌階段（輪到你）與回應（閃電）；都能用時並排
  const badges: Array<{ icon: IconName; title: string }> = [];
  if (hasMain) badges.push({ icon: 'turn', title: t.timing.main });
  if (points.length) badges.push({ icon: 'response', title: `${t.timing.response}：${points.map((pt) => t.points[pt]).join(locale === 'en' ? ', ' : '、')}` });
  const nameFs = nameFontSize(action.name, compact, badges.length === 2 ? 400 : 470);
  const effect = compact ? null : layoutEffectText(action.text);

  const geo: BandGeo = { x: 14, y: 716, w: 602, h: 150, pad: 28, shape: 84, chip: 76, u: 1, labelFs: 38 };
  const classLabel = def.intel.classes.length === 1 ? names.cls : undefined;

  const { cx, cy: cyTotem, medR, scale: totemScale } = totemGeo(compact, !!table);
  const panelY = compact ? 190 : 118;
  const panelH = compact ? 500 : 300;

  const chips = table
    ? FACTION_ORDER.map((f, i) => {
        const title = `${t.factions[f].name}：${t.identityActions[table[f]]}`;
        return compact ? (
          <IdentityChip key={f} x={50 + i * 180} y={598} w={170} h={70} faction={f} action={table[f]} title={title} />
        ) : (
          <IdentityChip key={f} x={348} y={132 + i * 100} w={230} h={72} faction={f} action={table[f]} title={title} />
        );
      })
    : null;

  const svg = (
    <svg className="fa-card__art" viewBox={`0 0 ${W} ${H}`} width="100%" height="100%" aria-hidden="true" focusable="false">
      <defs>
        <clipPath id={u('card')}>
          <path d={FRAME} />
        </clipPath>
        <clipPath id={u('panel')}>
          <rect x={40} y={panelY} width={550} height={panelH} />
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

        {/* 行動部分：牌名、時機徽記、圖騰 */}
        <text
          x={compact ? 315 : 44}
          y={compact ? 150 : 86}
          textAnchor={compact ? 'middle' : 'start'}
          fontFamily="var(--font-display)"
          fontWeight={900}
          fontSize={nameFs}
          fill="var(--text-on-paper)"
        >
          {action.name}
        </text>
        {!compact
          ? badges.map((b, i) => {
              const bx = 560 - i * 70;
              return (
                <g key={b.icon}>
                  <title>{b.title}</title>
                  <circle cx={bx} cy={66} r={31} fill="var(--ink-800)" stroke="var(--brass-500)" strokeWidth={3} />
                  <IconAt name={b.icon} x={bx - 18} y={48} size={36} color="var(--paper-50)" sw={1.9} />
                </g>
              );
            })
          : null}

        <g clipPath={ref('panel')}>
          <rect x={40} y={panelY} width={550} height={panelH} fill="var(--paper-100)" />
          <path d={sunRays(cx, cyTotem, 28, 460)} fill="var(--paper-200)" fillOpacity={0.75} />
          <rect x={40} y={panelY} width={550} height={panelH} fill={ref('dots')} />
        </g>
        <rect x={40} y={panelY} width={550} height={panelH} fill="none" stroke="var(--brass-500)" strokeWidth={2.5} />
        <circle cx={cx} cy={cyTotem} r={medR} fill="var(--paper-50)" stroke="var(--brass-500)" strokeWidth={4} />
        <circle cx={cx} cy={cyTotem} r={medR - 10} fill="none" stroke="var(--brass-500)" strokeWidth={1.5} />
        <g transform={`translate(${cx} ${cyTotem})`}>
          <Totem action={def.action} scale={totemScale} />
        </g>
        {chips}

        {effect && spec ? <TimingTrack spec={spec} points={points} t={t} y={448} /> : null}

        {effect ? (
          <g>
            <path d="M44,482 H300 M330,482 H586" stroke="var(--brass-500)" strokeWidth={2} />
            <path d="M315,474 l8,8 l-8,8 l-8,-8 z" fill="var(--brass-500)" />
            {effect.lines.map((ln, i) => (
              <text
                key={i}
                x={EFFECT_X}
                y={EFFECT_TOP + i * effect.fs * EFFECT_LINE_HEIGHT}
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
