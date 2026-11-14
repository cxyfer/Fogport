import { counts, type FCmd, type FView } from '@fogport/rules';
import type { BotPolicy } from '@platform/game-sdk';
import { classesOf } from './belief';

/** 初級：簡單規則加隨機（GAME_MODULE §5） */
export const easy: BotPolicy<FView, FCmd> = {
  level: 'easy',
  decide({ view: v, seat, legal, rng }) {
    if (legal.length === 1) return legal[0]!;
    const d = v.decision!;
    const has = (t: FCmd['t']) => legal.find((c) => c.t === t);
    switch (d.k) {
      case 'main': {
        const plays = legal.filter((c) => c.t === 'play' || c.t === 'skill');
        if (plays.length && rng.float() < 0.4) return rng.pick(plays);
        return has('end')!;
      }
      case 'receive': {
        const accept = has('accept')!;
        const reject = has('reject');
        if (!reject) return accept;
        const me = v.players[seat]!;
        const k = counts(me.area);
        const card = v.xmit?.card;
        if (card) {
          const cls = classesOf(card);
          if (cls.includes('forgery') && k.forgery >= 1) return reject;
          if (me.identity && cls.includes(me.identity.faction as 'tide')) return accept;
          return rng.float() < 0.5 ? accept : reject;
        }
        if (k.forgery >= 2) return reject;
        return rng.float() < 0.5 ? accept : reject;
      }
      case 'window': {
        const acts = legal.filter((c) => c.t !== 'pass');
        if (acts.length && rng.float() < 0.12) return rng.pick(acts);
        return has('pass')!;
      }
      default:
        return rng.pick(legal);
    }
  },
};
