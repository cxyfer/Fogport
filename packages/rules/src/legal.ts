import { ACTION_SPECS, cardDef, characterDef, type ActionSpec, type Dir, type Mode, type Point, type SkillDef, type TimingSlot } from '@fogport/content';
import type { SeatId } from '@platform/game-sdk';
import { choiceLegal, choiceTimeout } from './choice';
import { cardImpl, skillImpl } from './impls';
import { aliasesFor, canTarget, extraTimingFor, isXmitImmune, modesFor } from './mods';
import { hookOf, offerableSkills } from './events';
import { paramsById } from './params';
import type { ArgSet, At } from './registry';
import { skillAvailable, skillsOf } from './skillstate';
import type { CardEffectId, FCmd, FView, StackItem } from './types';

// legal：只負責「分派」。每個決策種類算出指令清單；牌與技能的合法參數一律由實作的 args(v, seat, at) 提供，
// 這裡只做通用條件（使用時機、回合限制、只能回應他人、修飾器）。只吃 view，不讀 FState（ENGINE_DESIGN §2.9 紅線 1）。

type Play = Extract<FCmd, { t: 'play' }>;
type SkillCmd = Extract<FCmd, { t: 'skill' }>;

const specOf = (v: FView, effect: CardEffectId): ActionSpec | undefined => ACTION_SPECS[v.ruleset].find((s) => s.action === effect);

/** ArgSet → 指令欄位（空值一律省略，讓 canonical 比對穩定） */
function fields(a: ArgSet): { targets?: SeatId[]; ref?: string; opt?: string } {
  const out: { targets?: SeatId[]; ref?: string; opt?: string } = {};
  if (a.targets && a.targets.length) out.targets = [...a.targets];
  if (a.ref !== undefined) out.ref = a.ref;
  if (a.opt !== undefined) out.opt = a.opt;
  return out;
}

const targetsOk = (v: FView, effect: string, seat: SeatId, a: ArgSet): boolean =>
  (a.targets ?? []).every((t) => t === seat || canTarget(v, effect, seat, t));

/**
 * 這個時機對應的時機單位。回應窗口中只要堆疊上有東西，就同時算「堆疊上有牌」的時機（card），
 * 所以在傳遞回應點打出的牌可以被作廢，同一個回應點也還能繼續疊上同時機的牌。
 */
function slotsOf(v: FView, at: At): TimingSlot[] {
  switch (at.at) {
    case 'main':
      return ['main'];
    case 'point':
      return at.point === 'card' ? ['card'] : v.stack.length ? [at.point, 'card'] : [at.point];
    case 'receive':
      return v.stack.length ? ['arrive', 'card'] : ['arrive'];
    default:
      return [];
  }
}

/** 通用條件：回合限制；只靠「堆疊上有牌」這個時機回應時，必須有可回應的最上層，且符合只能回應他人／特定牌 */
function cardContextOk(v: FView, seat: SeatId, spec: ActionSpec, viaCardOnly: boolean, anyTurn: boolean): boolean {
  if (!anyTurn) {
    if (spec.turn === 'own' && v.active !== seat) return false;
    if (spec.turn === 'other' && v.active === seat) return false;
  }
  if (viaCardOnly) {
    const top = v.stack[v.stack.length - 1];
    if (!top) return false;
    if (spec.othersOnly && top.by === seat) return false;
    if (spec.respondsTo && !spec.respondsTo.includes(top.effect as CardEffectId)) return false;
  } else if (spec.respondsTo) {
    return false;
  }
  return true;
}

/** 主動使用時的牌：手牌（含替代用法）與情報區中可以被當成別種牌的牌 */
function playCommands(v: FView, seat: SeatId, at: At): FCmd[] {
  const me = v.players[seat]!;
  const slots = slotsOf(v, at);
  const out: FCmd[] = [];
  const aliases = aliasesFor(v, seat);
  const tryEffect = (card: string, effect: CardEffectId, as: CardEffectId | null, from: 'hand' | 'area', anyTurn: boolean) => {
    const spec = specOf(v, effect);
    if (!spec) return;
    const impl = cardImpl(effect);
    if (impl.todo) return;
    // 綁定傳遞的牌：傳遞對這個效果免疫（c08.k3、效果記下的 immune）時不能用
    if (impl.bindsXmit && v.xmit && isXmitImmune(v, v.xmit, effect)) return;
    // 牌面的時機照回合限制；修飾器延伸的時機各自判斷（anyTurn 只放寬那一筆）
    const options = [{ timing: spec.timing, anyTurn }, ...extraTimingFor(v, seat, effect).map((x) => ({ timing: x.slots, anyTurn: anyTurn || !!x.anyTurn }))];
    const ok = options.some((o) => {
      const matched = slots.filter((sl) => o.timing.includes(sl));
      return matched.length > 0 && cardContextOk(v, seat, spec, matched.every((m) => m === 'card'), o.anyTurn);
    });
    if (!ok) return;
    for (const a of impl.args(v, seat, at)) {
      if (!targetsOk(v, effect, seat, a)) continue;
      const cmd: Play = { t: 'play', card, ...(as ? { as } : {}), ...(from === 'area' ? { from: 'area' as const } : {}), ...fields(a) };
      out.push(cmd);
    }
  };
  for (const c of me.hand) {
    tryEffect(c, cardDef(c).action, null, 'hand', false);
    for (const al of aliases) if (al.from === 'hand' && al.accept(c)) tryEffect(c, al.as, al.as, 'hand', !!al.anyTurn);
  }
  for (const e of me.area)
    for (const al of aliases) if (al.from === 'area' && al.accept(e.card)) tryEffect(e.card, al.as, al.as, 'area', !!al.anyTurn);
  return out;
}

