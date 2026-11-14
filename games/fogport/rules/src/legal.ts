import { ACTION_TIMING, cardDef, characterDef, type ActionId, type Point } from '@fogport/content';
import type { SeatId } from '@platform/game-sdk';
import { ownActive, skillUsable } from './engine';
import { paramsById } from './params';
import type { FCmd, FView, PView } from './types';
import { adjacent, isEncryptedFor, nextAliveV } from './view-util';

function pairs(xs: string[]): string[][] {
  const s = [...xs].sort();
  const out: string[][] = [];
  for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) out.push([s[i]!, s[j]!]);
  return out;
}

const others = (v: FView, seat: SeatId) => v.players.filter((p) => p.alive && p.seat !== seat);

function passiveOnV(p: PView, effect: string): boolean {
  if (!p.alive || !p.faceUp || !p.character) return false;
  return characterDef(p.character).skills.some((k) => k.kind === 'passive' && k.effect === effect);
}

/** 可以被焚毀的情報：存活玩家情報區中未加密的牌 */
function burnable(v: FView, forgeryOnlyOf: SeatId | null = null): Array<{ target: SeatId; ref: string }> {
  const out: Array<{ target: SeatId; ref: string }> = [];
  for (const p of v.players) {
    if (!p.alive) continue;
    if (forgeryOnlyOf !== null && p.seat !== forgeryOnlyOf) continue;
    for (const e of p.area) {
      if (isEncryptedFor(v, e.card)) continue;
      if (forgeryOnlyOf !== null && !cardDef(e.card).intel.classes.includes('forgery')) continue;
      out.push({ target: p.seat, ref: e.card });
    }
  }
  return out;
}

/** 回應類效果（牌或技能共用）在此回應點的合法參數 */
function responseArgs(v: FView, seat: SeatId, effect: string, point: Point): Array<Partial<FCmd> & object> | null {
  const x = v.xmit;
  const top = v.stack[v.stack.length - 1];
  switch (effect) {
    case 'void':
    case 'discardVoid':
      return top && !top.voided ? [{}] : null;
    case 'periscope':
    case 'peekXmit':
      return x && !x.faceUp && x.card === null ? [{}] : null;
    case 'broadcast':
      return x && !x.faceUp ? [{}] : null;
    case 'switch':
      return x ? [{}] : null;
    case 'reroute':
    case 'reverse':
      if (!x) return null;
      if (x.mode !== 'courier') return [{}];
      return v.players.filter((p) => p.alive && p.seat !== x.sender && p.seat !== x.target).map((p) => ({ target: p.seat }));
    case 'blockade':
    case 'blockOther':
      if (!x) return null;
      return v.players.filter((p) => p.alive && p.seat !== x.sender && !x.skip.includes(p.seat)).map((p) => ({ target: p.seat }));
    case 'rush':
      if (!x) return null;
      return v.players.filter((p) => p.alive && p.seat !== x.sender && !x.must.includes(p.seat)).map((p) => ({ target: p.seat }));
    case 'skipSelf':
      return x && x.sender !== seat && !x.skip.includes(seat) ? [{}] : null;
    case 'return':
    case 'returnRecv':
      return x && x.declared && !x.declared.forced && x.declared.seat !== seat ? [{}] : null;
    case 'intercept': {
      if (!x) return null;
      const r = point === 'recv' ? (x.declared?.seat ?? null) : x.declared ? null : x.candidate;
      return r !== null && r !== seat ? [{}] : null;
    }
    case 'adjIntercept': {
      if (!x || !x.declared) return null;
      const r = x.declared.seat;
      return r !== seat && adjacent(v, seat, r) ? [{}] : null;
    }
  }
  return null;
}

function mainArgs(v: FView, seat: SeatId, effect: string): Array<Partial<FCmd> & object> {
  const me = v.players[seat]!;
  switch (effect) {
    case 'dispatch':
    case 'draw':
      return [{}];
    case 'countersign':
      return others(v, seat).map((p) => ({ target: p.seat }));
    case 'idPeek':
      return others(v, seat)
        .filter((p) => p.identity === null)
        .map((p) => ({ target: p.seat }));
    case 'frisk':
    case 'lookHand':
    case 'steal':
      return others(v, seat)
        .filter((p) => p.handCount > 0)
        .map((p) => ({ target: p.seat }));
    case 'burn':
      return burnable(v);
    case 'cleanse':
      return burnable(v, seat).map((b) => ({ ref: b.ref }));
    case 'recall':
      return v.discard.length ? [{}] : [];
    case 'giveDraw':
      return me.hand.length ? others(v, seat).map((p) => ({ target: p.seat })) : [];
    case 'trade':
      return me.hand.length
        ? others(v, seat)
            .filter((p) => p.handCount > 0)
            .map((p) => ({ target: p.seat }))
        : [];
    case 'burnPay': {
      if (me.hand.length < 2) return [];
      const targets = burnable(v);
      return pairs(me.hand).flatMap((cards) => targets.map((b) => ({ ...b, cards })));
    }
  }
  return [];
}

