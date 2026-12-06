import {
  canonical,
  seatViewer,
  type AchievementDef,
  type GameModule,
  type Pending,
  type PlayerFieldDef,
  type RulesetDef,
  type SeatId,
  type StatKeyDef,
} from '@platform/game-sdk';
import { CARD_IMPLS } from './cards/index';
import { handle, run, setup } from './engine';
import { installImpls } from './impls';
import { legal, timeoutCommand } from './legal';
import { PARAMS } from './params';
import { sampleWorld } from './sample';
import { commandSchema, optionsSchema } from './schema';
import type { FCmd, FEvent, FState, FView } from './types';
import { SKILL_IMPLS } from './skills/index';
import { hiddenFacts, redact, view } from './view';

// 實作表在這裡安裝一次（impls.ts 不直接匯入 cards／skills，避免循環匯入）
installImpls(CARD_IMPLS, SKILL_IMPLS);

export const RULES_VERSION = '2';

export const QUICK_PHRASES = ['trust', 'suspect', 'help', 'sorry', 'thanks', 'gg', 'hurry', 'wait'] as const;

export const PLAYER_FIELDS: readonly PlayerFieldDef[] = [
  {
    key: 'gender',
    options: ['male', 'female'],
    labelKey: 'fogport.field.gender',
    hintKey: 'fogport.field.gender.hint',
  },
];

export const STAT_KEYS: readonly StatKeyDef[] = [
  { key: 'faction', kind: 'category', labelKey: 'fogport.stat.faction' },
  { key: 'character', kind: 'category', labelKey: 'fogport.stat.character' },
];

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  {
    id: 'wins',
    nameKey: 'fogport.ach.wins',
    descriptionKey: 'fogport.ach.wins.desc',
    categories: ['versus', 'other'],
    counter: { kind: 'count', when: { result: 'win' } },
    tiers: [1, 10, 50],
  },
  {
    id: 'winning-streak',
    nameKey: 'fogport.ach.winning-streak',
    descriptionKey: 'fogport.ach.winning-streak.desc',
    categories: ['versus', 'other'],
    counter: { kind: 'streak', when: { result: 'win' } },
    tiers: [2, 3, 5],
  },
  {
    id: 'tide-agent',
    nameKey: 'fogport.ach.tide-agent',
    descriptionKey: 'fogport.ach.tide-agent.desc',
    categories: ['versus', 'other'],
    counter: { kind: 'count', when: { stat: 'faction', equals: 'tide' } },
    tiers: [3, 15, 50],
  },
  {
    id: 'amber-agent',
    nameKey: 'fogport.ach.amber-agent',
    descriptionKey: 'fogport.ach.amber-agent.desc',
    categories: ['versus', 'other'],
    counter: { kind: 'count', when: { stat: 'faction', equals: 'amber' } },
    tiers: [3, 15, 50],
  },
  {
    id: 'drifter-agent',
    nameKey: 'fogport.ach.drifter-agent',
    descriptionKey: 'fogport.ach.drifter-agent.desc',
    categories: ['versus', 'other'],
    counter: { kind: 'count', when: { stat: 'faction', equals: 'drifter' } },
    tiers: [3, 15, 50],
  },
];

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
    // 回應窗口與詢問窗口對外都是 respond：不洩漏這是哪一種（ENGINE_DESIGN §2.9 紅線 5）
    case 'window':
    case 'offer':
      return d.seats
        .filter((seat) => !d.subs[seat])
        .map((seat) => ({ seat, kind: 'respond', window: 'response' as const, windowId: d.id, timeoutClass: 'response' as const }));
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

export const fogport: GameModule<FState, FCmd, FView, FEvent> & { legal: typeof legal } = {
  id: 'fogport',
  rulesVersion: RULES_VERSION,
  rulesets: RULESETS,
  playerFields: PLAYER_FIELDS,
  statKeys: STAT_KEYS,
  achievements: ACHIEVEMENTS,
  resume: 'suspend',
  quickPhrases: QUICK_PHRASES,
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
