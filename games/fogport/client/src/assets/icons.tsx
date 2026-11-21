import type { ReactNode } from 'react';
import { ACTION_IDS } from '@fogport/content';
import type { ActionId } from '@fogport/content';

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

/* ---------- 19 種功能牌圖示（ART §14） ---------- */

/** 功能牌圖示的名稱就是功能牌 id（兩個規則組的聯集，共 19 種） */
export type ActionIconName = ActionId;

export const ACTION_ICON_NAMES: readonly ActionIconName[] = ACTION_IDS;

/**
 * 每個圖示只用「一個主體物件＋一個動作記號」構成，輪廓各不相同：
 * 作廢＝撕開的牌、窺鏡＝鑰匙孔裡的眼睛、攔截＝吊鉤勾住信封、過手＝信封遞向人像、
 * 退件＝禁止圈裡的信封、急件＝掛牌加驚嘆號、換單＝兩張牌互換箭頭、焚毀＝火焰、
 * 挑撥＝弧線箭頭從一位人像轉向另一位、補給＝木箱冒出一張牌、密卷＝卷宗夾加封蠟、
 * 抄檢＝放大鏡掃過一張牌、探口風＝問號對話框、委託＝鋼筆、布告＝擴音器、
 * 封鎖＝船錨、擲簽＝骰子、重整＝天秤、迷霧＝雲朵加霧線。
 * 24 px 網格；線寬、端點、顏色由外層 svg 統一設定。
 */
