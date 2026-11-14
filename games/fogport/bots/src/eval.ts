import { cardDef, type IntelClass } from '@fogport/content';
import { counts, type FView } from '@fogport/rules';
import type { SeatId } from '@platform/game-sdk';
import { myFaction, teammate, unknownClassDist, type Belief } from './belief';

/**
 * 情報 `classes` 進入座位 q 的情報區，對我方的期望收益。
 * 正值＝對我有利。勝負與出局的臨界點給很大的權重。
 */
export function gainOf(v: FView, b: Belief[], me: SeatId, classes: IntelClass[], q: SeatId): number {
  const p = v.players[q]!;
  if (!p.alive) return 0;
  const k = counts(p.area);
  const mine = myFaction(v, me);
  let g = 0;
  for (const X of ['tide', 'amber'] as const) {
    if (!classes.includes(X)) continue;
    const pX = q === me ? (mine === X ? 1 : 0) : b[q]![X];
    const after = k[X] + 1;
    const w = after >= 3 ? 12 : after === 2 ? 2 : 1;
    const sign = mine === X ? 1 : -1;
    g += sign * pX * w;
  }
  if (mine === 'drifter' && q === me) {
    const trueN = classes.filter((c) => c !== 'forgery').length;
    g += trueN * (v.ruleset === 'brisk' && k.trueCards + trueN >= 6 ? 12 : 1);
  }
  if (classes.includes('forgery')) {
    const after = k.forgery + 1;
    const w = after >= 3 ? 7 : after === 2 ? 1.5 : 0.6;
    const t = teammate(b, v, me, q);
    g += (1 - 2 * t) * w;
  }
  return g;
}

/** 看不到內容的情報：依傳出者是否可能是隊友，調整類別分布後求期望 */
export function expectedGainUnknown(v: FView, b: Belief[], me: SeatId, sender: SeatId, q: SeatId): number {
  const d = unknownClassDist(v);
  const mine = myFaction(v, me);
  const t = teammate(b, v, me, sender);
  // 隊友傾向送己方情報，敵人傾向送偽報
  const shift = mine === 'drifter' ? 0 : 2 * t - 1;
  const w: Record<IntelClass, number> = {
    tide: d.tide * (mine === 'tide' ? 1 + 0.6 * shift : 1 - 0.3 * shift),
    amber: d.amber * (mine === 'amber' ? 1 + 0.6 * shift : 1 - 0.3 * shift),
    forgery: d.forgery * (1 - 0.6 * shift),
  };
  const z = w.tide + w.amber + w.forgery || 1;
  return (
    (w.tide / z) * gainOf(v, b, me, ['tide'], q) +
    (w.amber / z) * gainOf(v, b, me, ['amber'], q) +
    (w.forgery / z) * gainOf(v, b, me, ['forgery'], q)
  );
}

/** 手牌保留價值：行動用途＋當情報傳出的用途 */
export function keepScore(v: FView, me: SeatId, token: string): number {
  const c = cardDef(token);
  const mine = myFaction(v, me);
  const actionValue: Record<string, number> = {
    void: 2.5,
    dispatch: 2,
    intercept: 1.6,
    return: 1.4,
    burn: 1.5,
    switch: 1.2,
    rush: 1.1,
    blockade: 0.9,
    reroute: 0.9,
    periscope: 1,
    countersign: 1,
    frisk: 1.2,
  };
  let s = actionValue[c.action] ?? 1;
  for (const cls of c.intel.classes) {
    if (cls === mine) s += 1.5;
    else if (cls === 'forgery') s += 0.8;
    else if (mine === 'drifter') s += 0.6;
    else s -= 0.3;
  }
  return s;
}
