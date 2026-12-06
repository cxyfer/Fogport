import { counts, type FCmd, type FView } from '@fogport/rules';
import type { BotPolicy } from '@platform/game-sdk';
import { classesOf, myFaction } from './belief';

/** 初級：簡單規則加隨機（GAME_MODULE §5）；每個決策種類都有預設動作，不會卡死 */
export const easy: BotPolicy<FView, FCmd> = {
  level: 'easy',
  decide({ view: v, seat, legal, rng }) {
    if (!legal.length) throw new Error('easy: no legal command');
    if (legal.length === 1) return legal[0]!;
    const d = v.decision;
    if (!d) return legal[0]!;
    const has = (t: FCmd['t']) => legal.find((c) => c.t === t);

    switch (d.k) {
      case 'main': {
        const plays = legal.filter((c) => c.t === 'play' || c.t === 'skill');
        if (plays.length && rng.float() < 0.4) return rng.pick(plays);
        return has('end') ?? rng.pick(legal);
      }
      case 'receive': {
        const accept = has('accept');
        const reject = has('reject');
        if (accept && !reject) return accept;
        const me = v.players[seat]!;
        const k = counts(me.area);
        const card = v.xmit?.card;
        if (card) {
          const cls = classesOf(card);
          if (cls.includes('forgery') && k.forgery >= 1) return reject ?? accept ?? legal[0]!;
          const mine = myFaction(v, seat);
          if (mine !== 'drifter' && cls.includes(mine)) return accept ?? legal[0]!;
          return rng.float() < 0.5 ? (accept ?? legal[0]!) : (reject ?? accept ?? legal[0]!);
        }
        if (k.forgery >= 2) return reject ?? accept ?? legal[0]!;
        return rng.float() < 0.5 ? (accept ?? legal[0]!) : (reject ?? accept ?? legal[0]!);
      }
      case 'window': {
        const acts = legal.filter((c) => c.t !== 'pass');
        if (acts.length && rng.float() < 0.12) return rng.pick(acts);
        return has('pass') ?? rng.pick(legal);
      }
      case 'offer': {
        const acts = legal.filter((c) => c.t !== 'pass');
        if (acts.length && rng.float() < 0.3) return rng.pick(acts);
        return has('pass') ?? rng.pick(legal);
      }
      case 'discard':
        return rng.pick(legal);
      default:
        return rng.pick(legal);
    }
  },
};
