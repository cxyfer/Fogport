import { cardDef, skillDef, type SkillDef } from '@fogport/content';
import type { SeatId } from '@platform/game-sdk';
import { ask } from '../choice';
import { availableFor, collectTriggers, hookOf, mkTrig, offerSeats, orderSeats, relationOk, subscriptions } from '../events';
import { maskTrig, viewFor } from '../view';
import { cardImpl, implByKey, skillImpl } from '../impls';
import { cardOverrideFor, isUnrespondable, isUnvoidable, isXmitImmune } from '../mods';
import type { FxCtx } from '../registry';
import { faceAfterUse, skillAvailable, skillsOf, usesOf } from '../skillstate';
import type { Act, FCmd, FEvent, FState, Json, Question, StackItem, Step, TrigCtx } from '../types';
import { discardCards } from '../prim/hand';
import { exileCard, push, removeFromHand, retireCard, union } from '../util';

// 結算堆疊、詢問窗口、技能觸發與效果流程（fx）。ENGINE_DESIGN §1.4、§1.5、§1.7、§1.8。
// 這個檔案不出現任何技能 id、效果名或牌名：所有行為都由註冊表的實作提供。

type ActCmd = Extract<FCmd, { t: 'play' | 'skill' }>;

/** 使用一次牌或技能之後的後續流程 */
export interface AfterAct {
  /** 牌或技能放上堆疊之後（接在 cardUsed 事件與回應窗口之後）要執行的步驟 */
  stacked: Step[];
  /** 不可回應、直接結算之後要執行的步驟 */
  direct: Step[];
}

function fxStep(impl: string, act: Act, itemId: number | null, trig: TrigCtx | null): Step {
  return { s: 'fx', impl, act, phase: 0, data: null, answer: null, itemId, trig };
}

function directItem(s: FState, act: Act, refItem: number | null, xmitId: number | null): StackItem {
  return { ...act, id: s.seq++, refItem, xmitId, voided: false, unvoidable: false };
}

/** fx 的 act 帶有 item metadata（放上堆疊的，或不可回應但記下 refItem／xmitId 的） */
const asItem = (act: Act): StackItem | null => ('refItem' in act ? (act as StackItem) : null);

/** 事件掛鉤的 Act（沒有宣告、沒有代價） */
function hookAct(seat: SeatId, def: SkillDef): Act {
  return { by: seat, src: 'skill', effect: def.effect, card: null, as: null, from: null, skill: def.id, targets: [], ref: null, cards: [], data: {} };
}

/** 付代價、記次數、翻面並送出宣告事件。回傳這次使用的 Act */
function declareSkill(
  s: FState,
  seat: SeatId,
  def: SkillDef,
  cmd: Extract<FCmd, { t: 'skill' }> | null,
  response: boolean,
  pointSeq: number | null,
  ev: FEvent[],
): Act {
  const p = s.players[seat]!;
  const impl = skillImpl(def.effect)!;
  const cards = cmd?.cards ?? [];
  const pays = impl.pays === 'discard';
  if (pays) discardCards(s, seat, cards, 'cost', ev);
  if (def.kind === 'active') {
    p.turnUses[def.id] = (p.turnUses[def.id] ?? 0) + 1;
    if (usesOf(def).perPoint && pointSeq !== null) p.pointUses.push({ skill: def.id, seq: pointSeq });
  }
  if (def.ruleset === 'classic' && def.limited) p.gameUses.push(def.id);
  const face = faceAfterUse(def);
  if (face !== null && p.faceUp !== face) {
    p.faceUp = face;
    if (face) p.charPublic = true;
    ev.push({ t: 'flip', seat, faceUp: face, character: p.character });
  }
  const act: Act = {
    by: seat,
    src: 'skill',
    effect: def.effect,
    card: null,
    as: null,
    from: null,
    skill: def.id,
    targets: [...(cmd?.targets ?? [])],
    ref: cmd?.ref ?? null,
    cards: pays ? [] : [...cards],
    data: cmd?.opt ? { opt: cmd.opt } : {},
  };
  ev.push({ t: 'skill', seat, skill: def.id, item: null, targets: [...act.targets], ref: act.ref, paid: pays ? cards : [], response });
  return act;
}