/** 技能的使用時機是否包含這個時機；回傳符合的時機單位（空陣列＝不符） */
function skillSlots(v: FView, def: SkillDef, at: At): TimingSlot[] {
  const t = def.timing;
  if (at.at === 'offer') return t.includes('turnStart') && at.trig.id === 'turnStart' ? ['main'] : [];
  if (t.includes('anyTime')) return at.at === 'main' ? ['main'] : slotsOf(v, at);
  if (at.at === 'main') return t.includes('main') || (t.includes('mainStart') && !at.after && at.plays === 0) ? ['main'] : [];
  return slotsOf(v, at).filter((sl) => (t as string[]).includes(sl));
}

/** 通用條件：回合限制、事件主體（回應他人的牌）、限定牌種 */
function skillContextOk(v: FView, seat: SeatId, def: SkillDef, viaCardOnly: boolean): boolean {
  if (def.turn === 'own' && v.active !== seat) return false;
  if (def.turn === 'other' && v.active === seat) return false;
  if (viaCardOnly) {
    const top: StackItem | undefined = v.stack[v.stack.length - 1];
    if (def.cards && (!top || !(def.cards as string[]).includes(top.effect))) return false;
    if (def.actor === 'other' && (!top || top.by === seat)) return false;
    if (def.actor === 'self' && (!top || top.by !== seat)) return false;
  }
  return true;
}

/** 出牌階段、回應點、抵達時機的主動技能 */
function skillCommands(v: FView, seat: SeatId, at: Exclude<At, { at: 'offer' }>): FCmd[] {
  const out: FCmd[] = [];
  for (const { def } of skillsOf(v, seat)) {
    if (def.kind !== 'active') continue;
    const impl = skillImpl(def.effect);
    if (!impl || impl.todo) continue;
    // 同一時間點不可重複（K5、B11）：回應點與接收決策帶時間點編號
    const seq = at.at === 'point' || at.at === 'receive' ? (at.seq ?? null) : null;
    if (!skillAvailable(v, seat, def, seq)) continue;
    const matched = skillSlots(v, def, at);
    // anyTime 的技能在回應點（例如有人打牌）只是「任何時刻」，不套用事件主體（actor）篩選
    const anyTime = (def.timing as readonly string[]).includes('anyTime');
    if (!matched.length || !skillContextOk(v, seat, def, anyTime ? false : matched.every((m) => m === 'card'))) continue;
    for (const a of impl.args ? impl.args(v, seat, at, def) : [{}]) {
      if (!targetsOk(v, def.effect, seat, a)) continue;
      const cmd: SkillCmd = { t: 'skill', skill: def.id, ...fields(a), ...(a.cards && a.cards.length ? { cards: [...a.cards] } : {}) };
      out.push(cmd);
    }
  }
  return out;
}

/** 詢問窗口：可選觸發的技能（觸發技不走 skillSlotOk，由事件與座位關係決定） */
function offerCommands(v: FView, seat: SeatId, at: Extract<At, { at: 'offer' }>): FCmd[] {
  const out: FCmd[] = [];
  for (const def of offerableSkills(v, seat, at.trig)) {
    const impl = skillImpl(def.effect)!;
    // 主動技能在回合開始的窗口：照一般的次數與時機；以 impl.on 掛上的可選事件掛鉤不看這些
    if (def.kind === 'active' && !hookOf(def, impl, at.trig) && (!skillAvailable(v, seat, def, at.trig.seq) || !skillSlots(v, def, at).length || !skillContextOk(v, seat, def, false))) continue;
    for (const a of impl.args ? impl.args(v, seat, at, def) : [{}]) {
      if (!targetsOk(v, def.effect, seat, a)) continue;
      const cmd: SkillCmd = { t: 'skill', skill: def.id, ...fields(a), ...(a.cards && a.cards.length ? { cards: [...a.cards] } : {}) };
      out.push(cmd);
    }
  }
  return out;
}

function mainCommands(v: FView, seat: SeatId, after: boolean): FCmd[] {
  const me = v.players[seat]!;
  const out: FCmd[] = [{ t: 'end' }];
  if (v.plays >= paramsById(v.rulesetId).mainActionCap) return out;
  if (me.character && !me.faceUp) out.push({ t: 'reveal' });
  const at = { at: 'main', after, plays: v.plays } as const;
  out.push(...playCommands(v, seat, at), ...skillCommands(v, seat, at));
  return out;
}

