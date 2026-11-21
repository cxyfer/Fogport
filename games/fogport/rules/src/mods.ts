import { cardDef, characterDef, type CharacterDef, type SkillDef, type Mode } from '@fogport/content';
import type { SeatId } from '@platform/game-sdk';
import { skillImpl } from './impls';
import type { Alias, DrawPhaseAlt, ExtraTiming, ModCtx, ModHooks } from './registry';
import { skillsOf, skillState } from './skillstate';
import type { Act, FState, Gender, ViewLike, Xmit } from './types';
import { seatsFrom } from './util';
import { viewFor } from './view';

// 修飾器查詢：核心在固定的規則查詢點詢問所有「生效中」的修飾器。
// 生效＝擁有者存活、人物翻開（D-RULE-05）、技能狀態符合（requires）。次數與限定技不影響修飾器。
// 合併順序固定為「回合玩家的下一位起、回合玩家最後」，與註冊順序無關。

interface ModSrc {
  owner: SeatId;
  def: SkillDef;
  hooks: ModHooks;
  /** 修飾器看到的公開資訊：引擎端的 FState 換成擁有者視角的 ViewLike（N2-b：不能讀他人蓋著的人物） */
  view: ViewLike;
}

const asView = (s: ViewLike, owner: SeatId): ViewLike => ('known' in s && 'deck' in s ? viewFor(s as FState, owner) : s);

function sources(s: ViewLike): ModSrc[] {
  const out: ModSrc[] = [];
  for (const owner of seatsFrom(s.active, 'cw', s.n)) {
    const p = s.players[owner]!;
    if (!p.alive || !p.character || !p.faceUp) continue;
    for (const { def } of skillsOf(s, owner)) {
      if (skillState(p, def) !== 'usable') continue;
      const impl = skillImpl(def.effect);
      if (!impl || impl.todo || !impl.mods) continue;
      out.push({ owner, def, hooks: impl.mods, view: asView(s, owner) });
    }
  }
  return out;
}

const ctxOf = (m: ModSrc): ModCtx => ({ s: m.view, owner: m.owner, skill: m.def });

export function drawCountFor(s: ViewLike, drawer: SeatId, base: number): number {
  let n = base;
  for (const m of sources(s)) if (m.hooks.drawCount) n = m.hooks.drawCount(ctxOf(m), drawer, n);
  return Math.max(0, n);
}

export function drawAlts(s: ViewLike, drawer: SeatId): DrawPhaseAlt[] {
  return sources(s).flatMap((m) => m.hooks.drawPhase?.(ctxOf(m), drawer) ?? []);
}

/** 全部修飾器都允許才能指定（c01.b2 的「不能指定你」） */
export function canTarget(s: ViewLike, effect: string, by: SeatId, target: SeatId): boolean {
  return sources(s).every((m) => m.hooks.canTarget?.(ctxOf(m), effect, by, target) ?? true);
}

export function aliasesFor(s: ViewLike, seat: SeatId): Alias[] {
  return sources(s).flatMap((m) => m.hooks.aliases?.(ctxOf(m), seat) ?? []);
}

/**
 * 這次使用符合的替代用法（Alias）：牌以 `as` 指定的效果打出、來源（手牌／情報區）與 accept 都符合。
 * legal 用 aliasesFor 列出指令；結算端用這個把 Alias 的旗標套到實際使用上（Alias.unvoidable）。
 * 不是替代用法時回傳 null。
 */
export function aliasFor(s: ViewLike, act: Pick<Act, 'src' | 'by' | 'card' | 'as' | 'from'>): Alias | null {
  if (act.src !== 'card' || act.card === null || act.as === null) return null;
  const from = act.from === 'area' ? 'area' : 'hand';
  const card = act.card;
  const as = act.as;
  return aliasesFor(s, act.by).find((a) => a.from === from && a.as === as && a.accept(card)) ?? null;
}

/** 延伸的使用時機：每個修飾器一筆（anyTurn 只放寬該筆的時機） */
export function extraTimingFor(s: ViewLike, seat: SeatId, effect: string): ExtraTiming[] {
  return sources(s).flatMap((m) => {
    const r = m.hooks.extraTiming?.(ctxOf(m), seat, effect);
    return r && r.slots.length ? [{ slots: [...r.slots], ...(r.anyTurn ? { anyTurn: true } : {}) }] : [];
  });
}

/** 可多指定的目標數（各修飾器相加；牌與技能的 args 讀取） */
export function extraTargetsFor(s: ViewLike, effect: string, by: SeatId): number {
  return sources(s).reduce((n, m) => n + Math.max(0, m.hooks.extraTargets?.(ctxOf(m), effect, by) ?? 0), 0);
}