export const ACTION_ICON_SHAPES: Record<ActionIconName, ReactNode> = {
  void: (
    <>
      <path d="M6.5 3.5h11V9l-3 2-2.5-2-2.5 2.5-3-1.5z" />
      <path d="M6.5 13.5l3 1.5 2.5-2.5 2.5 2 3-2v8h-11z" />
    </>
  ),
  peek: (
    <>
      <path d="M15.77 13.5 17 20.5H7l1.23-7A5.5 5.5 0 1 1 15.77 13.5z" />
      <circle cx="12" cy="9.5" r="2.4" />
      <circle cx="12" cy="9.5" r="0.8" fill="currentColor" stroke="none" />
    </>
  ),
  intercept: (
    <>
      <path d="M16 4.8V14a4 4 0 0 1-8 0v-2" />
      <circle cx="16" cy="3.4" r="1.4" />
      <path d="M2.5 6.5h8V12h-8z" />
      <path d="m2.5 6.5 4 3.2 4-3.2" />
    </>
  ),
  consign: (
    <>
      <path d="M2.5 4.5h9V11h-9z" />
      <path d="m2.5 4.5 4.5 3.6 4.5-3.6" />
      <path d="M3 17.5h8M8.8 15.3l2.2 2.2-2.2 2.2" />
      <circle cx="18" cy="8" r="2.4" />
      <path d="M13.5 18.5a4.5 4.5 0 0 1 9 0z" />
    </>
  ),
  cancelRecv: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M7.5 9.5h9v6h-9z" />
      <path d="m7.5 9.5 4.5 3.6 4.5-3.6" />
      <path d="m5.6 5.6 12.8 12.8" />
    </>
  ),
  lock: (
    <>
      <path d="M8 8l2.5-3.5h3L16 8v13H8z" />
      <path d="M10.8 4.5C9.4 1.4 14.6 1.4 13.2 4.5" />
      <circle cx="12" cy="7.3" r="0.9" />
      <path d="M12 11v5M12 18.6v.01" />
    </>
  ),
  swap: (
    <>
      <rect x="2" y="5" width="6.5" height="14" rx="1.2" />
      <rect x="15.5" y="5" width="6.5" height="14" rx="1.2" />
      <path d="M9.8 9h4.4M12.6 7.4 14.2 9l-1.6 1.6" />
      <path d="M14.2 15H9.8M11.4 13.4 9.8 15l1.6 1.6" />
    </>
  ),
  burn: (
    <>
      <path d="M12 2.5c.5 3.5 5.5 6 5.5 13a5.5 5.5 0 0 1-11 0c0-3 1.5-4.5 2.7-6.3.4 1.6 1.2 2.2 2 1.8.7-2 .8-6 .8-8.5z" />
      <path d="M12 20a2.6 2.6 0 0 1-2.6-2.6c0-1.4 1.4-2.2 2.6-4 1.2 1.8 2.6 2.6 2.6 4A2.6 2.6 0 0 1 12 20z" />
    </>
  ),
  divert: (
    <>
      <circle cx="6.5" cy="13" r="2.1" strokeDasharray="1.7 1.5" />
      <path d="M2.6 21a3.9 3.9 0 0 1 7.8 0" strokeDasharray="1.7 1.5" />
      <circle cx="17.5" cy="13" r="2.1" />
      <path d="M13.6 21a3.9 3.9 0 0 1 7.8 0" />
      <path d="M6.5 9C6.5 2.8 17.5 2.8 17.5 8.2" />
      <path d="m15.3 6.2 2.2 2.2 2.2-2.2" />
    </>
  ),
  resupply: (
    <>
      <path d="M3.5 11.5h17v9h-17z" />
      <path d="M3.5 14.5h17M3.5 17.5h17" />
      <path d="M8.5 11.5v-8h7v8" />
      <path d="M12 5.6v3.6M10.2 7.4h3.6" />
    </>
  ),
  dossier: (
    <>
      <path d="M3 7a1.5 1.5 0 0 1 1.5-1.5H9L11 8h8.5A1.5 1.5 0 0 1 21 9.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z" />
      <circle cx="12" cy="14" r="2.6" />
      <path d="M10.9 16.4 10 19.2M13.1 16.4l.9 2.8" />
    </>
  ),
  rummage: (
    <>
      <path d="M7 8.9V2.5h14.5v12h-6.9" />
      <path d="M12 6h7M15 9h4" />
      <circle cx="9.5" cy="13.5" r="5.2" />
      <path d="m13.2 17.2 5 5" />
    </>
  ),
  probe: (
    <>
      <path d="M4.5 4h15A2 2 0 0 1 21.5 6v8a2 2 0 0 1-2 2H11l-4.5 4v-4h-2A2 2 0 0 1 2.5 14V6A2 2 0 0 1 4.5 4z" />
      <path d="M9.6 8.4a2.4 2.4 0 1 1 3.6 2.1c-.8.5-1.2 1-1.2 1.9M12 14.3v.01" />
    </>
  ),
  commission: (
    <>
      <path d="M4 20l3.4-6.5 6.3-6.4 3.2 3.2-6.4 6.3z" />
      <path d="M13.7 7.1l4.8-4.8 3.2 3.2-4.8 4.8" />
      <path d="M4 20l5-5" />
    </>
  ),
  notice: (
    <>
      <path d="M3 9.5v5h4l8.5 4.5V5L7 9.5z" />
      <path d="M7.8 15.2l.8 4.3H11l-.6-3.2" />
      <path d="M18.3 8.5c1.5 1.7 1.5 5.3 0 7M20.6 7c1.9 2.8 1.9 7.2 0 10" />
    </>
  ),
  skip: (
    <>
      <circle cx="12" cy="4.6" r="2" />
      <path d="M12 6.6v13.9M8.2 9.6h7.6" />
      <path d="M3.5 14c0 4 3.6 6.5 8.5 6.5s8.5-2.5 8.5-6.5" />
      <path d="m1.8 15.2 1.7-1.7 1.7 1.7M18.8 15.2l1.7-1.7 1.7 1.7" />
    </>
  ),
  wager: (
    <>
      <path d="M12 2.5 20 7v10l-8 4.5L4 17V7z" />
      <path d="M4 7l8 4.5L20 7M12 11.5v10" />
      <g fill="currentColor" stroke="none">
        <circle cx="12" cy="7" r="0.95" />
        <circle cx="5.8" cy="11.6" r="0.95" />
        <circle cx="10.2" cy="17" r="0.95" />
        <circle cx="13.8" cy="17" r="0.95" />
        <circle cx="18.2" cy="11.6" r="0.95" />
      </g>
    </>
  ),
  rebalance: (
    <>
      <circle cx="12" cy="4" r="1.3" />
      <path d="M12 5.3v14.2M8 20.5h8M3.5 7.5h17" />
      <path d="m4.5 7.5-2.6 7M4.5 7.5l2.6 7M1.8 14.5h5.4a2.7 2.7 0 0 1-5.4 0z" />
      <path d="m19.5 7.5-2.6 7M19.5 7.5l2.6 7M16.8 14.5h5.4a2.7 2.7 0 0 1-5.4 0z" />
    </>
  ),
  fog: (
    <>
      <path d="M6.5 14.5a3.6 3.6 0 0 1 .3-7.2 5.2 5.2 0 0 1 9.9 1.2 3.1 3.1 0 0 1 .8 6z" />
      <path d="M3.5 18h11M17.5 18h3M7 21.5h13.5" />
    </>
  ),
};