/**
 * 宣告使用牌或技能：從手牌（或情報區）取出牌、付代價、翻面，然後決定放上堆疊（可回應）還是直接結算（不可回應）。
 * 推入的步驟：cardUsed 事件 → 回應窗口（或直接結算）→ after 指定的後續流程。
 */
export function startAct(s: FState, seat: SeatId, cmd: ActCmd, response: boolean, pointSeq: number | null, after: AfterAct, ev: FEvent[]): void {
  const p = s.players[seat]!;
  const top = s.stack[s.stack.length - 1];
  if (cmd.t === 'play') {
    const from = cmd.from === 'area' ? 'area' : 'hand';
    if (from === 'hand') removeFromHand(p, cmd.card);
    else {
      const i = p.area.findIndex((e) => e.card === cmd.card);
      if (i < 0) throw new Error(`startAct: ${cmd.card} not in area of ${seat}`);
      p.area.splice(i, 1);
    }
    const effect = cmd.as ?? cardDef(cmd.card).action;
    const impl = cardImpl(effect);
    const act: Act = {
      by: seat,
      src: 'card',
      effect,
      card: cmd.card,
      as: cmd.as ?? null,
      from,
      skill: null,
      targets: [...(cmd.targets ?? [])],
      ref: cmd.ref ?? null,
      cards: [],
      data: cmd.opt ? { opt: cmd.opt } : {},
    };
    // 面朝下使用（探口風）：只有 knownBy 知道是哪張牌（B4）
    // 牌離開手牌後不再由 known 追蹤：公開的牌在 stack 上大家都看得到，面朝下的由 item.knownBy 追蹤
    const knownBy = impl.hiddenPlay ? union(impl.hiddenPlay(act), [seat]) : null;
    delete s.known[cmd.card];
    // 改寫牌效果（c17.b2、c22.b2）：使用當下決定，結算時改用該實作
    const override = cardOverrideFor(s, act);
    const item: StackItem = {
      ...act,
      id: s.seq++,
      refItem: impl.refTop ? (top?.id ?? null) : null,
      xmitId: impl.bindsXmit ? (s.xmit?.id ?? null) : null,
      voided: false,
      unvoidable: isUnvoidable(s, act),
      ...(knownBy ? { knownBy } : {}),
      ...(override ? { override } : {}),
    };
    ev.push({
      t: 'play',
      seat,
      card: cmd.card,
      as: act.as,
      from,
      item: item.id,
      targets: [...act.targets],
      ref: act.ref,
      response,
      ...(knownBy ? { knownBy: [...knownBy] } : {}),
    });
    const used: Step = {
      s: 'emit',
      trig: mkTrig('cardUsed', { seat, by: seat, card: knownBy ? null : cmd.card, item: item.id, action: effect, cls: knownBy ? [] : cardDef(cmd.card).intel.classes }),
    };
    // cardUsed 在回應窗口與結算之前（A2）；不可回應的牌直接結算，但仍保留 item 的 metadata（refItem、xmitId，A6）
    if (isUnrespondable(s, act)) push(s, used, fxStep(item.override ?? `card:${effect}`, item, null, null), ...after.direct);
    else {
      s.stack.push(item);
      push(s, used, ...after.stacked);
    }
    return;
  }
  const def = skillDef(cmd.skill);
  const impl = skillImpl(def.effect)!;
  const act = declareSkill(s, seat, def, cmd, response, pointSeq, ev);
  const direct = !def.respondable || isUnrespondable(s, act);
  // 直接結算的技能：需要 refItem／xmitId 的（作廢類、綁定傳遞的）也記下 item metadata（A6）
  if (direct) {
    const meta = impl.refTop || impl.bindsXmit ? directItem(s, act, impl.refTop ? (top?.id ?? null) : null, impl.bindsXmit ? (s.xmit?.id ?? null) : null) : act;
    push(s, fxStep(`skill:${def.effect}`, meta, null, null), ...after.direct);
    return;
  }
  const item: StackItem = {
    ...act,
    id: s.seq++,
    refItem: impl.refTop ? (top?.id ?? null) : null,
    xmitId: impl.bindsXmit ? (s.xmit?.id ?? null) : null,
    voided: false,
    unvoidable: false,
  };
  s.stack.push(item);
  // 補上事件裡的 item 編號（宣告事件在 declareSkill 裡已送出，這裡改最後一筆）
  const last = [...ev].reverse().find((e) => e.t === 'skill' && e.skill === def.id);
  if (last && last.t === 'skill') last.item = item.id;
  push(s, ...after.stacked);
}

