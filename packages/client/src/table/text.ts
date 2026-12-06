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
    character: (id: string | null) => (id && c.characters[id as keyof typeof c.characters] ? c.characters[id as keyof typeof c.characters]!.name : '？'),
    faction: (f: string) => c.factions[f as 'tide']?.name ?? f,
    mission: (id: string | null) => (id && c.missions[id] ? c.missions[id]! : '？'),
    point: (p: keyof typeof c.points) => c.points[p],
  };
}

export function itemName(locale: Locale, item: Pick<StackItem, 'card' | 'skill' | 'src'>): string {
  const x = content(locale);
  return item.src === 'skill' ? x.skill(item.skill) : x.card(item.card);
}

/** 選項代碼的顯示文字（顏色、抽牌方式、技能自己的選項）；未知代碼原樣顯示 */
export function optLabel(locale: Locale, opt: string): string {
  const c = CONTENT_TEXT[locale];
  if (opt === 'tide' || opt === 'amber' || opt === 'forgery') return c.classes[opt];
  if (opt === 'draw2' || opt === 'discard1') return c.identityActions[opt];
  const known: Record<string, [string, string]> = {
    std: ['一般抽牌', 'Normal draw'],
    draw: ['抽 1 張', 'Draw 1'],
    draw4: ['抽 4 張', 'Draw 4'],
    all: ['全部', 'Everyone'],
    one: ['指定一人', 'One player'],
    two: ['指定兩人', 'Two players'],
    skip: ['不處理', 'Skip'],
    burn: ['焚毀', 'Burn'],
    place: ['放置', 'Place'],
    reveal: ['翻開', 'Reveal'],
    keep: ['保留', 'Keep'],
    discard2: ['棄 2 張', 'Discard 2'],
  };
  const hit = known[opt];
  return hit ? hit[locale === 'en' ? 1 : 0] : opt;
}

/** 引擎觸發點名稱；沒有對應字串時原樣顯示 */
export function trigName(t: T, id: string): string {
  const key = `fogport.trig.${id}`;
  const text = t(key);
  return text === key ? id : text;
}

