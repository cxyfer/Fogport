import { cardDef, CONTENT_TEXT, isCardToken, skillDef, type Locale } from '@fogport/content';
import type { FCmd, FEvent, StackItem } from '@fogport/rules';
import type { SeatId } from '@platform/game-sdk';

export type T = (key: string, params?: Record<string, string | number>) => string;

/** 內容文字查詢（牌名、技能名、人物名）：未知 token 不拋錯 */
export function content(locale: Locale) {
  const c = CONTENT_TEXT[locale];
  return {
    c,
    card: (token: string | null) => (token && isCardToken(token) ? c.actions[cardDef(token).action].name : '？'),
    intel: (token: string) => {
      if (!isCardToken(token)) return '？';
      const d = cardDef(token);
      return `${d.intel.classes.map((k) => c.classes[k]).join('＋')}・${c.modes[d.intel.mode]}`;
    },
    skill: (id: string | null) => (id && c.skills[id] ? c.skills[id]!.name : '？'),
    character: (id: string | null) => (id && c.characters[id] ? c.characters[id]!.name : '？'),
    faction: (f: string) => c.factions[f as 'tide']?.name ?? f,
  };
}

export function itemName(locale: Locale, item: Pick<StackItem, 'card' | 'skill' | 'src'>): string {
  const x = content(locale);
  return item.src === 'skill' ? x.skill(item.skill) : x.card(item.card);
}

/** 把一個事件寫成一行日誌；回傳 null 表示不需要記錄 */
export function describeEvent(e: FEvent, t: T, locale: Locale, name: (s: SeatId) => string, viewerSeat: SeatId | null, stack: StackItem[]): string | null {
  const x = content(locale);
  const target = (s: SeatId | null) => (s === null ? '' : t('fogport.log.target', { name: name(s) }));
  const colon = (v: string | null | undefined) => (v ? t('fogport.log.colon', { x: v }) : '');
  const route = (dir: 'cw' | 'ccw', tgt: SeatId | null) =>
    tgt !== null ? t('fogport.log.route.target', { name: name(tgt) }) : t('fogport.log.route.dir', { dir: x.c.dirs[dir] });
  switch (e.t) {
    case 'picked':
      return t('fogport.log.picked', { name: name(e.seat) });
    case 'characters':
      return t('fogport.log.characters');
    case 'turn':
      return t('fogport.log.turn', { turn: e.turn, name: name(e.seat) });
    case 'draw':
      if (e.seat === viewerSeat && e.cards.length) return t('fogport.log.drawSelf', { cards: e.cards.map((c) => x.card(c)).join('、') });
      return t('fogport.log.draw', { name: name(e.seat), count: e.count });
    case 'reshuffle':
      return t('fogport.log.reshuffle', { count: e.count });
    case 'play':
      return t('fogport.log.play', { name: name(e.seat), card: x.card(e.card), target: target(e.target) });
    case 'skill':
      return t('fogport.log.skill', { name: name(e.seat), skill: x.skill(e.skill), target: target(e.target) });
    case 'flip':
      return e.faceUp ? t('fogport.log.flipUp', { name: name(e.seat), character: x.character(e.character) }) : t('fogport.log.flipDown', { name: name(e.seat) });
    case 'window':
      return t('fogport.log.window', { point: x.c.points[e.point] });
    case 'window-closed':
      return null;
    case 'resolve': {
      const item = stack.find((s) => s.id === e.item);
      const what = item ? itemName(locale, item) : '？';
      return t(e.voided ? 'fogport.log.resolveVoided' : 'fogport.log.resolve', { what });
    }
    case 'transmit':
      return t(e.fromDeck ? 'fogport.log.transmitFromDeck' : 'fogport.log.transmit', { name: name(e.seat), mode: x.c.modes[e.mode], route: route(e.dir, e.target) });
    case 'arrive':
      return t('fogport.log.arrive', { name: name(e.seat) });
    case 'accept':
      return t('fogport.log.accept', { name: name(e.seat) });
    case 'reject':
      return t('fogport.log.reject', { name: name(e.seat) });
    case 'declare':
      return t(e.forced ? 'fogport.log.declareForced' : 'fogport.log.declare', { name: name(e.seat) });
    case 'cancel':
      return t('fogport.log.cancel', { name: name(e.seat) });
    case 'received':
      return t('fogport.log.received', { name: name(e.seat), intel: x.intel(e.card) });
    case 'peek':
      return t('fogport.log.peek', { name: name(e.seat), card: colon(e.card ? x.intel(e.card) : null) });
    case 'id-seen':
      return t('fogport.log.idSeen', { name: name(e.seat), of: name(e.of), identity: colon(e.identity ? x.faction(e.identity.faction) : null) });
    case 'hand-seen':
      return t('fogport.log.handSeen', { name: name(e.seat), of: name(e.of), cards: colon(e.cards.length ? e.cards.map((c) => x.card(c)).join('、') : null) });
    case 'give':
      return t('fogport.log.give', { from: name(e.from), to: name(e.to), card: colon(e.card ? x.card(e.card) : null) });
    case 'take':
      return t('fogport.log.take', { name: name(e.seat), from: name(e.from), card: colon(e.card ? x.card(e.card) : null) });
    case 'recall':
      return t('fogport.log.recall', { name: name(e.seat), card: x.card(e.card) });
    case 'discard':
      // 打出的牌進棄牌堆不另外記錄，避免和「打出」重複
      if (e.reason === 'played') return null;
      return t('fogport.log.discard', { name: name(e.seat), card: x.card(e.card) });
    case 'burn':
      return t('fogport.log.burn', { by: name(e.by), name: name(e.seat), card: x.intel(e.card) });
    case 'swap':
      return t('fogport.log.swap', { name: name(e.seat), card: colon(e.card && e.faceUp ? x.intel(e.card) : null) });
    case 'broadcast':
      return t('fogport.log.broadcast', { card: x.intel(e.card) });
    case 'redirect':
      return t('fogport.log.redirect', { route: route(e.dir, e.target) });
    case 'flag':
      return t(e.flag === 'must' ? 'fogport.log.flagMust' : 'fogport.log.flagSkip', { name: name(e.seat) });
    case 'eliminated':
      return e.by !== null && e.by !== e.seat
        ? t('fogport.log.eliminatedBy', { name: name(e.seat), by: name(e.by), faction: x.faction(e.identity.faction) })
        : t('fogport.log.eliminated', { name: name(e.seat), faction: x.faction(e.identity.faction) });
    case 'knocked-out':
      return t('fogport.log.knockedOut', { name: name(e.seat), faction: x.faction(e.identity.faction) });
    case 'no-intel':
      return t('fogport.log.noIntel', { name: name(e.seat) });
    case 'mission':
      return t('fogport.log.mission', { name: name(e.seat) });
    case 'end':
      return t('fogport.log.end', { winners: e.winners.length ? e.winners.map(name).join('、') : t('fogport.log.none') });
  }
}

