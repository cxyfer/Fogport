import { canonical, seatViewer, type GameModule, type Pending, type RulesetDef, type SeatId } from '@platform/game-sdk';
import { handle, run, setup } from './engine';
import { legal, timeoutCommand } from './legal';
import { PARAMS } from './params';
import { sampleWorld } from './sample';
import { commandSchema, optionsSchema } from './schema';
import type { FCmd, FEvent, FState, FView } from './types';
import { hiddenFacts, redact, view } from './view';

export const RULES_VERSION = '1';

export const RULESETS: RulesetDef[] = Object.values(PARAMS).map((p) => ({
  id: p.id,
  family: p.family,
  nameKey: `fogport.ruleset.${p.key}`,
  seats: { ...p.seats },
  options: optionsSchema,
  rankedEligible: true,
}));

function pending(s: FState): Pending[] {
  const d = s.decision;
  if (s.end || !d) return [];
  switch (d.k) {
    case 'pick':
      return d.waiting.map((seat) => ({ seat, kind: 'pick', timeoutClass: 'decision' }));
    case 'window':
      return d.seats
        .filter((seat) => !d.subs[seat])
        .map((seat) => ({ seat, kind: 'respond', window: 'response', windowId: d.id, timeoutClass: 'response' }));
    case 'main':
      return [{ seat: d.seat, kind: 'main', timeoutClass: 'turn' }];
    default:
      return [{ seat: d.seat, kind: d.k, timeoutClass: 'decision' }];
  }
}

const err = (code: string) => ({ ok: false as const, code, messageKey: `fogport.err.${code}` });

function apply(s: FState, seat: SeatId, cmd: FCmd) {
  if (s.end) return err('game-over');
  if (!Number.isInteger(seat) || seat < 0 || seat >= s.n) return err('not-pending');
  if (!pending(s).some((p) => p.seat === seat)) return err('not-pending');
  const parsed = commandSchema.safeParse(cmd);
  if (!parsed.success) return err('bad-command');
  const key = canonical(parsed.data);
  // 合法性一律由行動者自己的 view 決定，錯誤碼不帶任何隱藏資訊（P-SEC-02）
  const t = parsed.data.t;
  if (!legal(view(s, seatViewer(seat)), seat).some((c) => c.t === t && canonical(c) === key)) return err('illegal');
  const next = structuredClone(s);
  const events: FEvent[] = [];
  handle(next, seat, parsed.data, events);
  run(next, events);
  return { ok: true as const, state: next, events };
}

export const fogport: GameModule<FState, FCmd, FView, FEvent> = {
  id: 'fogport',
  rulesVersion: RULES_VERSION,
  rulesets: RULESETS,
  commandSchema,
  setup,
  pending,
  apply,
  view,
  redact,
  legal,
  onTimeout: (s, p) => timeoutCommand(view(s, seatViewer(p.seat)), p.seat),
  outcome: (s) => s.end?.outcome ?? null,
  hiddenFacts,
  sampleWorld,
};
