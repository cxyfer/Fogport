import { canTarget } from '../mods';
import type { ArgSet, CardImpl } from '../registry';
import { moveCard, rng } from '../util';
import { resolveIdentityAction } from './probe';

/**
 * 布告（輕快，自己回合的出牌階段）：與另一名玩家各隨機交出一張手牌（雙方都要有手牌）。
 * 被收下當情報時（onReceivedAsIntel）：收下者依自己的身分執行牌面上的動作，牌留在情報區。
 */
export const noticeCard: CardImpl = {
  effect: 'notice',
  todo: false,
  meta: { tags: ['help', 'info'] },
  bindsXmit: false,
  args(v, seat) {
    if (!v.players[seat]!.hand.length) return [];
    const out: ArgSet[] = [];
    for (const p of v.players) {
      if (!p.alive || p.seat === seat || p.handCount === 0 || !canTarget(v, 'notice', seat, p.seat)) continue;
      out.push({ targets: [p.seat] });
    }
    return out;
  },
  valid(s, act) {
    const t = act.targets[0];
    return t !== undefined && s.players[act.by]!.hand.length > 0 && s.players[t]!.hand.length > 0;
  },
  resolve(ctx) {
    const { s, act, ev } = ctx;
    const target = act.targets[0]!;
    const me = s.players[act.by]!;
    const you = s.players[target]!;
    if (!me.hand.length || !you.hand.length) return ctx.fizzle('cond');
    // 各抽一張再交換；兩張牌只有交換的雙方知道（give 事件的 redact 會遮蔽）
    const r = rng(s);
    const mine = r.pick(me.hand);
    const yours = r.pick(you.hand);
    moveCard(s, act.by, target, mine, [act.by, target]);
    moveCard(s, target, act.by, yours, [act.by, target]);
    ev.push({ t: 'give', from: act.by, to: target, card: mine });
    ev.push({ t: 'give', from: target, to: act.by, card: yours });
  },
  onReceivedAsIntel(ctx) {
    const token = ctx.act.ref;
    if (!token) return ctx.fizzle('cond');
    resolveIdentityAction(ctx, token, ctx.act.by, ctx.act.by);
  },
};