function pointCommands(v: FView, seat: SeatId, at: Extract<At, { at: 'point' | 'receive' }>): FCmd[] {
  return [...playCommands(v, seat, at), ...skillCommands(v, seat, at)];
}

/** 委託（輕快）的傳出限制：只剩指定顏色的牌；手上沒有符合的牌時不受限 */
function constrainedHand(v: FView, hand: string[]): string[] {
  const k = v.xmitConstraint;
  if (!k) return hand;
  const ok = hand.filter((c) => (k.forced !== null ? c === k.forced : cardDef(c).intel.classes.includes(k.color)));
  return ok.length ? ok : hand;
}

export function transmitCommands(v: FView, seat: SeatId): FCmd[] {
  const me = v.players[seat]!;
  const out: FCmd[] = [];
  const params = paramsById(v.rulesetId);
  for (const c of constrainedHand(v, me.hand)) {
    const intel = cardDef(c).intel;
    const modes: Mode[] = modesFor(v, seat, c);
    for (const mode of modes) {
      // 只有牌面預設以外的方式，或牌面本身任選時，才在指令中寫明 mode
      const mk = intel.anyMode || mode !== intel.mode ? { mode } : {};
      if (mode === 'courier') {
        for (const p of v.players) if (p.alive && p.seat !== seat) out.push({ t: 'transmit', card: c, target: p.seat, ...mk });
        continue;
      }
      const redirect = params.markers && intel.markers.includes('redirect');
      const dirs: Dir[] = redirect ? ['cw', 'ccw'] : [intel.dir];
      for (const dir of dirs) out.push({ t: 'transmit', card: c, dir, ...mk });
    }
  }
  return out;
}

export function legal(v: FView, seat: SeatId): FCmd[] {
  if (v.end || !v.decision || v.seat !== seat) return [];
  const d = v.decision;
  const me = v.players[seat];
  if (!me) return [];
  switch (d.k) {
    case 'pick': {
      if (!d.waiting.includes(seat) || !me.options) return [];
      return me.options.flatMap((character): FCmd[] => {
        if (v.ruleset === 'brisk') {
          // 固定人物（沒有隱／顯切換）只能翻開
          if (characterDef(character).briskForm === 'fixed') return [{ t: 'pick', character, faceUp: true }];
          return [
            { t: 'pick', character, faceUp: true },
            { t: 'pick', character, faceUp: false },
          ];
        }
        return [{ t: 'pick', character, faceUp: !characterDef(character).classicHidden }];
      });
    }
    case 'main':
      return d.seat === seat ? mainCommands(v, seat, d.after) : [];
    case 'transmit':
      return d.seat === seat ? transmitCommands(v, seat) : [];
    case 'receive': {
      if (d.seat !== seat) return [];
      const base: FCmd[] = d.canReject ? [{ t: 'accept' }, { t: 'reject' }] : [{ t: 'accept' }];
      // 輕快：抵達時機併進接收決策
      if (paramsById(v.rulesetId).arrivalWindow === 'candidate') base.push(...pointCommands(v, seat, { at: 'receive', canReject: d.canReject, seq: d.seq }));
      return base;
    }
    case 'window':
      if (!d.seats.includes(seat) || d.mine) return [];
      return [{ t: 'pass' }, ...pointCommands(v, seat, { at: 'point', point: d.point as Point, actor: d.actor, seq: d.seq })];
    case 'offer':
      if (!d.seats.includes(seat) || d.mine) return [];
      return [{ t: 'pass' }, ...offerCommands(v, seat, { at: 'offer', trig: d.trig })];
    case 'choose':
    case 'setup':
      // 非選擇者看到的是遮蔽後的問題（沒有 options），也沒有合法指令
      return d.seat === seat && 'options' in d.q ? choiceLegal(d.q) : [];
    case 'discard':
      return d.seat === seat ? me.hand.map((card): FCmd => ({ t: 'discard', card })) : [];
  }
}

/** 逾時預設動作（RULES §11），一定在 legal 裡 */
export function timeoutCommand(v: FView, seat: SeatId): FCmd {
  const d = v.decision!;
  const me = v.players[seat]!;
  switch (d.k) {
    case 'pick': {
      const character = me.options![0]!;
      const faceUp = v.ruleset === 'brisk' ? true : !characterDef(character).classicHidden;
      return { t: 'pick', character, faceUp };
    }
    case 'main':
      return { t: 'end' };
    case 'transmit':
      return transmitCommands(v, seat)[0]!;
    case 'receive':
      return d.canReject ? { t: 'reject' } : { t: 'accept' };
    case 'window':
    case 'offer':
      return { t: 'pass' };
    case 'choose':
    case 'setup':
      return choiceTimeout(d.q as Parameters<typeof choiceTimeout>[0]);
    case 'discard':
      return { t: 'discard', card: me.hand[0]! };
  }
}