/** 把一個事件寫成一行日誌；回傳 null 表示不需要記錄 */
export function describeEvent(e: FEvent, t: T, locale: Locale, name: (s: SeatId) => string, viewerSeat: SeatId | null, stack: StackItem[]): string | null {
  const x = content(locale);
  const target = (s: SeatId | null) => (s === null ? '' : t('fogport.log.target', { name: name(s) }));
  const targets = (ss: SeatId[]) => (ss.length ? t('fogport.log.targets', { names: ss.map(name).join('、') }) : '');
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
      return t('fogport.log.play', { name: name(e.seat), card: e.card ? x.card(e.card) : t('fogport.log.hiddenCard'), target: targets(e.targets) });
    case 'skill':
      return t('fogport.log.skill', { name: name(e.seat), skill: x.skill(e.skill), target: targets(e.targets) });
    case 'flip':
      return e.faceUp ? t('fogport.log.flipUp', { name: name(e.seat), character: x.character(e.character) }) : t('fogport.log.flipDown', { name: name(e.seat) });
    case 'window':
      return t('fogport.log.window', { point: x.c.points[e.point] });
    case 'window-closed':
      return null;
    case 'offer':
      return t('fogport.log.offer', { trigger: trigName(t, e.trig) });
    case 'offer-closed':
      return null;
    case 'resolve': {
      const item = stack.find((s) => s.id === e.item);
      const what = item ? itemName(locale, item) : '？';
      return t(e.voided ? 'fogport.log.resolveVoided' : 'fogport.log.resolve', { what });
    }
    case 'fizzle': {
      const what = e.skill ? x.skill(e.skill) : t('fogport.log.someCard');
      return t('fogport.log.fizzle', { what });
    }
    case 'trigger':
      return t('fogport.log.trigger', { name: name(e.seat), skill: x.skill(e.skill), trigger: trigName(t, e.trig) });
    case 'transmit':
      return t(e.fromDeck ? 'fogport.log.transmitFromDeck' : 'fogport.log.transmit', {
        name: name(e.seat),
        mode: x.c.modes[e.mode],
        route: route(e.dir, e.target),
      });
    case 'arrive':
      return t('fogport.log.arrive', { name: name(e.seat) });
    case 'accept':
      return t('fogport.log.accept', { name: name(e.seat) });
    case 'reject':
      return t('fogport.log.reject', { name: name(e.seat) });
    case 'declare':
      return t(e.forced ? 'fogport.log.declareForced' : 'fogport.log.declare', { name: name(e.seat) });
    case 'announce':
      return t('fogport.log.announce', { name: name(e.seat), what: optLabel(locale, e.value) });
    case 'cancel':
      return t('fogport.log.cancel', { name: name(e.seat) });
    case 'received':
      return t('fogport.log.received', { name: name(e.seat), intel: x.intel(e.card) });
    case 'place':
      return t('fogport.log.place', {
        by: name(e.by),
        name: name(e.seat),
        cards: e.cards.map((c) => x.intel(c)).join('、'),
        how: t(e.via === 'direct' ? 'fogport.log.place.direct' : 'fogport.log.place.placed'),
      });
    case 'peek':
      return t('fogport.log.peek', { name: name(e.seat), card: colon(e.card ? x.intel(e.card) : null) });
    case 'reveal-top':
      return t('fogport.log.revealTop', { cards: e.cards.map((c) => x.intel(c)).join('、') });
    case 'look': {
      if (e.seat === viewerSeat || e.seat === -1) return t('fogport.log.lookSelf', { zone: e.zone, cards: e.cards.map((c) => x.card(c)).join('、') });
      const who = e.owner !== null ? t('fogport.log.look.of', { name: name(e.owner) }) : t('fogport.log.look.zone', { zone: e.zone });
      return t('fogport.log.look', { name: name(e.seat), of: who, count: e.cards.length });
    }
    case 'deck-put':
      return e.seat === viewerSeat
        ? t('fogport.log.deckPutSelf', { top: e.top, bottom: e.bottom, cards: e.cards.map((c) => x.card(c)).join('、') })
        : t('fogport.log.deckPut', { name: name(e.seat), top: e.top, bottom: e.bottom });
    case 'exile':
      return e.card ? t('fogport.log.exile', { card: x.intel(e.card) }) : t('fogport.log.exileHidden');
    case 'id-seen':
      return t('fogport.log.idSeen', { name: name(e.seat), of: name(e.of), identity: colon(e.identity ? x.faction(e.identity.faction) : null) });
    case 'id-reveal':
      return t('fogport.log.idReveal', { name: name(e.seat), faction: x.faction(e.identity.faction) });
    case 'id-guess':
      return t(e.correct ? 'fogport.log.idGuessRight' : 'fogport.log.idGuessWrong', { name: name(e.seat), of: name(e.of), faction: x.faction(e.faction) });
    case 'id-swap':
      return t('fogport.log.idSwap', { name: name(e.seat), of: name(e.of) });
    case 'bond':
      return t(e.kind === 'nemesis' ? 'fogport.log.bondNemesis' : 'fogport.log.bondEmployer', { name: name(e.seat), of: name(e.of) });
    case 'borrow':
      return t('fogport.log.borrow', { name: name(e.seat), from: name(e.from), skill: x.skill(e.skill) });
    case 'hand-seen':
      return t('fogport.log.handSeen', { name: name(e.seat), of: name(e.of), cards: colon(e.cards.length ? e.cards.map((c) => x.card(c)).join('、') : null) });
    case 'give':
      return t('fogport.log.give', { from: name(e.from), to: name(e.to), card: colon(e.card ? x.card(e.card) : null) });
    case 'take':
      return t('fogport.log.take', { name: name(e.seat), from: name(e.from), card: colon(e.card ? x.card(e.card) : null) });
    case 'discard':
      // 打出的牌進棄牌堆不另外記錄，避免和「打出」重複
      if (e.reason === 'played') return null;
      return t('fogport.log.discard', { name: name(e.seat), card: x.card(e.card) });
    case 'show':
      return t('fogport.log.show', { name: name(e.seat), cards: e.cards.map((c) => x.card(c)).join('、') });
    case 'rescued':
      return t('fogport.log.rescued', { name: name(e.seat), by: e.by !== null ? name(e.by) : t('fogport.log.none') });
    case 'burn':
      return t('fogport.log.burn', { by: name(e.by), name: name(e.seat), card: x.intel(e.card) });
    case 'replace':
      return t('fogport.log.replace', {
        name: name(e.seat),
        zone: t(e.zone === 'xmit' ? 'fogport.log.replace.xmit' : 'fogport.log.replace.area'),
        out: e.out ? x.intel(e.out) : t('fogport.log.hiddenCard'),
        inn: e.in ? x.intel(e.in) : t('fogport.log.hiddenCard'),
      });
    case 'area-move':
      return t(e.toZone === 'hand' ? 'fogport.log.areaToHand' : 'fogport.log.areaToArea', { from: name(e.from), to: name(e.to), card: x.intel(e.card) });
    case 'flag':
      return t(e.flag === 'must' ? 'fogport.log.flagMust' : 'fogport.log.flagSkip', { name: name(e.seat) });
    case 'rescue':
      return t('fogport.log.rescue', { name: name(e.seat), by: name(e.by), burned: e.burned.map((c) => x.intel(c)).join('、') });
    case 'eliminated':
      if (!e.identity) return t('fogport.log.eliminatedNoId', { name: name(e.seat) });
      return e.by !== null && e.by !== e.seat
        ? t('fogport.log.eliminatedBy', { name: name(e.seat), by: name(e.by), faction: x.faction(e.identity.faction) })
        : t('fogport.log.eliminated', { name: name(e.seat), faction: x.faction(e.identity.faction) });
    case 'knocked-out':
      return t('fogport.log.knockedOut', { name: name(e.seat), faction: x.faction(e.identity.faction) });
    case 'lost':
      return t('fogport.log.lost', { name: name(e.seat), faction: x.faction(e.identity.faction) });
    case 'win-claim':
      return t('fogport.log.winClaim', { name: name(e.seat), reason: t(`fogport.win.${e.reason}`) });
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
  const targets = (ss: SeatId[] | undefined) => (ss?.length ? t('fogport.log.targets', { names: ss.map(name).join('、') }) : '');
  switch (cmd.t) {
    case 'pick':
      return t('fogport.btn.pick', { name: x.character(cmd.character) });
    case 'pass':
      return t('fogport.btn.pass');
    case 'play':
      return (
        t('fogport.btn.play', { name: x.card(cmd.card) }) +
        (cmd.opt ? t('fogport.btn.opt', { opt: optLabel(locale, cmd.opt) }) : '') +
        targets(cmd.targets)
      );
    case 'skill':
      return (
        t('fogport.btn.skill', { name: x.skill(cmd.skill) }) +
        (cmd.opt ? t('fogport.btn.opt', { opt: optLabel(locale, cmd.opt) }) : '') +
        targets(cmd.targets)
      );
    case 'accept':
      return t('fogport.btn.accept');
    case 'reject':
      return t('fogport.btn.reject');
    case 'end':
      return t('fogport.btn.end');
    case 'reveal':
      return t('fogport.btn.reveal');
    case 'transmit': {
      const mode = cmd.mode ? t(`fogport.mode.${cmd.mode}`) : '';
      const route = cmd.target !== undefined ? t('fogport.log.route.target', { name: name(cmd.target) }) : cmd.dir ? x.c.dirs[cmd.dir] : '';
      return t('fogport.btn.transmit', { card: x.card(cmd.card), mode, route });
    }
    case 'discard':
      return t('fogport.btn.discardOne', { card: x.card(cmd.card) });
    case 'choose':
      return t('fogport.btn.choose', { items: cmd.pick.map((p) => String(p)).join('、') });
  }
}

/** 技能標籤（隱／顯／固定／限定／蓋著時／翻開時） */
export function skillTag(locale: Locale, id: string): string {
  const c = CONTENT_TEXT[locale];
  const s = skillDef(id);
  if (s.ruleset === 'brisk') return c.skillTags[s.state];
  if (s.limited) return c.skillTags.limited;
  return s.requires === 'covered' ? c.skillTags.covered : c.skillTags.open;
}

/** 選項問題的標題；未知的標籤用通用文字 */
export function questionLabel(label: string, t: T): string {
  const key = `fogport.q.${label}`;
  const text = t(key);
  return text === key ? t('fogport.q.generic') : text;
}
