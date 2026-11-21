import { useId } from 'react';
import type { Locale } from '@platform/ui-kit';

/** 朱紅橡皮章（ART §2、§9） */
export type StampKind = 'received' | 'void' | 'eliminated' | 'knocked-out' | 'secret' | 'winner';

interface StampText {
  text: string;
  /** 字級與文字總長（textLength 讓長字串自動塞進印章框） */
  fs: number;
  len: number;
}

const STAMP_TEXT: Record<Locale, Record<StampKind, StampText>> = {
  'zh-TW': {
    received: { text: '收訖', fs: 62, len: 150 },
    void: { text: '作廢', fs: 62, len: 150 },
    eliminated: { text: '出局', fs: 62, len: 150 },
    'knocked-out': { text: '淘汰', fs: 62, len: 150 },
    secret: { text: '暗線', fs: 62, len: 150 },
    winner: { text: '勝利', fs: 62, len: 150 },
  },
  en: {
    received: { text: 'RECEIVED', fs: 40, len: 184 },
    void: { text: 'VOID', fs: 58, len: 150 },
    eliminated: { text: 'ELIMINATED', fs: 38, len: 188 },
    'knocked-out': { text: 'KNOCKED OUT', fs: 36, len: 190 },
    secret: { text: 'COVERT', fs: 48, len: 160 },
    winner: { text: 'VICTORY', fs: 44, len: 170 },
  },
};

export function Stamp(props: { kind: StampKind; locale: Locale; animate?: boolean; size?: number }) {
  const { kind, locale, animate, size = 120 } = props;
  const uid = useId().replace(/:/g, '');
  const fid = `${uid}-rough`;
  const cfg = STAMP_TEXT[locale][kind];
  const zh = locale === 'zh-TW';
  return (
    <svg
      className={animate ? `fa-stamp fa-stamp--${kind} fa-stamp--anim` : `fa-stamp fa-stamp--${kind}`}
      viewBox="0 0 240 120"
      width={size}
      height={size / 2}
      role="img"
      focusable="false"
    >
      <title>{cfg.text}</title>
      <defs>
        {/* 粗糙邊：位移雜訊讓邊緣不規則，再用高頻雜訊挖出墨色不均的細點 */}
        <filter id={fid} x="-8%" y="-8%" width="116%" height="116%">
          <feTurbulence type="fractalNoise" baseFrequency={0.045} numOctaves={2} seed={3} result="warp" />
          <feDisplacementMap in="SourceGraphic" in2="warp" scale={3.5} xChannelSelector="R" yChannelSelector="G" result="rough" />
          <feTurbulence type="fractalNoise" baseFrequency={0.9} numOctaves={1} seed={8} result="speck" />
          <feColorMatrix in="speck" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -20 13.5" result="holes" />
          <feComposite in="rough" in2="holes" operator="in" />
        </filter>
      </defs>
      <g
        className="fa-stamp__ink"
        transform="rotate(-7 120 60)"
        filter={`url(#${fid})`}
        fill="var(--vermilion-600)"
        stroke="var(--vermilion-600)"
        opacity={0.94}
      >
        <rect x={9} y={9} width={222} height={102} rx={10} fill="none" strokeWidth={7} />
        <rect x={18} y={18} width={204} height={84} rx={5} fill="none" strokeWidth={2} />
        <text
          x={120}
          y={60 + cfg.fs * 0.35}
          textAnchor="middle"
          fontFamily="var(--font-display)"
          fontWeight={900}
          fontSize={cfg.fs}
          textLength={cfg.len}
          lengthAdjust={zh ? 'spacing' : 'spacingAndGlyphs'}
          stroke="none"
        >
          {cfg.text}
        </text>
      </g>
    </svg>
  );
}