// ─── 結算堆疊 ───

export function execResolve(s: FState, ev: FEvent[]): void {
  const item = s.stack.pop();
  if (!item) return;
  if (s.stack.length) push(s, { s: 'resolve' });
  if (item.voided) {
    ev.push({ t: 'resolve', item: item.id, voided: true });
    if (item.card) retireCard(s, item, ev);
    const by = typeof item.data.voidedBy === 'number' ? item.data.voidedBy : null;
    // 面朝下使用的牌：token 只給知道的人（knownBy 讓 view 對其他人遮蔽）
    push(s, { s: 'emit', trig: mkTrig('cardVoided', { seat: item.by, by, item: item.id, action: item.effect, card: item.card, knownBy: item.knownBy }) });
    return;
  }
  push(s, fxStep(item.override ?? (item.src === 'card' ? `card:${item.effect}` : `skill:${item.effect}`), item, item.id, null));
}

// ─── fx：效果的結算與接續 ───

function validate(s: FState, step: Extract<Step, { s: 'fx' }>): string | null {
  const act = step.act;
  const { card, skill } = implByKey(step.impl);
  const item = asItem(act);
  if (item && item.xmitId !== null && s.xmit?.id !== item.xmitId) return 'xmit-gone';
  // 傳遞在宣告後變成免疫（例如效果記下 immune）：綁定傳遞的效果結算失敗
  if (item && item.xmitId !== null && s.xmit && isXmitImmune(s, s.xmit, act.effect)) return 'immune';
  if (act.targets.some((t) => !s.players[t]!.alive)) return 'target-out';
  if (card && !card.valid(s, act)) return 'cond';
  if (skill?.valid && !skill.valid(s, act, step.trig)) return 'cond';
  return null;
}

