import { isValidElement, type ReactNode } from 'react';
import { fogport, legal } from '@fogport/rules';
import { seatViewer } from '@platform/game-sdk';
import type { TableProps } from '@platform/ui-kit';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  return {
    ...actual,
    useId: () => ':r0:',
    useState: (init: unknown) => [typeof init === 'function' ? (init as () => unknown)() : init, () => {}],
    useRef: (init: unknown) => ({ current: init }),
    useMemo: (fn: () => unknown) => fn(),
    useCallback: (fn: unknown) => fn,
    useEffect: () => {},
  };
});

vi.mock('@platform/ui-kit', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@platform/ui-kit')>();
  return {
    ...actual,
    useCountdown: () => 0,
  };
});

const { TimerRing } = await import('@platform/ui-kit');
const { FogportTable } = await import('./Table');

type TimerRingProps = { remaining: number | null; total: number; bank?: number; bankTotal?: number; size?: number };

function collectTimerRings(node: ReactNode): TimerRingProps[] {
  if (node === null || node === undefined || typeof node === 'boolean' || typeof node === 'string' || typeof node === 'number') return [];
  if (Array.isArray(node)) return node.flatMap(collectTimerRings);
  if (!isValidElement(node)) return [];
  const { type, props } = node as { type: unknown; props: Record<string, unknown> };
  if (type === TimerRing) return [props as unknown as TimerRingProps];
  if (typeof type === 'function') return collectTimerRings((type as (p: unknown) => ReactNode)(props));
  return collectTimerRings(props.children as ReactNode);
}

function makeTableProps(
  s: ReturnType<typeof fogport.setup>,
  overrides: Partial<TableProps<ReturnType<typeof fogport.view>, Parameters<typeof fogport.apply>[2], never>> = {},
): TableProps<ReturnType<typeof fogport.view>, Parameters<typeof fogport.apply>[2], never> {
  const view = fogport.view(s, seatViewer(0));
  return {
    view,
    viewer: seatViewer(0),
    legal: legal(view, 0),
    pending: fogport.pending(s).filter((p) => p.seat === 0),
    deadlines: { 0: 1000, 1: 1000, 2: 1000 },
    banks: { 0: 12_000, 1: 24_000, 2: 36_000 },
    timeBankMs: 45_000,
    events: [],
    eventSeq: 0,
    queued: null,
    seats: [0, 1, 2].map((seat) => ({
      seat,
      name: `P${seat}`,
      userId: `u${seat}`,
      bot: null,
      connected: true,
      autopilot: false,
      left: false,
    })),
    locale: 'zh-TW',
    t: (k) => k,
    serverNow: () => 2000,
    send: async () => ({ ok: true }),
    mode: 'live',
    ...overrides,
  };
}

describe('timeBankMs 傳遞至所有 TimerRing（MATCH-43）', () => {
  it('Seat、MyArea 與 PickPanel 皆把 timeBankMs 傳給 TimerRing 的 bankTotal', () => {
    const s = fogport.setup('fogport/brisk@1', {}, 3, new Uint8Array(32).fill(1));
    const props = makeTableProps(s);
    const rings = collectTimerRings(FogportTable(props));

    // Seat(1), Seat(2), MyArea(0), PickPanel(0) 共 4 個計時環
    expect(rings).toHaveLength(4);
    for (const r of rings) {
      expect(r.bankTotal).toBe(45_000);
    }
    expect(rings.map((r) => ({ size: r.size, bank: r.bank, bankTotal: r.bankTotal }))).toEqual([
      { size: 30, bank: 24_000, bankTotal: 45_000 },
      { size: 30, bank: 36_000, bankTotal: 45_000 },
      { size: 44, bank: 12_000, bankTotal: 45_000 },
      { size: 40, bank: 12_000, bankTotal: 45_000 },
    ]);
  });

  it('QuestionPanel 也把 bank 與 timeBankMs 傳給 TimerRing', () => {
    let s = fogport.setup('fogport/brisk@1', {}, 3, new Uint8Array(32).fill(1));
    while (s.decision?.k === 'pick') {
      const seat = s.decision.waiting[0]!;
      const cmd = legal(fogport.view(s, seatViewer(seat)), seat)[0]!;
      const r = fogport.apply(s, seat, cmd);
      if (!r.ok) throw new Error(r.code);
      s = r.state;
    }
    const baseView = fogport.view(s, seatViewer(0));
    const choiceView = {
      ...baseView,
      decision: {
        k: 'choose' as const,
        seat: 0,
        q: { q: 'option' as const, label: 'generic', options: ['a', 'b'] },
        then: null,
      },
    };
    const props = makeTableProps(s, {
      view: choiceView,
      legal: [{ t: 'choose', pick: ['a'] }, { t: 'choose', pick: ['b'] }],
      timeBankMs: 90_000,
    });
    const rings = collectTimerRings(FogportTable(props));

    // 僅座位 0 行動中：MyArea(0, size 44) 與 QuestionPanel(0, size 40)
    expect(rings.map((r) => ({ size: r.size, bank: r.bank, bankTotal: r.bankTotal }))).toEqual([
      { size: 44, bank: 12_000, bankTotal: 90_000 },
      { size: 40, bank: 12_000, bankTotal: 90_000 },
    ]);
  });
});