/** 指令的簡短描述（窗口已送出的提示、按鈕） */
export function describeCmd(cmd: FCmd, t: T, locale: Locale, name: (s: SeatId) => string): string {
  const x = content(locale);
  switch (cmd.t) {
    case 'pass':
      return t('fogport.btn.pass');
    case 'play':
      return t('fogport.btn.play', { name: x.card(cmd.card) }) + (cmd.target !== undefined ? t('fogport.log.target', { name: name(cmd.target) }) : '');
    case 'skill':
      return t('fogport.btn.skill', { name: x.skill(cmd.skill) }) + (cmd.target !== undefined ? t('fogport.log.target', { name: name(cmd.target) }) : '');
    case 'accept':
      return t('fogport.btn.accept');
    case 'reject':
      return t('fogport.btn.reject');
    case 'end':
      return t('fogport.btn.end');
    case 'reveal':
      return t('fogport.btn.reveal');
    case 'heir':
      return t('fogport.btn.heir', { name: name(cmd.target) });
    default:
      return cmd.t;
  }
}

/** 技能標籤（隱／顯／限定／被動） */
export function skillTag(locale: Locale, id: string, ruleset: 'brisk' | 'classic'): string {
  const c = CONTENT_TEXT[locale];
  const s = skillDef(id);
  if (s.kind === 'passive') return c.skillTags.passive;
  if (ruleset === 'brisk') return s.brisk === 'covert' ? c.skillTags.covert : c.skillTags.overt;
  return s.classicLimited ? c.skillTags.limited : '';
}