export function execFx(s: FState, step: Extract<Step, { s: 'fx' }>, ev: FEvent[]): void {
  const { card, skill } = implByKey(step.impl);
  const impl = card ?? skill;
  const act = step.act;
  let failed = false;
  let exiled = false;
  const fizzle = (reason: string) => {
    if (failed) return;
    failed = true;
    ev.push({ t: 'fizzle', item: step.itemId, skill: act.skill, reason });
  };
  if (!impl || impl.todo) {
    failed = true;
  } else {
    const bad = validate(s, step);
    if (bad) fizzle(bad);
    else {
      const ctx: FxCtx = {
        s,
        ev,
        act,
        impl: step.impl,
        phase: step.phase,
        data: step.data,
        answer: step.answer,
        trig: step.trig,
        itemId: step.itemId,
        item: asItem(act),
        // 開局階段（回合 0，例如 gameStart 的指定仇敵）的選擇對外是 setup，其餘是 choose
        ask: (seat: SeatId, q: Question, nextPhase: number, data: Json = null) => {
          // 沒有合法答案時不要開題：讓這個技能結算失敗，避免對局卡死（全員出局的收尾情境）
          if (!ask(s, seat, q, { s: 'fx', impl: step.impl, act, phase: nextPhase, data, answer: null, itemId: step.itemId, trig: step.trig }, s.turn === 0 ? 'setup' : 'choose'))
            fizzle('cond');
        },
        push: (...steps: Step[]) => push(s, ...steps),
        exileCard: (knownBy?: SeatId[]) => {
          if (!act.card) return;
          exileCard(s, act.card, knownBy ?? (act as Partial<StackItem>).knownBy ?? [act.by], ev);
          act.card = null;
          exiled = true;
        },
        addKnower: (seat: SeatId, itemId?: number) => {
          const it = itemId === undefined || itemId === step.itemId ? (act as Partial<StackItem>) : s.stack.find((x) => x.id === itemId);
          if (it?.knownBy && !it.knownBy.includes(seat)) it.knownBy = union(it.knownBy, [seat]);
        },
        fizzle,
      };
      impl.resolve?.(ctx);
    }
  }
  // 還在等玩家回答：等最後一個 phase 才收尾
  if (s.decision && (s.decision.k === 'choose' || s.decision.k === 'setup') && s.decision.then.s === 'fx' && s.decision.then.impl === step.impl) return;
  // 收尾：牌進棄牌堆（移出遊戲者除外；面朝下使用的牌移出遊戲）、結算事件、獲得「牌已結算／被指定」的觸發
  const hidden = !!(act as Partial<StackItem>).knownBy;
  // 收下當情報的效果（intel:）：牌在情報區，不收尾也不送出牌的結算觸發
  if (step.impl.startsWith('intel:')) return;
  if (act.card && act.src === 'card' && !exiled) retireCard(s, act, ev);
  // resolve 事件只給放上堆疊的項目；觸發帶的 item 編號連不可回應的也帶（與 play 事件一致）
  if (step.itemId !== null) ev.push({ t: 'resolve', item: step.itemId, voided: false });
  if (failed) return;
  const ref = step.itemId ?? asItem(act)?.id ?? null;
  const emits: Step[] = [];
  if (act.src === 'card') {
    // 被挑撥的牌（divert 在 StackItem.data 記下 divertedBy）：結算完成時帶出挑撥者（c07.b1 收回）
    const divertedBy = typeof act.data.divertedBy === 'number' ? act.data.divertedBy : null;
    emits.push({
      s: 'emit',
      trig: mkTrig('cardResolved', {
        seat: act.by,
        by: act.by,
        item: ref,
        action: act.effect,
        card: hidden ? null : act.card,
        ...(divertedBy !== null ? { extra: { divertedBy } } : {}),
      }),
    });
  }
  for (const t of act.targets)
    if (s.players[t]!.alive) emits.push({ s: 'emit', trig: mkTrig('targeted', { seat: t, by: act.by, item: ref, action: act.effect }) });
  push(s, ...emits);
}

// ─── 詢問窗口與技能觸發 ───

export function execOffer(s: FState, step: Extract<Step, { s: 'offer' }>, ev: FEvent[]): void {
  const t = step.trig;
  const seats = offerSeats(s, t);
  if (!seats.length) {
    push(s, ...forcedRuns(s, t));
    return;
  }
  const id = `o${s.seq++}`;
  s.decision = { k: 'offer', id, trig: t, seats, subs: {} };
  ev.push({ t: 'offer', id, trig: t.id });
}

function forcedRuns(s: FState, t: TrigCtx): Step[] {
  return collectTriggers(s, t)
    .filter((h) => !h.optional)
    .map((h): Step => ({ s: 'trigRun', seat: h.seat, skill: h.def.id, trig: t, cmd: null }));
}

/** 窗口關閉：把強制觸發與已選擇的可選觸發合在一起，依 A4 的座位順序排成 trigRun（同時觸發的技能全部都要結算） */
export function closeOffer(s: FState, d: Extract<NonNullable<FState['decision']>, { k: 'offer' }>, ev: FEvent[]): void {
  const items: Array<{ seat: SeatId; skill: string; cmd: FCmd | null }> = [];
  for (const h of collectTriggers(s, d.trig)) if (!h.optional) items.push({ seat: h.seat, skill: h.def.id, cmd: null });
  for (const seat of d.seats) {
    const sub = d.subs[seat];
    if (sub && sub.t === 'skill') items.push({ seat, skill: sub.skill, cmd: sub });
  }
  const order = orderSeats(s);
  const rank = (seat: SeatId, skill: string) => order.indexOf(seat) * 100 + skillsOf(s, seat).findIndex((r) => r.def.id === skill);
  items.sort((a, b) => rank(a.seat, a.skill) - rank(b.seat, b.skill));
  s.decision = null;
  ev.push({ t: 'offer-closed', id: d.id });
  push(s, ...items.map((i): Step => ({ s: 'trigRun', seat: i.seat, skill: i.skill, trig: d.trig, cmd: i.cmd })));
}

