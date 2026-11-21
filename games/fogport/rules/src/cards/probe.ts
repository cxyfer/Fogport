import { cardDef, type IdentityAction } from '@fogport/content';
import type { SeatId } from '@platform/game-sdk';
import { canTarget, idActionChoiceFor } from '../mods';
import { idTableAction, runIdAction } from '../prim/idtable';
import type { ArgSet, CardImpl, FxCtx } from '../registry';

/**
 * 探口風／布告共用的身分動作表結算（原語 15）。
 * phase 0：依牌面與對象身分開始；phase 1：c01.k2 的任選動作；phase 2：棄 1 時本人選牌。
 * 回傳 true＝已結算完畢（沒有在等選擇）。
 */
export function resolveIdentityAction(ctx: FxCtx, token: string, seat: SeatId, by: SeatId): boolean {
  const { s, ev } = ctx;
  const p = s.players[seat]!;
  const base = idTableAction(s, token, seat);
  if (!base) {
    ctx.fizzle('cond');
    return true;
  }
  const askDiscard = (): boolean => {
    const hand = [...p.hand];
    if (hand.length <= 1) return false;
    ctx.ask(seat, { q: 'cards', zone: 'hand', owner: seat, options: hand, pickMin: 1, pickMax: 1, done: false, label: 'idActionDiscard' }, 2);
    return true;
  };
  if (ctx.phase === 0) {
    // c01.k2：被身分動作表指定時改由本人任選動作
    if (idActionChoiceFor(s, seat, token)) {
      ctx.ask(seat, { q: 'option', options: ['draw2', 'discard1'], label: 'idActionChoice' }, 1);
      return false;
    }
    if (base === 'discard1' && askDiscard()) return false;
    runIdAction(s, seat, base, by, ev);
    return true;
  }
  if (ctx.phase === 1) {
    const action = String(ctx.answer?.[0] ?? base) as IdentityAction;
    if (action === 'discard1' && askDiscard()) return false;
    runIdAction(s, seat, action, by, ev);
    return true;
  }
  const card = String(ctx.answer?.[0] ?? '');
  runIdAction(s, seat, 'discard1', by, ev, card || undefined);
  return true;
}

/**
 * 探口風（兩套規則組，自己回合的出牌階段）：面朝下交給一名玩家，對方依自己的身分執行牌面動作，之後移出遊戲。
 * 面朝下使用（hiddenPlay）：功能種類公開，實體 token 只有使用者與目標知道（ENGINE_DESIGN §11.3）。
 */
export const probeCard: CardImpl = {
  effect: 'probe',
  todo: false,
  meta: { tags: ['harm', 'info'], targetsHarm: true },
  bindsXmit: false,
  args(v, seat) {
    const out: ArgSet[] = [];
    for (const p of v.players) {
      if (!p.alive || p.seat === seat || !canTarget(v, 'probe', seat, p.seat)) continue;
      out.push({ targets: [p.seat] });
    }
    return out;
  },
  valid(s, act) {
    const t = act.targets[0];
    return t !== undefined && !!act.card && !!cardDef(act.card).identityTable && s.players[t]!.alive;
  },
  hiddenPlay(act) {
    return [...act.targets];
  },
  resolve(ctx) {
    const token = ctx.act.card;
    const target = ctx.act.targets[0];
    if (!token || target === undefined) return ctx.fizzle('cond');
    // 被挑撥改目標時，新目標也要知道是哪張牌
    ctx.addKnower(target);
    if (resolveIdentityAction(ctx, token, target, ctx.act.by)) ctx.exileCard();
  },
};
