import type {
  Actor,
  ActionId,
  BriskForm,
  BriskSkill,
  BriskState,
  CharacterDef,
  CharacterId,
  ClassicSkill,
  Gender,
  IntelFilter,
  MissionDef,
  MissionSpec,
  RulesetKey,
  SkillDef,
  SkillEffect,
  SkillTiming,
  SkillUses,
  TriggerId,
  TurnScope,
} from './types';

// 人物、技能與暗線使命的資料。每個技能與任務對應 ORIGINAL_MAP.md §5.1（輕快）／§5.2（經典）的一列；
// 本檔只放資料與結構，行為由規則引擎依 effect 實作。

interface Extra {
  turn?: TurnScope;
  actor?: Actor;
  cards?: ActionId[];
  intel?: IntelFilter;
  sentBySelf?: boolean;
  forced?: boolean;
  uses?: SkillUses;
}

function core(id: string, kind: SkillDef['kind'], effect: SkillEffect, timing: SkillTiming, triggers: TriggerId[], x: Extra) {
  return {
    id,
    character: id.slice(0, 3) as CharacterId,
    kind,
    effect,
    timing,
    triggers,
    turn: x.turn ?? 'any',
    actor: x.actor ?? 'self',
    ...(x.cards ? { cards: x.cards } : {}),
    ...(x.intel ? { intel: x.intel } : {}),
    ...(x.sentBySelf ? { sentBySelf: true } : {}),
    forced: x.forced ?? false,
    ...(x.uses ? { uses: { ...x.uses } } : {}),
  };
}

// ───────────── 輕快技能 ─────────────
// 隱（covert）：人物翻開時發動，發動後蓋起；顯（overt）：人物蓋著時發動，發動後翻開；
// fixed：沒有狀態切換。輕快的技能都不能被回應（K11）：主動技能也直接結算，不放上結算堆疊。

const briskRequires = (s: BriskState): BriskSkill['requires'] => (s === 'overt' ? 'covered' : 'open');

const bA = (id: string, state: BriskState, effect: SkillEffect, timing: SkillTiming, x: Extra = {}): BriskSkill => ({
  ...core(id, 'active', effect, timing, [], x),
  ruleset: 'brisk',
  state,
  requires: briskRequires(state),
  respondable: false,
});

const bT = (id: string, state: BriskState, effect: SkillEffect, triggers: TriggerId[], x: Extra = {}): BriskSkill => ({
  ...core(id, 'trigger', effect, [], triggers, x),
  ruleset: 'brisk',
  state,
  requires: briskRequires(state),
  respondable: false,
});

const bM = (id: string, state: BriskState, effect: SkillEffect, triggers: TriggerId[], x: Extra = {}): BriskSkill => ({
  ...core(id, 'modifier', effect, [], triggers, x),
  ruleset: 'brisk',
  state,
  requires: briskRequires(state),
  respondable: false,
});

// ───────────── 經典技能 ─────────────
// covered（●）：蓋著時可用，用後翻開，可被回應；open（○）：翻開時才有效，不能被回應；
// limited（◎）：限定，整局一次，翻開時才可用，不能被回應。

type ClassicMark = 'covered' | 'open' | 'limited';

const classicBase = (mark: ClassicMark) => ({
  ruleset: 'classic' as const,
  requires: mark === 'covered' ? ('covered' as const) : ('open' as const),
  limited: mark === 'limited',
  respondable: mark === 'covered',
});

const kA = (id: string, mark: ClassicMark, effect: SkillEffect, timing: SkillTiming, x: Extra = {}): ClassicSkill => ({
  ...core(id, 'active', effect, timing, [], x),
  ...classicBase(mark),
});

const kT = (id: string, mark: ClassicMark, effect: SkillEffect, triggers: TriggerId[], x: Extra = {}): ClassicSkill => ({
  ...core(id, 'trigger', effect, [], triggers, x),
  ...classicBase(mark),
});

const kM = (id: string, mark: ClassicMark, effect: SkillEffect, triggers: TriggerId[], x: Extra = {}): ClassicSkill => ({
  ...core(id, 'modifier', effect, [], triggers, x),
  ...classicBase(mark),
});

// ───────────── 暗線使命 ─────────────

