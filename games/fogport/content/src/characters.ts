import type { ActiveEffect, ActiveSkill, CharacterDef, MissionId, PassiveEffect, PassiveSkill, RulesetKey, Timing } from './types';

/** 主動技能的使用時機：依效果決定，兩套規則組可不同 */
const ACTIVE_TIMING: Record<ActiveEffect, Record<RulesetKey, Timing>> = {
  peekXmit: { brisk: ['xmit'], classic: ['xmit', 'arrive'] },
  giveDraw: { brisk: 'main', classic: 'main' },
  skipSelf: { brisk: ['xmit'], classic: ['xmit'] },
  idPeek: { brisk: 'main', classic: 'main' },
  lookHand: { brisk: 'main', classic: 'main' },
  cleanse: { brisk: 'main', classic: 'main' },
  recall: { brisk: 'main', classic: 'main' },
  reverse: { brisk: ['xmit'], classic: ['xmit'] },
  discardVoid: { brisk: ['card', 'xmit', 'recv'], classic: ['card', 'xmit', 'arrive', 'recv'] },
  adjIntercept: { brisk: ['recv'], classic: ['recv'] },
  trade: { brisk: 'main', classic: 'main' },
  rush: { brisk: ['xmit'], classic: ['xmit'] },
  returnRecv: { brisk: ['recv'], classic: ['recv'] },
  blockOther: { brisk: ['xmit'], classic: ['xmit'] },
  broadcast: { brisk: ['xmit'], classic: ['xmit', 'arrive'] },
  draw: { brisk: 'main', classic: 'main' },
  steal: { brisk: 'main', classic: 'main' },
  burnPay: { brisk: 'main', classic: 'main' },
};

function act(id: string, effect: ActiveEffect, brisk: 'covert' | 'overt', classicLimited = false): ActiveSkill {
  return { id, kind: 'active', effect, timing: ACTIVE_TIMING[effect], brisk, classicLimited };
}

function pas(id: string, effect: PassiveEffect): PassiveSkill {
  return { id, kind: 'passive', effect };
}

function char(id: string, skills: CharacterDef['skills'], mission: MissionId, classicHidden: boolean): CharacterDef {
  return { id, skills, mission, classicHidden };
}

/** 21 位人物：輕快 7 人 × 抽 3 張所需的最少數量（CONTENT.md §5） */
export const CHARACTERS: CharacterDef[] = [
  char('h01', [act('h01.tap', 'peekXmit', 'covert'), pas('h01.ear', 'openDraw')], 'open3', true),
  char('h02', [act('h02.shift', 'giveDraw', 'overt'), pas('h02.stock', 'lowHand')], 'hand7', false),
  char('h03', [act('h03.encore', 'skipSelf', 'covert'), pas('h03.applause', 'voidedDraw')], 'mixed', true),
  char('h04', [act('h04.note', 'idPeek', 'overt', true), pas('h04.wreath', 'mourn')], 'outlast', false),
  char('h05', [act('h05.scoop', 'lookHand', 'covert'), pas('h05.byline', 'freeDir')], 'senders4', true),
  char('h06', [act('h06.dress', 'cleanse', 'covert', true), pas('h06.triage', 'forgeryDraw')], 'clean5', false),
  char('h07', [act('h07.pawn', 'recall', 'overt'), pas('h07.haggle', 'rejectDraw')], 'compound2', false),
  char('h08', [act('h08.helm', 'reverse', 'overt'), pas('h08.manifest', 'courierLock')], 'courier3', false),
  char('h09', [act('h09.strike', 'discardVoid', 'covert'), pas('h09.carbon', 'compoundDraw')], 'balance', true),
  char('h10', [act('h10.tail', 'adjIntercept', 'covert'), pas('h10.hunch', 'rejectDraw')], 'elimBy', true),
  char('h11', [act('h11.pour', 'trade', 'overt'), pas('h11.regulars', 'lowHand')], 'pairs', false),
  char('h12', [act('h12.detain', 'rush', 'overt'), pas('h12.seize', 'forgeryDraw')], 'forgeryPair', false),
  char('h13', [act('h13.exit', 'returnRecv', 'covert'), pas('h13.fans', 'voidedDraw')], 'open3', true),
  char('h14', [act('h14.alley', 'blockOther', 'overt'), pas('h14.fare', 'rejectDraw')], 'courier3', false),
  char('h15', [act('h15.air', 'broadcast', 'covert'), pas('h15.band', 'openDraw')], 'senders4', true),
  char('h16', [act('h16.bouquet', 'draw', 'overt'), pas('h16.vigil', 'mourn')], 'outlast', false),
  char('h17', [act('h17.riff', 'steal', 'covert'), pas('h17.coda', 'legacy')], 'elimBy', true),
  char('h18', [act('h18.ledger', 'burnPay', 'overt', true), pas('h18.audit', 'compoundDraw')], 'compound2', false),
  char('h19', [act('h19.survey', 'rush', 'covert'), pas('h19.compass', 'freeDir')], 'selfSend', true),
  char('h20', [act('h20.watch', 'peekXmit', 'overt'), pas('h20.beacon', 'legacy')], 'selfSend', false),
  char('h21', [act('h21.light', 'trade', 'covert'), pas('h21.tray', 'courierLock')], 'mixed', true),
];

const CHAR_INDEX = new Map(CHARACTERS.map((c) => [c.id, c]));

export function characterDef(id: string): CharacterDef {
  const c = CHAR_INDEX.get(id);
  if (!c) throw new Error(`unknown character ${id}`);
  return c;
}

export function activeSkill(c: CharacterDef): ActiveSkill | null {
  return (c.skills.find((s) => s.kind === 'active') as ActiveSkill | undefined) ?? null;
}

export function passiveSkill(c: CharacterDef): PassiveSkill | null {
  return (c.skills.find((s) => s.kind === 'passive') as PassiveSkill | undefined) ?? null;
}

export function skillDef(id: string): ActiveSkill | PassiveSkill {
  const c = characterDef(id.split('.')[0]!);
  const s = c.skills.find((x) => x.id === id);
  if (!s) throw new Error(`unknown skill ${id}`);
  return s;
}
