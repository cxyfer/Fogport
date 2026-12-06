import type { CardImpl } from '../registry';

/**
 * 退件（輕快）：取消這次接收，情報繼續往下傳；不能用在必須收下的情況，也不能用在傳出者身上（D-RULE-08）。
 * 取消後 commit 會把它視為拒收（不算自願拒收）。
 */
export const cancelRecvCard: CardImpl = {
  effect: 'cancelRecv',
  todo: false,
  meta: { tags: ['defense', 'xmit'] },
  bindsXmit: true,
  args(v, seat) {
    const x = v.xmit;
    return x && x.declared && !x.declared.forced && x.declared.seat !== seat ? [{}] : [];
  },
  valid(s, act) {
    const x = s.xmit;
    return !!x?.declared && !x.declared.forced && x.declared.seat !== act.by;
  },
  resolve(ctx) {
    const x = ctx.s.xmit;
    if (!x || !x.declared || x.declared.forced) return ctx.fizzle('cond');
    ctx.ev.push({ t: 'cancel', seat: x.declared.seat });
    x.declared = null;
  },
};