const mission = (id: string, ruleset: RulesetKey, spec: MissionSpec, provisional = false, rescueInvalidates = false): MissionDef => ({
  id: `${id}.${ruleset}`,
  spec,
  provisional,
  ...(rescueInvalidates ? { rescueInvalidates: true } : {}),
});

const intelCount = (filter: 'any' | 'real' | 'tide' | 'amber', min: number, max?: number): MissionSpec => ({
  type: 'intelCount',
  filter,
  min,
  ...(max !== undefined ? { max } : {}),
});
const campsOut: MissionSpec = { type: 'campsEliminated', factions: ['amber', 'tide'] };
const handSet: MissionSpec = { type: 'handSet', tide: 3, amber: 3 };
const kills = (victim: Extract<MissionSpec, { type: 'eliminations' }>['victim'], extra: Partial<Extract<MissionSpec, { type: 'eliminations' }>> = {}): MissionSpec => ({
  type: 'eliminations',
  victim,
  min: 1,
  byYou: true,
  ...extra,
});

// ───────────── 人物 ─────────────

interface CharInput {
  id: CharacterId;
  gender: Gender;
  form: BriskForm;
  formProvisional?: boolean;
  brisk: BriskSkill[];
  classic: ClassicSkill[];
  missionBrisk: MissionDef;
  missionClassic: MissionDef | null;
  loseAtIntel?: number;
}

const char = (c: CharInput): CharacterDef => ({
  id: c.id,
  gender: c.gender,
  classicHidden: Number(c.id.slice(1)) <= 10,
  briskForm: c.form,
  briskFormProvisional: c.formProvisional ?? false,
  ...(c.loseAtIntel !== undefined ? { loseAtIntel: c.loseAtIntel } : {}),
  skills: { brisk: c.brisk, classic: c.classic },
  missions: { brisk: c.missionBrisk, classic: c.missionClassic },
});

