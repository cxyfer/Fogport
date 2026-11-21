import { cardDef, type IntelClass } from '@fogport/content';
import type { ArgSet, CardImpl } from '../registry';
import { allSeats, union } from '../util';

const COLORS: IntelClass[] = ['tide', 'amber', 'forgery'];

/**
 * 委託（輕快，他人的「選牌之前」回應點）：宣告一種顏色（opt，公開），
 * 回合玩家這次必須傳出該顏色的情報；沒有就讓使用者檢視他的手牌，之後自由傳出。
 * 限制記在 FState.xmitConstraint，由 legal 的 constrainedHand 執行，傳出時清除。牌移出遊戲。
 */
export const commissionCard: CardImpl = {
  effect: 'commission',
  todo: false,
  meta: { tags: ['harm', 'info'], targetsHarm: true },
  bindsXmit: false,
  args(v, seat) {
    if (v.active === seat) return [];
    return COLORS.map((color): ArgSet => ({ opt: color }));
  },
  valid(s, act) {
    const color = typeof act.data.opt === 'string' ? act.data.opt : '';
    return COLORS.includes(color as IntelClass) && act.by !== s.active && s.players[s.active]!.alive && !s.xmit;
  },
  resolve(ctx) {
    const { s, act, ev } = ctx;
    const color = String(act.data.opt ?? '');
    if (!COLORS.includes(color as IntelClass)) return ctx.fizzle('cond');
    s.xmitConstraint = { by: act.by, color: color as IntelClass, forced: null };
    const active = s.players[s.active]!;
    // 手上沒有指定顏色：讓使用者檢視對方手牌（只有檢視者知道是哪幾張）
    if (active.hand.length && !active.hand.some((c) => cardDef(c).intel.classes.includes(color as IntelClass))) {
      for (const c of active.hand) s.known[c] = union(s.known[c] ?? [], [act.by]);
      ev.push({ t: 'hand-seen', seat: act.by, of: active.seat, cards: [...active.hand] });
    }
    ctx.exileCard(allSeats(s));
  },
};