/** 觸發結算：重新檢查擁有者與技能狀態（前一個觸發可能把他蓋起、技能被借走），不符合就以 fizzle 略過 */
export function execTrigRun(s: FState, step: Extract<Step, { s: 'trigRun' }>, ev: FEvent[]): void {
  if (!step.skill) return;
  const def = skillDef(step.skill);
  const impl = skillImpl(def.effect);
  if (!impl || impl.todo) return;
  const p = s.players[step.seat]!;
  const t = step.trig;
  const hook = hookOf(def, impl, t);
  const stateOk = availableFor(s, step.seat, def, impl, t);
  const own = skillsOf(s, step.seat).some((r) => r.def.id === def.id);
  const subscribed = subscriptions(def, impl).includes(t.id) || (def.kind === 'active' && step.cmd?.t === 'skill');
  // 宣告前就失效：人物沒有公開過時不能公開技能 id（B2），否則會洩漏蓋著的人物
  const shown = p.charPublic ? def.id : null;
  // when／relation 只給公開資訊：沒有手牌內容，character 依 charPublic（N2-c、第五輪 1），trig 依座位遮蔽（B4）
  const pub = viewFor(s, null);
  const tPub = maskTrig(t, { seat: step.seat, s });
  const related = def.kind !== 'trigger' && !hook ? true : relationOk(pub, step.seat, def, tPub);
  if (!stateOk || !own || !subscribed || !related || (impl.when && !impl.when(pub, step.seat, tPub))) {
    ev.push({ t: 'fizzle', item: null, skill: shown, reason: 'cond' });
    return;
  }
  const cmd = step.cmd && step.cmd.t === 'skill' ? step.cmd : null;
  if (hook && !cmd) {
    // 強制的事件掛鉤（非觸發技）：持續效果的一部分，不算使用次數、不翻面、不送出技能宣告；人物公開時才送出 trigger 事件
    if (shown) ev.push({ t: 'trigger', seat: step.seat, skill: def.id, trig: t.id });
    push(s, fxStep(`skill:${def.effect}`, hookAct(step.seat, def), null, t));
    return;
  }
  if (impl.pays === 'discard' && (cmd?.cards ?? []).some((c) => !p.hand.includes(c))) {
    ev.push({ t: 'fizzle', item: null, skill: shown, reason: 'ref-gone' });
    return;
  }
  const act = declareSkill(s, step.seat, def, cmd, false, t.seq, ev);
  ev.push({ t: 'trigger', seat: step.seat, skill: def.id, trig: t.id });
  push(s, fxStep(`skill:${def.effect}`, act, null, t));
}

/** 回應窗口關閉：從被回應的行動者下一位起，取最先輪到的那位的回應（D-RULE-02、D-RULE-03） */
export function closeWindow(s: FState, d: Extract<NonNullable<FState['decision']>, { k: 'window' }>, order: SeatId[], ev: FEvent[]): void {
  let responder: SeatId | null = null;
  for (const seat of order) {
    const sub = d.subs[seat];
    if (sub && sub.t !== 'pass') {
      responder = seat;
      break;
    }
  }
  s.decision = null;
  ev.push({ t: 'window-closed', id: d.id, responder });
  if (responder === null) {
    s.point = null;
    push(s, { s: 'resolve' });
    return;
  }
  const sub = d.subs[responder] as ActCmd;
  // 放上堆疊＝新的時間點（回應這張新牌）；不可回應、直接結算＝回到同一個時間點（B11）
  const stacked: Step = { s: 'point', kind: d.point, actor: responder };
  const direct: Step = { s: 'point', kind: d.point, actor: responder, seq: d.seq };
  startAct(s, responder, sub, true, d.seq, { stacked: [stacked], direct: [direct] }, ev);
}