function mainCommands(v: FView, seat: SeatId): FCmd[] {
  const me = v.players[seat]!;
  const out: FCmd[] = [{ t: 'end' }];
  if (v.plays >= paramsById(v.rulesetId).mainActionCap) return out;
  if (me.character && !me.faceUp) out.push({ t: 'reveal' });
  const timing = ACTION_TIMING[v.ruleset];
  for (const c of me.hand) {
    const action = cardDef(c).action as ActionId;
    if (timing[action] !== 'main') continue;
    for (const a of mainArgs(v, seat, action)) out.push({ t: 'play', card: c, ...a } as FCmd);
  }
  const sk = ownActive(me);
  if (sk && sk.timing[v.ruleset] === 'main' && skillUsable(v.ruleset, me, sk)) {
    for (const a of mainArgs(v, seat, sk.effect)) out.push({ t: 'skill', skill: sk.id, ...a } as FCmd);
  }
  return out;
}

function windowCommands(v: FView, seat: SeatId, point: Point): FCmd[] {
  const me = v.players[seat]!;
  const out: FCmd[] = [{ t: 'pass' }];
  const timing = ACTION_TIMING[v.ruleset];
  for (const c of me.hand) {
    const action = cardDef(c).action;
    const t = timing[action];
    if (t === 'main' || !t.includes(point)) continue;
    // 調包需要另一張手牌可以換上
    if (action === 'switch' && me.hand.length < 2) continue;
    const args = responseArgs(v, seat, action, point);
    if (args) for (const a of args) out.push({ t: 'play', card: c, ...a } as FCmd);
  }
  const sk = ownActive(me);
  if (sk) {
    const t = sk.timing[v.ruleset];
    if (t !== 'main' && t.includes(point) && skillUsable(v.ruleset, me, sk)) {
      if (sk.effect === 'discardVoid') {
        if (responseArgs(v, seat, sk.effect, point)) for (const cards of pairs(me.hand)) out.push({ t: 'skill', skill: sk.id, cards });
      } else {
        const args = responseArgs(v, seat, sk.effect, point);
        if (args) for (const a of args) out.push({ t: 'skill', skill: sk.id, ...a } as FCmd);
      }
    }
  }
  return out;
}

function transmitCommands(v: FView, seat: SeatId): FCmd[] {
  const me = v.players[seat]!;
  const out: FCmd[] = [];
  const freeDir = passiveOnV(me, 'freeDir');
  for (const c of me.hand) {
    const intel = cardDef(c).intel;
    if (intel.mode === 'courier') {
      for (const p of others(v, seat)) out.push({ t: 'transmit', card: c, target: p.seat });
      continue;
    }
    const choosable = freeDir || (v.ruleset === 'brisk' && intel.markers.includes('redirect'));
    if (choosable) {
      out.push({ t: 'transmit', card: c, dir: 'cw' }, { t: 'transmit', card: c, dir: 'ccw' });
    } else {
      out.push({ t: 'transmit', card: c, dir: intel.dir });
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
      return me.options.flatMap((character) => {
        if (v.ruleset === 'brisk')
          return [
            { t: 'pick', character, faceUp: true },
            { t: 'pick', character, faceUp: false },
          ] as FCmd[];
        return [{ t: 'pick', character, faceUp: !characterDef(character).classicHidden }] as FCmd[];
      });
    }
    case 'main':
      return d.seat === seat ? mainCommands(v, seat) : [];
    case 'transmit':
      return d.seat === seat ? transmitCommands(v, seat) : [];
    case 'receive':
      if (d.seat !== seat) return [];
      return d.canReject ? [{ t: 'accept' }, { t: 'reject' }] : [{ t: 'accept' }];
    case 'window':
      if (!d.seats.includes(seat) || d.mine) return [];
      return windowCommands(v, seat, d.point);
    case 'discard':
    case 'recall-discard':
      return d.seat === seat ? me.hand.map((card) => ({ t: 'discard', card }) as FCmd) : [];
    case 'give':
      return d.seat === seat ? me.hand.map((card) => ({ t: 'give', card }) as FCmd) : [];
    case 'swap':
      return d.seat === seat ? me.hand.map((card) => ({ t: 'swap', card }) as FCmd) : [];
    case 'heir':
      return d.seat === seat ? others(v, seat).map((p) => ({ t: 'heir', target: p.seat }) as FCmd) : [];
  }
}

/** 逾時預設動作（RULES §11），一定在 legal 裡 */
export function timeoutCommand(v: FView, seat: SeatId): FCmd {
  const d = v.decision!;
  const me = v.players[seat]!;
  switch (d.k) {
    case 'pick': {
      const character = me.options![0]!;
      return { t: 'pick', character, faceUp: v.ruleset === 'brisk' ? true : !characterDef(character).classicHidden };
    }
    case 'main':
      return { t: 'end' };
    case 'transmit': {
      const c = me.hand[0]!;
      const intel = cardDef(c).intel;
      if (intel.mode === 'courier') return { t: 'transmit', card: c, target: nextAliveV(v, seat) };
      return { t: 'transmit', card: c, dir: intel.dir };
    }
    case 'receive':
      return d.canReject ? { t: 'reject' } : { t: 'accept' };
    case 'window':
      return { t: 'pass' };
    case 'discard':
    case 'recall-discard':
      return { t: 'discard', card: me.hand[0]! };
    case 'give':
      return { t: 'give', card: me.hand[0]! };
    case 'swap':
      return { t: 'swap', card: me.hand[0]! };
    case 'heir':
      return { t: 'heir', target: nextAliveV(v, seat) };
  }
}