/** 25 位人物，兩個規則組共用；輕快每人 2 個技能，經典 3 個（c01、c16 為 4 個，c03、c09、c15 為 2 個） */
export const CHARACTERS: CharacterDef[] = [
  char({
    id: 'c01',
    gender: 'female',
    form: 'fixed',
    brisk: [bM('c01.b1', 'fixed', 'intelAsCard', []), bM('c01.b2', 'fixed', 'probeShield', ['cardTargeted'], { cards: ['probe', 'commission'] })],
    classic: [
      kT('c01.k1', 'covered', 'flipDrawWhenTargeted', ['cardTargeted'], { cards: ['probe', 'lock'] }),
      kM('c01.k2', 'open', 'probeBluff', ['cardTargeted'], { cards: ['probe'] }),
      kT('c01.k3', 'open', 'legacyIntel', ['eliminated']),
      kA('c01.k4', 'limited', 'selfForgeryDraw', ['anyTime']),
    ],
    missionBrisk: mission('c01', 'brisk', { type: 'handCountOnOut', filter: 'any', min: 5 }),
    missionClassic: mission('c01', 'classic', { type: 'handCountOnOut', filter: 'amber', min: 3 }),
  }),
  char({
    id: 'c02',
    gender: 'male',
    form: 'fixed',
    brisk: [bA('c02.b1', 'fixed', 'raidHandsReturn', ['mainStart'], { turn: 'own' }), bA('c02.b2', 'fixed', 'swapRealIntelAtRecv', ['recv'], { actor: 'other' })],
    classic: [
      kT('c02.k1', 'covered', 'flipDrawWhenTargeted', ['cardTargeted'], { cards: ['probe', 'lock'] }),
      kA('c02.k2', 'open', 'coverAndMutualPeek', ['anyTime']),
      kA('c02.k3', 'limited', 'revealBothIdentities', ['anyTime']),
    ],
    missionBrisk: mission('c02', 'brisk', intelCount('amber', 3), true),
    missionClassic: mission('c02', 'classic', intelCount('amber', 3)),
  }),
  char({
    id: 'c03',
    gender: 'female',
    form: 'state',
    brisk: [bA('c03.b1', 'covert', 'reloadByDiscard', ['anyTime'], { turn: 'own' }), bA('c03.b2', 'overt', 'snipeOneIntel', ['anyTime'], { turn: 'other' })],
    classic: [kA('c03.k1', 'covered', 'snipeThreeIntel', ['anyTime']), kA('c03.k2', 'limited', 'snipeAnyIntel', ['anyTime'])],
    missionBrisk: mission('c03', 'brisk', kills('withoutRealIntel'), true),
    missionClassic: mission('c03', 'classic', kills('withoutRealIntel'), true),
  }),
  char({
    id: 'c04',
    gender: 'male',
    form: 'state',
    brisk: [bA('c04.b1', 'covert', 'counterBurnAtRecv', ['recv'], { actor: 'other' }), bA('c04.b2', 'overt', 'takeOverRecv', ['recv'], { actor: 'other' })],
    classic: [
      kA('c04.k1', 'covered', 'asIntercept', ['xmit'], { turn: 'other' }),
      kT('c04.k2', 'open', 'counterInterceptSwap', ['cardPlayed'], { actor: 'other', cards: ['intercept', 'swap'] }),
      kT('c04.k3', 'limited', 'pickOffColorAfterIntercept', ['intelAccepted']),
    ],
    missionBrisk: mission('c04', 'brisk', intelCount('tide', 3), true),
    missionClassic: mission('c04', 'classic', intelCount('tide', 3)),
  }),
  char({
    id: 'c05',
    gender: 'male',
    form: 'state',
    brisk: [bT('c05.b1', 'covert', 'pickDiscardAsIntel', ['intelAccepted']), bT('c05.b2', 'overt', 'sacrificeBottomIntel', ['turnEnd'], { turn: 'own' })],
    classic: [
      kT('c05.k1', 'covered', 'drawSixReturnTwo', ['cardVoided']),
      kT('c05.k2', 'open', 'forgeryScatter', ['forgeryGained']),
      kA('c05.k3', 'limited', 'unrespondableCards', ['anyTime'], { turn: 'own' }),
    ],
    missionBrisk: mission('c05', 'brisk', handSet, true),
    missionClassic: mission('c05', 'classic', handSet),
  }),
  char({
    id: 'c06',
    gender: 'female',
    form: 'state',
    brisk: [
      bT('c06.b1', 'covert', 'ambushHandSteal', ['turnEnd'], { turn: 'own' }),
      bT('c06.b2', 'overt', 'forgeryOnRealAccept', ['intelAccepted'], { turn: 'other', actor: 'other', intel: 'real' }),
    ],
    classic: [
      kA('c06.k1', 'covered', 'returnIntelToDeck', ['anyTime']),
      kT('c06.k2', 'open', 'plantForgeriesOnOut', ['eliminated'], { actor: 'other' }),
      kA('c06.k3', 'limited', 'forceLockOther', ['anyTime'], { turn: 'other' }),
    ],
    missionBrisk: mission('c06', 'brisk', kills('any', { viaSkill: 'c06.b2' }), true),
    missionClassic: mission('c06', 'classic', campsOut),
  }),
  char({
    id: 'c07',
    gender: 'male',
    form: 'fixed',
    brisk: [bM('c07.b1', 'fixed', 'rummageReach', [], { cards: ['rummage', 'void', 'divert'] }), bT('c07.b2', 'fixed', 'dyingHandIntel', ['eliminated'])],
    classic: [
      kA('c07.k1', 'covered', 'voidAnyCard', ['card'], { actor: 'any' }),
      kT('c07.k2', 'open', 'coverOnAccept', ['intelAccepted'], { forced: true }),
      kA('c07.k3', 'limited', 'seizeVoid', ['card'], { actor: 'other', cards: ['void'] }),
    ],
    missionBrisk: mission('c07', 'brisk', { type: 'all', of: [intelCount('real', 3), { type: 'noEliminations' }] }),
    missionClassic: mission('c07', 'classic', { type: 'handCount', filter: { action: 'void' }, min: 4 }),
  }),
  char({
    id: 'c08',
    gender: 'female',
    form: 'state',
    brisk: [
      bT('c08.b1', 'covert', 'drawOnVoidPeek', ['cardPlayed'], { actor: 'other', cards: ['void', 'peek'] }),
      bA('c08.b2', 'overt', 'quickPeekIntel', ['anyTime'], { turn: 'other' }),
    ],
    classic: [
      kA('c08.k1', 'covered', 'quickPeekDraw', ['xmit', 'arrive']),
      kT('c08.k2', 'open', 'coverOnVoidPeek', ['cardPlayed'], { actor: 'any', cards: ['peek', 'void'] }),
      kA('c08.k3', 'limited', 'shieldSentIntel', ['anyTime'], { turn: 'own' }),
    ],
    missionBrisk: mission('c08', 'brisk', intelCount('tide', 3), true),
    missionClassic: mission('c08', 'classic', intelCount('tide', 3)),
  }),
  char({
    id: 'c09',
    gender: 'female',
    form: 'state',
    formProvisional: true,
    brisk: [bA('c09.b1', 'overt', 'bloodBurst', ['anyTime']), bT('c09.b2', 'fixed', 'witherEachTurn', ['turnEnd'], { turn: 'own', forced: true })],
    classic: [kA('c09.k1', 'covered', 'bloodRose', ['anyTime']), kA('c09.k2', 'limited', 'kissForgeryCourier', ['anyTime'], { turn: 'own' })],
    missionBrisk: mission('c09', 'brisk', { type: 'eliminations', victim: 'withRealIntel', min: 2, byYou: false }),
    missionClassic: mission('c09', 'classic', kills('withRealIntel3')),
  }),
  char({
    id: 'c10',
    gender: 'female',
    form: 'fixed',
    brisk: [
      bM('c10.b1', 'fixed', 'drawFourOrEndDraw', ['drawStep', 'turnEnd'], { turn: 'own' }),
      bA('c10.b2', 'fixed', 'takeForgeryInstead', ['recv'], { turn: 'other', actor: 'other', intel: 'forgery' }),
    ],
    classic: [
      kA('c10.k1', 'covered', 'pullHandsGiveDraw', ['anyTime']),
      kT('c10.k2', 'open', 'lastGambit', ['eliminated']),
      kM('c10.k3', 'limited', 'deepLook', ['eliminated']),
    ],
    missionBrisk: mission('c10', 'brisk', { type: 'selfOutOrder', rank: 'secondOrLater' }, true),
    missionClassic: mission('c10', 'classic', { type: 'selfOutOrder', rank: 'secondOrLater' }),
  }),
  char({
    id: 'c11',
    gender: 'male',
    form: 'state',
    brisk: [
      bT('c11.b1', 'covert', 'drawWhenTargeted', ['cardTargeted'], { cards: ['probe', 'lock', 'divert', 'rummage'] }),
      bA('c11.b2', 'overt', 'exposeAndHandoff', ['arrive'], { turn: 'other' }),
    ],
    classic: [
      kT('c11.k1', 'open', 'lockAnyoneAtStart', ['turnStart'], { turn: 'own' }),
      kT('c11.k2', 'open', 'drawFourGiveOne', ['eliminated'], { actor: 'other' }),
      kA('c11.k3', 'limited', 'forgeryAsCourier', ['anyTime'], { turn: 'own' }),
    ],
    missionBrisk: mission('c11', 'brisk', campsOut, true),
    missionClassic: mission('c11', 'classic', campsOut),
  }),
  char({
    id: 'c12',
    gender: 'male',
    form: 'state',
    brisk: [
      bT('c12.b1', 'covert', 'reorderDeckTop', ['intelAccepted'], { intel: 'real' }),
      bT('c12.b2', 'overt', 'plantDiscardForgery', ['intelAccepted'], { actor: 'other', intel: 'real' }),
    ],
    classic: [
      kT('c12.k1', 'open', 'plantForgeryOnAccept', ['intelAccepted'], { actor: 'other', intel: 'real', sentBySelf: true }),
      kT('c12.k2', 'open', 'drawOnGain', ['intelGained']),
      kT('c12.k3', 'limited', 'punishProbeEffect', ['probeEffect']),
    ],
    missionBrisk: mission('c12', 'brisk', kills('nonDrifter')),
    missionClassic: mission('c12', 'classic', intelCount('tide', 3)),
  }),
  char({
    id: 'c13',
    gender: 'male',
    form: 'state',
    brisk: [bA('c13.b1', 'covert', 'revealBurnForgery', ['anyTime']), bA('c13.b2', 'overt', 'redrawExtraSend', ['anyTime'], { turn: 'own' })],
    classic: [
      kM('c13.k1', 'open', 'forgeryAsLock', [], { cards: ['lock'] }),
      kT('c13.k2', 'open', 'lootOnForgery', ['intelAccepted'], { actor: 'other', intel: 'forgery', sentBySelf: true }),
      kT('c13.k3', 'limited', 'reverseRealIntel', ['intelAccepted'], { actor: 'other', sentBySelf: true }),
    ],
    missionBrisk: mission('c13', 'brisk', handSet, true),
    missionClassic: mission('c13', 'classic', handSet),
  }),
  char({
    id: 'c14',
    gender: 'male',
    form: 'fixed',
    brisk: [
      bT('c14.b1', 'fixed', 'rivalForgeryDraw', ['gameStart', 'intelAccepted'], { actor: 'other', intel: 'forgery', forced: true }),
      bT('c14.b2', 'fixed', 'declareGiveOrTake', ['xmitDeclared'], { forced: true }),
    ],
    classic: [
      kT('c14.k1', 'open', 'drawThreeReturnOneOnForgery', ['forgeryGained']),
      kT('c14.k2', 'open', 'rescueFemale', ['eliminationPending'], { actor: 'other' }),
      kT('c14.k3', 'limited', 'inheritMaleHand', ['eliminated'], { actor: 'other' }),
    ],
    missionBrisk: mission('c14', 'brisk', { type: 'genderWins', gender: 'female', fallback: 'soleSurvivor' }, true),
    missionClassic: mission('c14', 'classic', { type: 'genderWins', gender: 'female', fallback: 'soleSurvivor' }),
  }),
  char({
    id: 'c15',
    gender: 'male',
    form: 'fixed',
    brisk: [bM('c15.b1', 'fixed', 'drawBonusWhenLow', ['drawStep'], { turn: 'own' }), bA('c15.b2', 'fixed', 'forfeitForgeriesForIntel', ['anyTime'], { turn: 'own' })],
    classic: [kT('c15.k1', 'open', 'drawTwoPlantOne', ['forgeryGained']), kM('c15.k2', 'limited', 'heroicOrder', ['eliminationPending'])],
    missionBrisk: mission('c15', 'brisk', campsOut, true),
    missionClassic: mission('c15', 'classic', campsOut),
  }),
  char({
    id: 'c16',
    gender: 'male',
    form: 'fixed',
    brisk: [
      bM('c16.b1', 'fixed', 'outOfTurnLockRummage', [], { cards: ['lock', 'rummage'] }),
      bT('c16.b2', 'fixed', 'drawGiveOnAccepted', ['intelAccepted'], { actor: 'other', sentBySelf: true }),
    ],
    classic: [
      kM('c16.k1', 'open', 'lockOutOfTurn', [], { cards: ['lock'] }),
      kT('c16.k2', 'open', 'lockDrawGive', ['cardPlayed'], { cards: ['lock'] }),
      kT('c16.k3', 'open', 'winWithFemale', ['victoryDeclared'], { forced: true }),
      kA('c16.k4', 'limited', 'courierAsLock', ['main', 'xmit']),
    ],
    missionBrisk: mission('c16', 'brisk', intelCount('real', 5), true),
    missionClassic: mission('c16', 'classic', intelCount('real', 5)),
  }),
  char({
    id: 'c17',
    gender: 'female',
    form: 'fixed',
    brisk: [bT('c17.b1', 'fixed', 'salvageBurned', ['intelBurned'], { actor: 'any' }), bM('c17.b2', 'fixed', 'interrogateProbe', [], { cards: ['probe', 'notice'] })],
    classic: [
      kT('c17.k1', 'open', 'probeStealCard', ['cardPlayed'], { cards: ['probe'] }),
      kT('c17.k2', 'open', 'lootEliminated', ['eliminated'], { actor: 'any' }),
      kT('c17.k3', 'limited', 'stripHandOnProbe', ['probeEffect']),
    ],
    missionBrisk: mission('c17', 'brisk', intelCount('any', 6), true),
    missionClassic: mission('c17', 'classic', intelCount('any', 6)),
  }),
  char({
    id: 'c18',
    gender: 'male',
    form: 'fixed',
    brisk: [
      bT('c18.b1', 'fixed', 'pilferOnUse', ['cardPlayed'], { cards: ['cancelRecv', 'divert', 'swap'] }),
      bA('c18.b2', 'fixed', 'shuffleHatIntel', ['recv'], { actor: 'any' }),
    ],
    classic: [
      kT('c18.k1', 'open', 'snatchOnForgery', ['intelAccepted'], { actor: 'other', intel: 'forgery', sentBySelf: true }),
      kT('c18.k2', 'open', 'peekAndTakeOnForgery', ['intelGained'], { intel: 'forgery' }),
      kA('c18.k3', 'limited', 'reclaimRealIntel', ['anyTime']),
    ],
    missionBrisk: mission('c18', 'brisk', { type: 'handCount', filter: 'any', min: 10 }, true),
    missionClassic: mission('c18', 'classic', { type: 'handCount', filter: 'any', min: 10 }),
  }),
  char({
    id: 'c19',
    gender: 'both',
    form: 'fixed',
    loseAtIntel: 6,
    brisk: [bA('c19.b1', 'fixed', 'borrowSkill', ['turnStart'], { turn: 'own' }), bT('c19.b2', 'fixed', 'bribeForIntel', ['turnEnd'], { turn: 'other' })],
    classic: [
      kM('c19.k1', 'open', 'bothGenders', []),
      kA('c19.k2', 'open', 'bribeHandsTakeIntel', ['anyTime'], { uses: { perTurn: null } }),
      kA('c19.k3', 'limited', 'sellRealIntels', ['anyTime']),
    ],
    missionBrisk: mission('c19', 'brisk', { type: 'all', of: [{ type: 'selfOutOrder', rank: 'first' }, intelCount('any', 0, 1)] }, true),
    missionClassic: mission('c19', 'classic', { type: 'any', of: [{ type: 'selfOutOrder', rank: 'first' }, { type: 'campWiped' }] }, false, true),
  }),
  char({
    id: 'c20',
    gender: 'male',
    form: 'fixed',
    brisk: [bT('c20.b1', 'fixed', 'employerBond', ['gameStart', 'intelAccepted'], { actor: 'other', forced: true }), bA('c20.b2', 'fixed', 'assassinForgery', ['anyTime'], { turn: 'other', uses: { perTurn: null, perPoint: true } })],
    classic: [
      kT('c20.k1', 'open', 'comboOnForgery', ['intelAccepted'], { actor: 'other', intel: 'forgery', sentBySelf: true }),
      kM('c20.k2', 'open', 'sealedAsLock', [], { cards: ['lock'] }),
      kA('c20.k3', 'limited', 'anyCardAsLock', ['anyTime'], { turn: 'own' }),
    ],
    missionBrisk: mission('c20', 'brisk', kills('any', { rank: 'secondOrLater' }), true),
    missionClassic: mission('c20', 'classic', kills('any', { rank: 'secondOrLater' })),
  }),
  char({
    id: 'c21',
    gender: 'female',
    form: 'fixed',
    brisk: [bT('c21.b1', 'fixed', 'deadlyRummage', ['turnEnd'], { turn: 'other' }), bT('c21.b2', 'fixed', 'secretMission', ['gameStart'], { forced: true })],
    classic: [
      kT('c21.k1', 'open', 'drawTwoReturnOne', ['cardPlayed'], { cards: ['lock', 'skip'] }),
      kT('c21.k2', 'open', 'succeedIdentity', ['eliminationPending'], { actor: 'other' }),
      kA('c21.k3', 'limited', 'intelAsAnyCard', ['anyTime']),
    ],
    missionBrisk: mission('c21', 'brisk', { type: 'borrowed', excludes: ['c20', 'c14', 'c06'] }),
    missionClassic: null,
  }),
  char({
    id: 'c22',
    gender: 'male',
    form: 'fixed',
    brisk: [bA('c22.b1', 'fixed', 'peekSwapDeckTop', ['recv'], { actor: 'other' }), bM('c22.b2', 'fixed', 'forcedSendCommission', [], { cards: ['commission', 'rummage'] })],
    classic: [
      kT('c22.k1', 'open', 'drawTwoReturnOne', ['cardPlayed'], { cards: ['probe'] }),
      kA('c22.k2', 'open', 'swapWithDeckTop', ['arrive']),
      kM('c22.k3', 'limited', 'deepDeckLook', []),
    ],
    missionBrisk: mission('c22', 'brisk', intelCount('amber', 3), true),
    missionClassic: mission('c22', 'classic', intelCount('amber', 3)),
  }),
  char({
    id: 'c23',
    gender: 'male',
    form: 'fixed',
    brisk: [bT('c23.b1', 'fixed', 'scavengeDiscard', ['discarded'], { actor: 'other' }), bA('c23.b2', 'fixed', 'declareIdentityGuess', ['anyTime'], { turn: 'own' })],
    classic: [
      kA('c23.k1', 'open', 'exposeSealedDraw', ['xmit', 'arrive']),
      kA('c23.k2', 'open', 'previewProbe', ['card'], { actor: 'any', cards: ['probe'] }),
      kT('c23.k3', 'limited', 'plantIntelOnForgery', ['forgeryGained']),
    ],
    missionBrisk: mission('c23', 'brisk', intelCount('amber', 3), true),
    missionClassic: mission('c23', 'classic', intelCount('amber', 3)),
  }),
  char({
    id: 'c24',
    gender: 'male',
    form: 'state',
    brisk: [bT('c24.b1', 'covert', 'refillWhenEmpty', ['handEmpty']), bA('c24.b2', 'overt', 'tacticalDraw', ['turnStart'], { turn: 'own' })],
    classic: [
      kA('c24.k1', 'open', 'coverAsSkip', ['xmit']),
      kT('c24.k2', 'open', 'refillWhenEmpty', ['handEmpty']),
      kA('c24.k3', 'limited', 'forgeryImmunityTurn', ['anyTime']),
    ],
    missionBrisk: mission('c24', 'brisk', { type: 'winDenied' }, true),
    missionClassic: mission('c24', 'classic', { type: 'winDenied' }),
  }),
  char({
    id: 'c25',
    gender: 'female',
    form: 'fixed',
    brisk: [bM('c25.b1', 'fixed', 'drawThreeReturnOne', ['drawStep'], { turn: 'own' }), bT('c25.b2', 'fixed', 'colorTax', ['turnEnd'], { turn: 'own' })],
    classic: [
      kM('c25.k1', 'open', 'drawThree', ['drawStep'], { turn: 'own' }),
      kA('c25.k2', 'open', 'burnThreeForgeries', ['anyTime'], { turn: 'own' }),
      kA('c25.k3', 'limited', 'dumpForgeryOnMale', ['anyTime']),
    ],
    missionBrisk: mission('c25', 'brisk', { type: 'genderWins', gender: 'male', maxForgery: 1, fallback: 'soleSurvivor' }, true),
    missionClassic: mission('c25', 'classic', { type: 'genderWins', gender: 'male', maxForgery: 1, fallback: 'soleSurvivor' }),
  }),
];