/** 被身分動作表指定時能否任選動作 */
export function idActionChoiceFor(s: ViewLike, seat: SeatId, card: string): boolean {
  return sources(s).some((m) => m.hooks.idActionChoice?.(ctxOf(m), seat, card) ?? false);
}

/** 經典：這個座位出局之前先判勝利 */
export function winBeforeElim(s: ViewLike, seat: SeatId): boolean {
  return sources(s).some((m) => m.hooks.winBeforeElim?.(ctxOf(m), seat) ?? false);
}

export function isUnrespondable(s: ViewLike, act: Act): boolean {
  return sources(s).some((m) => m.hooks.unrespondable?.(ctxOf(m), act) ?? false);
}

export function isUnvoidable(s: ViewLike, act: Act): boolean {
  if (sources(s).some((m) => m.hooks.unvoidable?.(ctxOf(m), act) ?? false)) return true;
  // 替代用法：Alias.unvoidable 與 ModHooks.unvoidable 語意一致，兩者任一成立就不可被作廢
  return !!aliasFor(s, act)?.unvoidable;
}

/** 傳遞中的情報不受 effect 影響：效果本身記下的 immune，或修飾器（c08.k3） */
export function isXmitImmune(s: ViewLike, x: Pick<Xmit, 'sender' | 'immune'>, effect: string): boolean {
  return x.immune.includes(effect) || sources(s).some((m) => m.hooks.xmitImmune?.(ctxOf(m), x, effect) ?? false);
}

/** 這張牌傳出時可選的傳遞方式：牌面的任選（抄檢）或修飾器加上的方式 */
export function modesFor(s: ViewLike, seat: SeatId, token: string): Mode[] {
  const intel = cardDef(token).intel;
  // 額外傳出（c13.b2）選了「方式任選」之後，第二次起的傳出可以任選傳遞方式
  const anyMode = intel.anyMode || (s.players[seat]!.turnFlags.includes('anyMode') && (s.xmitNth ?? 0) >= 1);
  const modes = new Set<Mode>(anyMode ? ['sealed', 'open', 'courier'] : [intel.mode]);
  for (const m of sources(s)) for (const x of m.hooks.transmitModes?.(ctxOf(m), seat, token) ?? []) modes.add(x);
  return (['sealed', 'open', 'courier'] as Mode[]).filter((x) => modes.has(x));
}

export function elimSuppressed(s: ViewLike, seat: SeatId): boolean {
  return sources(s).some((m) => m.hooks.elimSuppressed?.(ctxOf(m), seat) ?? false);
}

export function hideIdentityOnElim(s: ViewLike, seat: SeatId): boolean {
  return sources(s).some((m) => m.hooks.hideIdentityOnElim?.(ctxOf(m), seat) ?? false);
}

export function cardOverrideFor(s: ViewLike, act: Act): string | null {
  for (const m of sources(s)) {
    const r = m.hooks.cardOverride?.(ctxOf(m), act);
    if (r) return r;
  }
  return null;
}

export function triggersBeforeCheck(s: ViewLike, seat: SeatId): boolean {
  return sources(s).some((m) => m.hooks.triggersBeforeCheck?.(ctxOf(m), seat) ?? false);
}

export function coWinCandidates(s: ViewLike, seat: SeatId, winners: SeatId[]): SeatId[] {
  return [...new Set(sources(s).flatMap((m) => (m.owner === seat ? (m.hooks.coWinCandidates?.(ctxOf(m), seat, winners) ?? []) : [])))];
}

// ─── 性別（§6.3） ───

const charGenders = (c: CharacterDef): Gender[] => (c.gender === 'both' ? ['male', 'female'] : [c.gender]);

/**
 * 視為哪些性別：玩家性別（公開、選填）加上人物性別（只有翻開的人物才有）；c19 之類的修飾器可覆寫人物性別。
 * 只用公開資訊，所以 legal 可以從 view 計算。「蓋著」以 faceUp 為準，曾經翻開又蓋起的人物也視為沒有人物性別。
 */
export function genders(s: ViewLike, seat: SeatId): Gender[] {
  const p = s.players[seat]!;
  const out = new Set<Gender>();
  if (p.gender) out.add(p.gender);
  let ov: Gender[] | null = null;
  for (const m of sources(s)) {
    if (m.owner !== seat) continue;
    const r = m.hooks.genderOverride?.(ctxOf(m), seat);
    if (r) ov = [...(ov ?? []), ...r];
  }
  if (ov) for (const g of ov) out.add(g);
  else if (p.character && p.faceUp) for (const g of charGenders(characterDef(p.character))) out.add(g);
  return [...out];
}

export const isGender = (s: ViewLike, seat: SeatId, g: Gender): boolean => genders(s, seat).includes(g);
