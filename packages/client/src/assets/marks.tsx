import type { ReactNode } from 'react';
import type { Faction, IntelClass } from '@fogport/content';

/**
 * 陣營與類別記號（ART §3、§8）：一律顏色加形狀。
 * solid＝深色背景上的獨立記號；onBand＝放在類別色帶上，用紙色填底加墨線以保證對比。
 */
export type MarkTone = 'solid' | 'onBand';

const DIAMOND = 'M12 2 21.5 12 12 22 2.5 12z';
const TRIANGLE = 'M12 2.8 22 21H2z';

/** 24 px 網格內的類別形狀（可嵌進其他 svg） */
export function classShape(cls: IntelClass, tone: MarkTone = 'solid'): ReactNode {
  const onBand = tone === 'onBand';
  const stroke = onBand ? 'var(--ink-950)' : 'var(--paper-50)';
  const sw = onBand ? 1.8 : 1.4;
  if (cls === 'tide') {
    return <path d={DIAMOND} fill={onBand ? 'var(--paper-50)' : 'var(--class-a)'} stroke={stroke} strokeWidth={sw} strokeLinejoin="round" />;
  }
  if (cls === 'amber') {
    return <circle cx="12" cy="12" r="9.5" fill={onBand ? 'var(--paper-50)' : 'var(--class-b)'} stroke={stroke} strokeWidth={sw} />;
  }
  return (
    <>
      <rect x="2.5" y="2.5" width="19" height="19" rx="3" fill={onBand ? 'var(--paper-50)' : 'var(--class-false)'} stroke={stroke} strokeWidth={sw} />
      <path
        d="M7.5 7.5l9 9M16.5 7.5l-9 9"
        stroke={onBand ? 'var(--vermilion-600)' : 'var(--vermilion-400)'}
        strokeWidth={3.4}
        strokeLinecap="round"
        fill="none"
      />
    </>
  );
}

/** 24 px 網格內的陣營形狀 */
export function factionShape(faction: Faction, tone: MarkTone = 'solid'): ReactNode {
  const onBand = tone === 'onBand';
  const stroke = onBand ? 'var(--ink-950)' : 'var(--paper-50)';
  const sw = onBand ? 1.8 : 1.4;
  if (faction === 'tide') {
    return <path d={DIAMOND} fill={onBand ? 'var(--paper-50)' : 'var(--class-a)'} stroke={stroke} strokeWidth={sw} strokeLinejoin="round" />;
  }
  if (faction === 'amber') {
    return <circle cx="12" cy="12" r="9.5" fill={onBand ? 'var(--paper-50)' : 'var(--class-b)'} stroke={stroke} strokeWidth={sw} />;
  }
  return <path d={TRIANGLE} fill={onBand ? 'var(--paper-50)' : 'var(--independent)'} stroke={stroke} strokeWidth={sw} strokeLinejoin="round" />;
}

function MarkSvg(props: { size: number; title?: string; className: string; children: ReactNode }) {
  const { size, title, className, children } = props;
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      focusable="false"
      {...(title ? { role: 'img' as const } : { 'aria-hidden': true as const })}
    >
      {title ? <title>{title}</title> : null}
      {children}
    </svg>
  );
}

/** 情報類別記號：青報 ◆、琥報 ●、偽報 ✕ */
export function ClassMark(props: { cls: IntelClass; size?: number; title?: string }) {
  const { cls, size = 20, title } = props;
  return (
    <MarkSvg size={size} title={title} className={`fa-mark fa-mark--${cls}`}>
      {classShape(cls)}
    </MarkSvg>
  );
}

/** 陣營記號：青潮會 ◆、琥珀社 ●、游離者 ▲ */
export function FactionMark(props: { faction: Faction; size?: number; title?: string }) {
  const { faction, size = 20, title } = props;
  return (
    <MarkSvg size={size} title={title} className={`fa-mark fa-mark--${faction}`}>
      {factionShape(faction)}
    </MarkSvg>
  );
}