const CHAR_INDEX = new Map<string, CharacterDef>(CHARACTERS.map((c) => [c.id, c]));

export function characterDef(id: string): CharacterDef {
  const c = CHAR_INDEX.get(id);
  if (!c) throw new Error(`unknown character ${id}`);
  return c;
}

/** 某人物在某規則組的技能（輕快 2 個；經典 2–4 個） */
export function skillsOf(c: CharacterDef, ruleset: RulesetKey): SkillDef[] {
  return ruleset === 'brisk' ? c.skills.brisk : c.skills.classic;
}

/** 某人物在某規則組的暗線使命；經典 c21 為 null */
export function missionOf(c: CharacterDef, ruleset: RulesetKey): MissionDef | null {
  return c.missions[ruleset];
}

/** 全部技能（輕快 50 個＋經典 74 個） */
export const SKILLS: SkillDef[] = CHARACTERS.flatMap((c) => [...c.skills.brisk, ...c.skills.classic]);

const SKILL_INDEX = new Map<string, SkillDef>(SKILLS.map((s) => [s.id, s]));

export function skillDef(id: string): SkillDef {
  const s = SKILL_INDEX.get(id);
  if (!s) throw new Error(`unknown skill ${id}`);
  return s;
}

/** 全部暗線使命（輕快 25 個＋經典 24 個） */
export const MISSIONS: MissionDef[] = CHARACTERS.flatMap((c) => [c.missions.brisk, ...(c.missions.classic ? [c.missions.classic] : [])]);

export function missionDef(id: string): MissionDef {
  const m = MISSIONS.find((x) => x.id === id);
  if (!m) throw new Error(`unknown mission ${id}`);
  return m;
}