/** 卡面中央圖騰用的底色層（24 格座標，畫在線條下方）；顏色只用紙、黃銅、朱紅與牛皮紙，不用類別色 */
const PAPER = 'var(--paper-50)';
const PAPER_DEEP = 'var(--paper-200)';
const BRASS = 'var(--brass-500)';
const BRASS_LIGHT = 'var(--brass-300)';
const VERMILION = 'var(--vermilion-600)';
const KRAFT = 'var(--kraft-400)';
const INK = 'var(--ink-800)';

export const ACTION_TOTEM_FILLS: Record<ActionIconName, ReactNode> = {
  void: (
    <>
      <path d="M6.5 3.5h11V9l-3 2-2.5-2-2.5 2.5-3-1.5z" fill={PAPER} />
      <path d="M6.5 13.5l3 1.5 2.5-2.5 2.5 2 3-2v8h-11z" fill={PAPER} />
      <path d="M6.5 10l3 1.5 2.5-2.5 2.5 2 3-2v3.5l-3 2-2.5-2-2.5 2.5-3-1.5z" fill={VERMILION} />
    </>
  ),
  peek: (
    <>
      <path d="M15.77 13.5 17 20.5H7l1.23-7A5.5 5.5 0 1 1 15.77 13.5z" fill={BRASS} />
      <circle cx="12" cy="9.5" r="2.4" fill={PAPER} />
    </>
  ),
  intercept: (
    <>
      <path d="M2.5 6.5h8V12h-8z" fill={PAPER} />
      <circle cx="16" cy="3.4" r="1.4" fill={BRASS} />
    </>
  ),
  consign: (
    <>
      <path d="M2.5 4.5h9V11h-9z" fill={PAPER} />
      <circle cx="18" cy="8" r="2.4" fill={BRASS} />
      <path d="M13.5 18.5a4.5 4.5 0 0 1 9 0z" fill={BRASS} />
    </>
  ),
  cancelRecv: (
    <>
      <circle cx="12" cy="12" r="9" fill={PAPER} />
      <circle cx="12" cy="12" r="9" fill="none" stroke={VERMILION} strokeWidth={2.6} />
      <path d="M7.5 9.5h9v6h-9z" fill={PAPER_DEEP} />
      <path d="m5.6 5.6 12.8 12.8" stroke={VERMILION} strokeWidth={2.6} strokeLinecap="round" />
    </>
  ),
  lock: (
    <>
      <path d="M8 8l2.5-3.5h3L16 8v13H8z" fill={BRASS} />
      <circle cx="12" cy="7.3" r="0.9" fill={PAPER} />
    </>
  ),
  swap: (
    <>
      <rect x="2" y="5" width="6.5" height="14" rx="1.2" fill={PAPER} />
      <rect x="15.5" y="5" width="6.5" height="14" rx="1.2" fill={BRASS} />
    </>
  ),
  burn: (
    <>
      <path d="M12 2.5c.5 3.5 5.5 6 5.5 13a5.5 5.5 0 0 1-11 0c0-3 1.5-4.5 2.7-6.3.4 1.6 1.2 2.2 2 1.8.7-2 .8-6 .8-8.5z" fill={VERMILION} />
      <path d="M12 20a2.6 2.6 0 0 1-2.6-2.6c0-1.4 1.4-2.2 2.6-4 1.2 1.8 2.6 2.6 2.6 4A2.6 2.6 0 0 1 12 20z" fill={BRASS_LIGHT} />
    </>
  ),
  divert: (
    <>
      <circle cx="6.5" cy="13" r="2.1" fill={PAPER} />
      <path d="M2.6 21a3.9 3.9 0 0 1 7.8 0z" fill={PAPER} />
      <circle cx="17.5" cy="13" r="2.1" fill={BRASS} />
      <path d="M13.6 21a3.9 3.9 0 0 1 7.8 0z" fill={BRASS} />
    </>
  ),
  resupply: (
    <>
      <path d="M8.5 11.5v-8h7v8z" fill={PAPER} />
      <path d="M3.5 11.5h17v9h-17z" fill={BRASS_LIGHT} />
    </>
  ),
  dossier: (
    <>
      <path d="M3 7a1.5 1.5 0 0 1 1.5-1.5H9L11 8h8.5A1.5 1.5 0 0 1 21 9.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z" fill={KRAFT} />
      <circle cx="12" cy="14" r="2.6" fill={VERMILION} />
    </>
  ),
  rummage: (
    <>
      <path d="M7 2.5h14.5v12H7z" fill={PAPER_DEEP} />
      <circle cx="9.5" cy="13.5" r="5.2" fill={PAPER} />
    </>
  ),
  probe: <path d="M4.5 4h15A2 2 0 0 1 21.5 6v8a2 2 0 0 1-2 2H11l-4.5 4v-4h-2A2 2 0 0 1 2.5 14V6A2 2 0 0 1 4.5 4z" fill={PAPER} />,
  commission: (
    <>
      <path d="M13.7 7.1l4.8-4.8 3.2 3.2-4.8 4.8z" fill={INK} />
      <path d="M7.4 13.5l6.3-6.4 3.2 3.2-6.4 6.3z" fill={BRASS} />
      <path d="M4 20l3.4-6.5 3.1 3.1z" fill={PAPER} />
    </>
  ),
  notice: (
    <>
      <path d="M7.8 15.2l.8 4.3H11l-.6-3.2z" fill={PAPER} />
      <path d="M3 9.5v5h4l8.5 4.5V5L7 9.5z" fill={BRASS} />
    </>
  ),
  skip: (
    <>
      <circle cx="12" cy="4.6" r="2" fill={PAPER} />
      <g fill="none" stroke={BRASS} strokeWidth={2.6} strokeLinecap="round">
        <path d="M12 6.6v13.9M8.2 9.6h7.6" />
        <path d="M3.5 14c0 4 3.6 6.5 8.5 6.5s8.5-2.5 8.5-6.5" />
      </g>
    </>
  ),
  wager: (
    <>
      <path d="M12 2.5 20 7l-8 4.5L4 7z" fill={PAPER} />
      <path d="M4 7l8 4.5v10L4 17z" fill={BRASS} />
      <path d="M20 7l-8 4.5v10l8-4.5z" fill={BRASS_LIGHT} />
    </>
  ),
  rebalance: (
    <>
      <path d="M1.8 14.5h5.4a2.7 2.7 0 0 1-5.4 0zM16.8 14.5h5.4a2.7 2.7 0 0 1-5.4 0z" fill={BRASS} />
      <circle cx="12" cy="4" r="1.3" fill={PAPER} />
    </>
  ),
  fog: (
    <>
      <path d="M6.5 14.5a3.6 3.6 0 0 1 .3-7.2 5.2 5.2 0 0 1 9.9 1.2 3.1 3.1 0 0 1 .8 6z" fill={PAPER} />
      <g fill="none" stroke={BRASS} strokeWidth={2.6} strokeLinecap="round">
        <path d="M3.5 18h11M17.5 18h3M7 21.5h13.5" />
      </g>
    </>
  ),
};

/** 功能牌線條圖示：24 px 網格、1.5 px 線寬、圓角端點、currentColor */
export function ActionIcon(props: { action: ActionIconName; size?: number; title?: string; className?: string }) {
  const { action, size = 24, title, className } = props;
  return (
    <svg
      className={className ? `fa-icon fa-icon--action ${className}` : 'fa-icon fa-icon--action'}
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
      {ACTION_ICON_SHAPES[action]}
    </svg>
  );
}
