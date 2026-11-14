import type { ReactNode } from 'react';

/** 圖示名稱（ART §8） */
export type IconName =
  | 'sealed'
  | 'open'
  | 'courier'
  | 'turn'
  | 'response'
  | 'redirect'
  | 'encrypted'
  | 'cw'
  | 'ccw'
  | 'deck'
  | 'discard'
  | 'hand'
  | 'stack'
  | 'eye'
  | 'lock'
  | 'skull'
  | 'clock'
  | 'crown'
  | 'target';

export const ICON_NAMES: IconName[] = [
  'sealed',
  'open',
  'courier',
  'turn',
  'response',
  'redirect',
  'encrypted',
  'cw',
  'ccw',
  'deck',
  'discard',
  'hand',
  'stack',
  'eye',
  'lock',
  'skull',
  'clock',
  'crown',
  'target',
];

/** 24 px 網格；線寬、端點、顏色由外層 svg 統一設定 */
export const ICON_SHAPES: Record<IconName, ReactNode> = {
  // 暗傳：摺起的紙條加方向箭頭
  sealed: (
    <>
      <path d="M3.5 9.5h12v10h-12z" />
      <path d="M3.5 14.5h12" />
      <path d="M13.5 5h7.5m0 0-2.4-2.4M21 5l-2.4 2.4" />
    </>
  ),
  // 明傳：攤開的紙條
  open: (
    <>
      <path d="M6 3h8l4 4v14H6z" />
      <path d="M14 3v4h4" />
      <path d="M9 12h6M9 15.5h6M9 19h3" />
    </>
  ),
  // 專遞：信封加準星
  courier: (
    <>
      <path d="M2.5 4.5h12v8.5h-12z" />
      <path d="m2.5 4.5 6 4.7 6-4.7" />
      <circle cx="17" cy="16.5" r="3.5" />
      <path d="M17 11.5v2M17 19.5v2M12 16.5h2M20 16.5h2" />
    </>
  ),
  // 自己回合：圓內向右的三角（輪到你）
  turn: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m10 8.2 5.5 3.8-5.5 3.8z" />
    </>
  ),
  // 回應：閃電
  response: <path d="M13.5 2.5 5 13.5h6.5l-1 8 8.5-11h-6.5z" />,
  // 轉向：U 形迴轉
  redirect: (
    <>
      <path d="M6 20v-9a4 4 0 0 1 4-4h9" />
      <path d="m16 3.5 3.5 3.5-3.5 3.5" />
      <path d="m3 17 3 3 3-3" />
    </>
  ),
  // 加密：鑰匙
  encrypted: (
    <>
      <circle cx="7.5" cy="16.5" r="3.5" />
      <path d="M10 14 20.5 3.5M17 7l2.5 2.5M14 10l2 2" />
    </>
  ),
  cw: (
    <>
      <path d="M21 12a9 9 0 1 1-9-9c2.5 0 4.9 1 6.7 2.7L21 8" />
      <path d="M21 3v5h-5" />
    </>
  ),
  ccw: (
    <>
      <path d="M3 12a9 9 0 1 0 9-9C9.5 3 7.1 4 5.3 5.7L3 8" />
      <path d="M3 3v5h5" />
    </>
  ),
  deck: (
    <>
      <path d="M8 3.5h11v14H8z" />
      <path d="M5 7v14h11" />
      <path d="m13.5 7.5 2 3-2 3-2-3z" />
    </>
  ),
  discard: (
    <>
      <path d="M7.5 3h9v9h-9z" />
      <path d="M12 5.5v4M10 8l2 2 2-2" />
      <path d="M4 14v6h16v-6" />
    </>
  ),
  hand: (
    <>
      <rect x="8.5" y="4" width="7" height="12" rx="1" transform="rotate(-26 12 21)" />
      <rect x="8.5" y="4" width="7" height="12" rx="1" transform="rotate(26 12 21)" />
      <rect x="8.5" y="4" width="7" height="12" rx="1" />
    </>
  ),
  // 結算堆疊：三層
  stack: (
    <>
      <path d="m12 3 9 4.5-9 4.5-9-4.5z" />
      <path d="m3 12 9 4.5 9-4.5" />
      <path d="m3 16.5 9 4.5 9-4.5" />
    </>
  ),
  eye: (
    <>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  lock: (
    <>
      <path d="M5 11h14v10H5z" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
      <path d="M12 15v2.5" />
    </>
  ),
  skull: (
    <>
      <path d="M12 3a7.5 7.5 0 0 0-5 13.1V20h10v-3.9A7.5 7.5 0 0 0 12 3z" />
      <circle cx="9" cy="11.5" r="1.6" />
      <circle cx="15" cy="11.5" r="1.6" />
      <path d="M12 14v1.5M10 17.5V20M14 17.5V20" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  crown: (
    <>
      <path d="M3.5 18.5h17" />
      <path d="m4 18.5-1-11 5 4 4-6 4 6 5-4-1 11" />
    </>
  ),
  target: (
    <>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="12" cy="12" r="0.9" fill="currentColor" />
      <path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3" />
    </>
  ),
};

/** 線條圖示：24 px 網格、1.5 px 線寬、圓角端點、currentColor */
export function Icon(props: { name: IconName; size?: number; title?: string; className?: string }) {
  const { name, size = 24, title, className } = props;
  return (
    <svg
      className={className ? `fa-icon ${className}` : 'fa-icon'}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
      {...(title ? { role: 'img' as const } : { 'aria-hidden': true as const })}
    >
      {title ? <title>{title}</title> : null}
      {ICON_SHAPES[name]}
    </svg>
  );
}
