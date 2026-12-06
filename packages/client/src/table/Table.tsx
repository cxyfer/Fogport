import { CONTENT_TEXT, characterDef, missionOf } from '@fogport/content';
import type { FCmd, FEvent, FView, StackItem } from '@fogport/rules';
import type { SeatId } from '@platform/game-sdk';
import { TimerRing, useCountdown, type TableProps } from '@platform/ui-kit';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { CardFace, FactionMark, FolderBack, Portrait } from '../assets';
import { actingSeats, AreaStrips, AreaSummary, Center, CharacterCard, Seat, type Flash } from './parts';
import { cardUsable, clickCard, clickSeat, looseCommands, refine, simpleCommands, skillIds, type Draft } from './selection';
import { content, describeCmd, describeEvent, optLabel, questionLabel, trigName, type T } from './text';

type Props = TableProps<FView, FCmd, FEvent>;
type Choice = Extract<NonNullable<FView['decision']>, { k: 'choose' | 'setup' }>;

const MAX_LOG = 300;

/** 其他座位沿橢圓排列：自己在正下方，依座位號順時針（左下 → 上方 → 右下） */
function ringPositions(n: number): Array<{ x: number; y: number }> {
  if (n === 0) return [];
  if (n === 1) return [{ x: 50, y: 6 }];
  const from = 200;
  const to = -20;
  return Array.from({ length: n }, (_, i) => {
    const a = ((from + ((to - from) * i) / (n - 1)) * Math.PI) / 180;
    return { x: 50 + 46 * Math.cos(a), y: 46 - 44 * Math.sin(a) };
  });
}

export function FogportTable(props: Props) {
  const { view: v, legal, t, locale, seats, deadlines, banks, serverNow, mode } = props;
  const mySeat = v.seat;
  const me = mySeat !== null ? v.players[mySeat] : undefined;
  const nameOf = useCallback((s: SeatId) => seats.find((x) => x.seat === s)?.name ?? `#${s + 1}`, [seats]);

  const [draft, setDraft] = useState<Draft>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showId, setShowId] = useState(false);
  const [log, setLog] = useState<Array<{ id: number; text: string }>>([]);
  const [flashes, setFlashes] = useState<Record<number, Flash>>({});
  const [xmitKey, setXmitKey] = useState(0);
  const [voidKey, setVoidKey] = useState(0);
  const [pickChoice, setPickChoice] = useState<string | null>(null);
  const items = useRef(new Map<number, Pick<StackItem, 'card' | 'skill' | 'src'>>());
  const logSeq = useRef(0);
  const logRef = useRef<HTMLOListElement>(null);

  const need = useMemo(() => refine(legal, draft), [legal, draft]);

  // 決策改變時，若草稿已經不合法就清掉
  useEffect(() => {
    if (Object.keys(draft).length && refine(legal, draft).kind === 'none') setDraft({});
    setError(null);
  }, [legal]); // eslint-disable-line react-hooks/exhaustive-deps

  // 事件：寫日誌、播動畫。
  // 即時對局：events 是上次之後的新事件，日誌往後累加。
  // 重播：events 是到目前步驟為止的完整歷史（可以任意跳步、換視角），日誌整個重建，
  //       只有「往後播」新增的那段事件播動畫。
  const replaySeen = useRef(-1);
  useEffect(() => {
    const replay = mode === 'replay';
    const all = props.events;
    let fresh = all;
    if (replay) {
      fresh = replaySeen.current >= 0 && all.length >= replaySeen.current ? all.slice(replaySeen.current) : [];
      replaySeen.current = all.length;
      items.current.clear();
      logSeq.current = 0;
    } else if (!all.length) return;
    const freshFrom = all.length - fresh.length;
    const lines: Array<{ id: number; text: string }> = [];
    const fl: Record<number, Flash> = {};
    all.forEach((e, i) => {
      if (e.t === 'play') items.current.set(e.item, { src: 'card', card: e.card, skill: null });
      if (e.t === 'skill' && e.item !== null) items.current.set(e.item, { src: 'skill', skill: e.skill, card: null });
      const stack = [...items.current.entries()].map(([id, it]) => ({ id, ...it }) as StackItem);
      const line = describeEvent(e, t, locale, nameOf, mySeat, stack);
      if (line) lines.push({ id: ++logSeq.current, text: line });
      if (i < freshFrom) return;
      if (e.t === 'received') fl[e.seat] = { kind: 'received', key: logSeq.current };
      if (e.t === 'reject') fl[e.seat] = { kind: 'reject', key: logSeq.current };
      if (e.t === 'arrive') fl[e.seat] = { kind: 'arrive', key: logSeq.current };
      if (e.t === 'show') fl[e.seat] = { kind: 'show', key: logSeq.current };
      if (e.t === 'rescued') fl[e.seat] = { kind: 'rescued', key: logSeq.current };
      if (e.t === 'transmit' || e.t === 'replace' || e.t === 'area-move') setXmitKey((k) => k + 1);
      if (e.t === 'resolve' && e.voided) setVoidKey((k) => k + 1);
    });
    if (replay) setLog(lines.slice(-MAX_LOG));
    else if (lines.length) setLog((xs) => [...xs, ...lines].slice(-MAX_LOG));
    if (Object.keys(fl).length) {
      setFlashes((f) => ({ ...f, ...fl }));
      const h = setTimeout(() => setFlashes((f) => Object.fromEntries(Object.entries(f).filter(([s]) => !(s in fl)))), 1400);
      return () => clearTimeout(h);
    }
  }, [props.eventSeq]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [log]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDraft({});
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const submit = useCallback(
    async (cmd: FCmd) => {
      setBusy(true);
      setError(null);
      try {
        const r = await props.send(cmd);
        if (r.ok) {
          setDraft({});
          setPickChoice(null);
        } else setError(t(r.messageKey));
      } finally {
        setBusy(false);
      }
    },
    [props, t],
  );

  const others = useMemo(() => {
    const base = mySeat ?? 0;
    const order: SeatId[] = [];
    for (let i = 1; i < v.n; i++) order.push((base + i) % v.n);
    if (mySeat === null) order.unshift(base);
    return order;
  }, [v.n, mySeat]);
  const positions = ringPositions(mySeat === null ? others.length - 1 : others.length);
  const acting = new Set(actingSeats(v.end ? null : v.decision));
  const targetSeats = new Set(need.kind === 'target' ? need.seats : []);
  const pickable = new Set(need.kind === 'ref' ? need.options.map((o) => `${o.target}|${o.ref}`) : []);
  const onPickRef = (seat: SeatId, ref: string) => setDraft((d) => ({ ...d, targets: [seat], ref }));
  const onTarget = (seat: SeatId) => {
    const nd = clickSeat(legal, draft, seat);
    if (nd) setDraft(nd);
  };

  const seatProps = (s: SeatId) => ({
    p: v.players[s]!,
    info: seats.find((x) => x.seat === s),
    v,
    acting: acting.has(s),
    targetable: targetSeats.has(s),
    onTarget: () => onTarget(s),
    pickable,
    onPick: onPickRef,
    deadline: deadlines[s],
    bank: banks[s],
    timeBankMs: props.timeBankMs,
    serverNow,
    flash: flashes[s],
    t,
    locale,
  });

  const isPick = v.decision?.k === 'pick' && legal.some((c) => c.t === 'pick');
  const ringSeats = mySeat === null ? others.slice(1) : others;
  const bottomSeat = mySeat === null ? others[0]! : null;

  return (
    <div className={`fp-table fp-table--n${v.n}${mode === 'replay' ? ' is-replay' : ''}`}>
      <div className="fp-ring">
        <div className="fp-seats">
          {ringSeats.map((s, i) => (
            <Seat key={s} {...seatProps(s)} me={false} style={{ '--x': `${positions[i]!.x}%`, '--y': `${positions[i]!.y}%` } as CSSProperties} />
          ))}
        </div>
        <Center v={v} t={t} locale={locale} name={nameOf} xmitKey={xmitKey} voidKey={voidKey} />
      </div>

      {bottomSeat !== null && (
        <div className="fp-bottom-seat">
          <Seat {...seatProps(bottomSeat)} me={false} />
        </div>
      )}

      {me && mySeat !== null && (
        <MyArea
          {...props}
          mySeat={mySeat}
          draft={draft}
          setDraft={setDraft}
          need={need}
          busy={busy}
          error={error}
          submit={submit}
          showId={showId}
          setShowId={setShowId}
          flash={flashes[mySeat]}
          acting={acting.has(mySeat)}
          targetable={targetSeats.has(mySeat)}
          onTargetSelf={() => onTarget(mySeat)}
          pickable={pickable}
          onPickRef={onPickRef}
          nameOf={nameOf}
        />
      )}
      {!me && <SpectatorBar v={v} t={t} nameOf={nameOf} mode={mode} />}

      {isPick && me && (
        <PickPanel
          v={v}
          legal={legal}
          t={t}
          locale={locale}
          choice={pickChoice}
          setChoice={setPickChoice}
          busy={busy}
          submit={submit}
          deadline={deadlines[mySeat!]}
          bank={banks[mySeat!]}
          timeBankMs={props.timeBankMs}
          serverNow={serverNow}
          error={error}
        />
      )}

      <section className="fp-log" aria-label={t('fogport.label.log')}>
        <h3 className="fp-log__title">{t('fogport.label.log')}</h3>
        <ol ref={logRef} className="fp-log__list" aria-live="polite" aria-relevant="additions">
          {log.map((l) => (
            <li key={l.id}>{l.text}</li>
          ))}
        </ol>
      </section>
    </div>
  );
}

function SpectatorBar({ v, t, nameOf, mode }: { v: FView; t: T; nameOf: (s: SeatId) => string; mode: Props['mode'] }) {
  return (
    <div className="fp-prompt fp-prompt--spectator">
      <div className="fp-prompt__text">{mode === 'replay' ? t('fogport.prompt.replay') : v.end ? t('fogport.prompt.ended') : t('fogport.prompt.spectator')}</div>
      <div className="fp-prompt__sub">{statusLine(v, t, nameOf)}</div>
    </div>
  );
}

function statusLine(v: FView, t: T, nameOf: (s: SeatId) => string): string {
  const d = v.decision;
  if (v.end || !d) return '';
  switch (d.k) {
    case 'pick':
      return t('fogport.prompt.pick.wait');
    case 'main':
      return t('fogport.prompt.main.other', { name: nameOf(d.seat) });
    case 'transmit':
      return t('fogport.prompt.transmit.other', { name: nameOf(d.seat) });
    case 'receive':
      return t('fogport.prompt.receive.other', { name: nameOf(d.seat) });
    case 'window':
      return t('fogport.label.windowSeats', { names: d.seats.map(nameOf).join('、') });
    case 'offer':
      return t('fogport.prompt.offer.other');
    case 'choose':
    case 'setup':
      return t('fogport.prompt.other', { name: nameOf(d.seat) });
    default:
      return t('fogport.prompt.other', { name: nameOf(d.seat) });
  }
}

function promptText(v: FView, seat: SeatId, legal: FCmd[], queued: FCmd | null, t: T, locale: Props['locale'], nameOf: (s: SeatId) => string): string {
  const d = v.decision;
  const me = v.players[seat]!;
  if (v.end) return t('fogport.prompt.ended');
  if (!me.alive) return t('fogport.prompt.eliminated');
  if (!d) return '';
  const mine = 'seat' in d && d.seat === seat;
  switch (d.k) {
    case 'pick':
      return legal.length ? t('fogport.prompt.pick') : t('fogport.prompt.pick.wait');
    case 'main':
      return mine ? t('fogport.prompt.main') : t('fogport.prompt.main.other', { name: nameOf(d.seat) });
    case 'transmit':
      return mine ? t('fogport.prompt.transmit') : t('fogport.prompt.transmit.other', { name: nameOf(d.seat) });
    case 'receive':
      if (!mine) return t('fogport.prompt.receive.other', { name: nameOf(d.seat) });
      return d.canReject ? t('fogport.prompt.receive') : t('fogport.prompt.receive.forced');
    case 'window': {
      const point = CONTENT_TEXT[locale].points[d.point];
      if (!d.seats.includes(seat)) return t('fogport.prompt.window.wait', { point });
      if (d.mine || queued) return t('fogport.prompt.window.sent');
      // 平台已替沒有合法回應的座位自動略過（D-PLAT-02），但窗口仍會保持最短時間以免洩漏誰有牌
      if (legal.length <= 1) return t('fogport.prompt.window.none', { point });
      return t('fogport.prompt.window', { point });
    }
    case 'offer': {
      if (!d.seats.includes(seat)) return t('fogport.prompt.offer.other');
      if (d.mine || queued) return t('fogport.prompt.offer.sent');
      if (legal.length <= 1) return t('fogport.prompt.offer.none');
      return t('fogport.prompt.offer', { trigger: trigName(t, d.trig.id) });
    }
    case 'choose':
    case 'setup':
      return mine ? t('fogport.prompt.choose') : t('fogport.prompt.other', { name: nameOf(d.seat) });
    case 'discard':
      return mine ? t('fogport.prompt.discard') : t('fogport.prompt.other', { name: nameOf(d.seat) });
    default:
      return mine ? t('fogport.prompt.other', { name: nameOf(seat) }) : t('fogport.prompt.other', { name: nameOf((d as { seat: SeatId }).seat) });
  }
}

function MyArea(
  props: Props & {
    mySeat: SeatId;
    draft: Draft;
    setDraft: (d: Draft) => void;
    need: ReturnType<typeof refine>;
    busy: boolean;
    error: string | null;
    submit: (c: FCmd) => Promise<void>;
    showId: boolean;
    setShowId: (b: boolean) => void;
    flash: Flash | undefined;
    acting: boolean;
    targetable: boolean;
    onTargetSelf: () => void;
    pickable: Set<string>;
    onPickRef: (seat: SeatId, ref: string) => void;
    nameOf: (s: SeatId) => string;
  },
) {
  const { view: v, legal, t, locale, mySeat, draft, setDraft, need, busy, submit, nameOf } = props;
  const me = v.players[mySeat]!;
  const c = CONTENT_TEXT[locale];
  const remaining = useCountdown(props.deadlines[mySeat], props.serverNow);
  const skills = skillIds(legal);
  const queued = props.queued;
  const d = v.decision;
  const isChoice = (d?.k === 'choose' || d?.k === 'setup') && d.seat === mySeat;
  const simple = Object.keys(draft).length || isChoice ? [] : simpleCommands(legal);
  // 重播沒有合法指令可言：改顯示目前輪到誰，避免出現「已送出，等待…」這類即時對局的提示
  const prompt = props.mode === 'replay' ? statusLine(v, t, nameOf) || t('fogport.prompt.replay') : promptText(v, mySeat, legal, queued, t, locale, nameOf);
  const offer = d?.k === 'offer' && d.seats.includes(mySeat) ? d : null;
  const timeoutTotal = d?.k === 'window' || d?.k === 'offer' ? 8_000 : d?.k === 'main' ? 40_000 : 20_000;
  const winner = v.end?.winners.includes(mySeat);
  const hasDraft = Object.keys(draft).length > 0;

  return (
    <div className={`fp-me${props.acting ? ' is-acting' : ''}${!me.alive ? ' is-out' : ''}${props.targetable ? ' is-targetable' : ''}`} data-seat={mySeat}>
      <div className="fp-me__dossier">
        <button
          type="button"
          className="fp-me__portrait"
          onClick={props.targetable ? props.onTargetSelf : () => props.setShowId(!props.showId)}
          aria-pressed={props.showId}
          aria-label={props.targetable ? t('fogport.need.target') : props.showId ? t('fogport.label.hideIdentity') : t('fogport.label.showIdentity')}
        >
          {me.character ? <Portrait id={me.character} size={76} dimmed={!me.alive} /> : <FolderBack size={76} />}
          {me.identity && (props.showId || v.end || me.idRevealed) && (
            <span className="fp-me__faction">
              <FactionMark faction={me.identity.faction} size={22} title={c.factions[me.identity.faction].name} />
              <span>{c.factions[me.identity.faction].name}</span>
            </span>
          )}
        </button>
        <div className="fp-me__info">
          <div className="fp-me__name">
            {props.seats.find((s) => s.seat === mySeat)?.name}
            {me.character && (
              <span className="fp-me__char">
                {c.characters[me.character as keyof typeof c.characters]?.name}
                {!me.faceUp && <span className="fp-tag">{t('fogport.label.characterHidden')}</span>}
              </span>
            )}
            {winner && <span className="fp-tag fp-tag--brass">{t('fogport.label.winner')}</span>}
          </div>
          <AreaSummary area={me.area} t={t} locale={locale} />
          <AreaStrips area={me.area} ruleset={v.ruleset} locale={locale} seat={mySeat} pickable={props.pickable} onPick={props.onPickRef} />
          {me.bond && (
            <div className="fp-me__known">
              {t(me.bond.kind === 'nemesis' ? 'fogport.label.bondNemesis' : 'fogport.label.bondEmployer', { name: nameOf(me.bond.seat) })}
            </div>
          )}
          {me.extraMission && (
            <div className="fp-me__known">
              {t('fogport.label.extraMission', {
                mission: c.missions[missionOf(characterDef(me.extraMission), v.ruleset)?.id ?? ''] ?? content(locale).character(me.extraMission),
              })}
            </div>
          )}
          {me.character && (
            <details className="fp-me__details">
              <summary>
                {t('fogport.label.skills')}・{c.terms.mission}
              </summary>
              <CharacterCard id={me.character} ruleset={v.ruleset} locale={locale} t={t} compact />
            </details>
          )}
          {me.idKnownBy.length > 0 && <div className="fp-me__known">{t('fogport.label.knownBy', { names: me.idKnownBy.map(nameOf).join('、') })}</div>}
        </div>
      </div>

      <div className="fp-prompt" role="region" aria-label={prompt}>
        <div className="fp-prompt__row">
          {remaining !== null && props.acting && <TimerRing remaining={remaining} total={timeoutTotal} bank={props.banks[mySeat]} bankTotal={props.timeBankMs} size={44} />}
          <div className="fp-prompt__text">
            <div>{prompt}</div>
            {offer && (
              <div className="fp-prompt__need">
                {t('fogport.label.offerWindow', { trigger: trigName(t, offer.trig.id) })}
                {offer.trig.card ? `・${content(locale).card(offer.trig.card)}` : ''}
              </div>
            )}
            {need.kind !== 'none' && need.kind !== 'ready' && hasDraft && (
              <div className="fp-prompt__need">
                {need.kind === 'cards'
                  ? t('fogport.need.cards', { count: need.count })
                  : need.kind === 'target'
                    ? t('fogport.need.target')
                    : need.kind === 'ref'
                      ? t('fogport.need.ref')
                      : need.kind === 'dir'
                        ? t('fogport.need.dir')
                        : need.kind === 'mode'
                          ? t('fogport.need.mode')
                          : need.kind === 'opt'
                            ? t('fogport.need.opt')
                            : t('fogport.need.choose')}
              </div>
            )}
            {draft.targets?.length ? <div className="fp-prompt__need">{t('fogport.label.targets', { names: draft.targets.map(nameOf).join('、') })}</div> : null}
            {queued && <div className="fp-prompt__need">{t('fogport.label.queued', { what: describeCmd(queued, t, locale, nameOf) })}</div>}
            {props.error && (
              <div className="fp-prompt__error" role="alert">
                {props.error}
              </div>
            )}
          </div>
        </div>
        <div className="fp-prompt__actions">
          {need.kind === 'ready' && hasDraft && (
            <button type="button" className="uk-btn uk-btn--primary" disabled={busy} onClick={() => void submit(need.cmd)}>
              {describeCmd(need.cmd, t, locale, nameOf)}
            </button>
          )}
          {need.kind === 'mode' &&
            need.modes.map((m) => (
              <button key={m} type="button" className="uk-btn uk-btn--primary" disabled={busy} onClick={() => setDraft({ ...draft, mode: m })}>
                {t(`fogport.mode.${m}`)}
              </button>
            ))}
          {need.kind === 'dir' &&
            need.dirs.map((dir) => (
              <button key={dir} type="button" className="uk-btn uk-btn--primary" disabled={busy} onClick={() => setDraft({ ...draft, dir })}>
                {t(`fogport.btn.dir.${dir}`)}
              </button>
            ))}
          {need.kind === 'opt' &&
            need.options.map((opt) => (
              <button key={opt} type="button" className="uk-btn uk-btn--primary" disabled={busy} onClick={() => setDraft({ ...draft, opt })}>
                {optLabel(locale, opt)}
              </button>
            ))}
          {/* 草稿進行中：剩下多個無法再細分的候選；草稿為空：只列沒有牌或技能入口的指令（避免重複按鈕） */}
          {(hasDraft ? (need.kind === 'choose' ? need.cmds : []) : looseCommands(legal)).map((cmd, i) => (
            <button key={i} type="button" className="uk-btn" disabled={busy} onClick={() => void submit(cmd)}>
              {describeCmd(cmd, t, locale, nameOf)}
            </button>
          ))}
          {!isChoice &&
            skills.map((id) => (
              <button
                key={id}
                type="button"
                className={`uk-btn${draft.skill === id ? ' uk-btn--primary' : ''}`}
                disabled={busy}
                onClick={() => setDraft(draft.skill === id ? {} : { skill: id })}
                title={c.skills[id]?.text}
              >
                {t('fogport.btn.skill', { name: c.skills[id]?.name ?? id })}
              </button>
            ))}
          {!isChoice &&
            simple.map((cmd) => (
              <button
                key={cmd.t}
                type="button"
                className={`uk-btn${cmd.t === 'accept' ? ' uk-btn--primary' : cmd.t === 'reject' ? ' uk-btn--danger' : ''}`}
                disabled={busy}
                onClick={() => void submit(cmd)}
              >
                {describeCmd(cmd, t, locale, nameOf)}
              </button>
            ))}
          {hasDraft && (
            <button type="button" className="uk-btn uk-btn--ghost" onClick={() => setDraft({})}>
              {t('fogport.btn.cancel')}
            </button>
          )}
        </div>
      </div>

      {isChoice && (
        <QuestionPanel
          choice={d as Choice}
          legal={legal}
          t={t}
          locale={locale}
          ruleset={v.ruleset}
          nameOf={nameOf}
          busy={busy}
          submit={submit}
          error={props.error}
          deadline={props.deadlines[mySeat]}
          bank={props.banks[mySeat]}
          timeBankMs={props.timeBankMs}
          serverNow={props.serverNow}
        />
      )}

      <div className={`fp-hand${isChoice ? ' is-muted' : ''}`} role="list" aria-label={t('fogport.label.hand')}>
        {me.hand.map((card) => {
          const usable = !isChoice && (cardUsable(legal, card) || (need.kind === 'cards' && need.options.includes(card)));
          const selected = draft.card === card || !!draft.cards?.includes(card);
          return (
            <div role="listitem" key={card} className={`fp-hand__card${selected ? ' is-selected' : ''}`}>
              <CardFace
                token={card}
                ruleset={v.ruleset}
                locale={locale}
                size="md"
                selected={selected}
                highlight={usable && !selected}
                disabled={!isChoice && legal.length > 0 && !usable}
                onClick={usable || selected ? () => setDraft(clickCard(legal, draft, card)) : undefined}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** 通用選擇（choose／setup）：牌、座位、選項、顏色、陣營 */
function QuestionPanel({
  choice,
  legal,
  t,
  locale,
  ruleset,
  nameOf,
  busy,
  submit,
  error,
  deadline,
  bank,
  timeBankMs,
  serverNow,
}: {
  choice: Choice;
  legal: FCmd[];
  t: T;
  locale: Props['locale'];
  ruleset: FView['ruleset'];
  nameOf: (s: SeatId) => string;
  busy: boolean;
  submit: (c: FCmd) => Promise<void>;
  error: string | null;
  deadline: number | undefined;
  bank: number | undefined;
  timeBankMs?: number;
  serverNow: () => number;
}) {
  const c = CONTENT_TEXT[locale];
  const q = 'options' in choice.q ? choice.q : null;
  const sig = q ? JSON.stringify(q) : '';
  const [state, setState] = useState<{ sig: string; picked: Array<string | number> }>({ sig, picked: [] });
  const picked = state.sig === sig ? state.picked : [];
  const setPicked = (p: Array<string | number>) => setState({ sig, picked: p });
  const remaining = useCountdown(deadline, serverNow);
  const label = q ? questionLabel(q.label, t) : t('fogport.prompt.choose');

  const same = (a: Array<string | number>, b: Array<string | number>) => {
    if (a.length !== b.length) return false;
    const bs = [...b].sort();
    return [...a].sort().every((x, i) => x === bs[i]);
  };
  const chooseCmds = legal.filter((x): x is Extract<FCmd, { t: 'choose' }> => x.t === 'choose');
  const match = chooseCmds.find((x) => same(x.pick, picked)) ?? null;
  const doneCmd = chooseCmds.find((x) => x.pick.length === 0) ?? null;

  const max = q && (q.q === 'cards' || q.q === 'seats') ? q.pickMax : 1;
  const toggle = (v: string | number) => {
    if (max === 0) return;
    if (picked.includes(v)) return setPicked(picked.filter((x) => x !== v));
    if (picked.length >= max) return setPicked([...picked.slice(1), v]);
    return setPicked([...picked, v]);
  };

  const optionText = (v: string | number): string => {
    if (!q) return String(v);
    if (q.q === 'seats') return nameOf(Number(v));
    if (q.q === 'color') return c.classes[v as 'tide'];
    if (q.q === 'faction') return c.factions[v as 'tide']?.name ?? String(v);
    if (q.q === 'option') return optLabel(locale, String(v));
    return String(v);
  };

  return (
    <div className="fp-choose" role="dialog" aria-modal="false" aria-label={label}>
      <div className="fp-choose__head">
        <h3>{label}</h3>
        {remaining !== null && <TimerRing remaining={remaining} total={20_000} bank={bank} bankTotal={timeBankMs} size={40} />}
      </div>
      {q ? (
        <>
          {(q.q === 'cards' || q.q === 'seats') && (
            <p className="fp-choose__hint">
              {t('fogport.choose.hint', { min: q.pickMin, max: q.pickMax })}
              {q.q === 'cards' && `・${t(`fogport.zone.${q.zone}`)}`}
            </p>
          )}
          <div className={`fp-choose__options${q.q === 'cards' ? ' is-cards' : ''}`}>
            {q.options.map((opt) => {
              const on = picked.includes(opt);
              return q.q === 'cards' ? (
                <div key={opt} className={`fp-choose__card${on ? ' is-on' : ''}`}>
                  <CardFace token={String(opt)} ruleset={ruleset} locale={locale} size="sm" selected={on} onClick={() => toggle(opt)} />
                </div>
              ) : (
                <button key={String(opt)} type="button" className={`uk-btn${on ? ' uk-btn--primary' : ''}`} onClick={() => toggle(opt)} aria-pressed={on}>
                  {optionText(opt)}
                </button>
              );
            })}
          </div>
          <div className="fp-choose__actions">
            <span className="fp-choose__count">{t('fogport.choose.picked', { n: picked.length })}</span>
            {doneCmd && (
              <button type="button" className="uk-btn" disabled={busy} onClick={() => void submit(doneCmd)}>
                {t('fogport.btn.done')}
              </button>
            )}
            <button type="button" className="uk-btn uk-btn--primary" disabled={busy || !match} onClick={() => match && void submit(match)}>
              {t('fogport.btn.confirm')}
            </button>
          </div>
        </>
      ) : (
        <p className="fp-choose__hint">{t('fogport.prompt.choose.wait')}</p>
      )}
      {error && (
        <div className="fp-prompt__error" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

function PickPanel({
  v,
  legal,
  t,
  locale,
  choice,
  setChoice,
  busy,
  submit,
  deadline,
  bank,
  timeBankMs,
  serverNow,
  error,
}: {
  v: FView;
  legal: FCmd[];
  t: T;
  locale: Props['locale'];
  choice: string | null;
  setChoice: (c: string | null) => void;
  busy: boolean;
  submit: (c: FCmd) => Promise<void>;
  deadline: number | undefined;
  bank: number | undefined;
  timeBankMs?: number;
  serverNow: () => number;
  error: string | null;
}) {
  const picks = legal.filter((c): c is Extract<FCmd, { t: 'pick' }> => c.t === 'pick');
  const options = [...new Set(picks.map((p) => p.character))];
  const remaining = useCountdown(deadline, serverNow);
  const me = v.players[v.seat!]!;
  const c = CONTENT_TEXT[locale];
  return (
    <div className="fp-pick" role="dialog" aria-modal="false" aria-label={t('fogport.prompt.pick')}>
      <div className="fp-pick__head">
        <h3>{t('fogport.prompt.pick')}</h3>
        {remaining !== null && <TimerRing remaining={remaining} total={20_000} bank={bank} bankTotal={timeBankMs} size={40} />}
      </div>
      {me.identity && (
        <div className="fp-pick__identity">
          <FactionMark faction={me.identity.faction} size={20} /> {t('fogport.label.identity')}：<b>{c.factions[me.identity.faction].name}</b>
        </div>
      )}
      <p className="fp-pick__hint">{t(v.ruleset === 'brisk' ? 'fogport.pick.hint.brisk' : 'fogport.pick.hint.classic')}</p>
      <div className="fp-pick__options">
        {options.map((id) => (
          <div key={id} className={`fp-pick__opt${choice === id ? ' is-on' : ''}`}>
            <button type="button" className="fp-pick__select" onClick={() => setChoice(id)} aria-pressed={choice === id}>
              <CharacterCard id={id} ruleset={v.ruleset} locale={locale} t={t} />
            </button>
            {choice === id && (
              <div className="fp-pick__actions">
                {picks
                  .filter((p) => p.character === id)
                  .map((p) => (
                    <button
                      key={String(p.faceUp)}
                      type="button"
                      className={`uk-btn${p.faceUp ? ' uk-btn--primary' : ''}`}
                      disabled={busy}
                      onClick={() => void submit(p)}
                    >
                      {picks.filter((x) => x.character === id).length > 1
                        ? t(p.faceUp ? 'fogport.pick.faceUp' : 'fogport.pick.faceDown')
                        : t('fogport.btn.pick', { name: c.characters[id as keyof typeof c.characters]?.name ?? id })}
                    </button>
                  ))}
              </div>
            )}
          </div>
        ))}
      </div>
      {error && (
        <div className="fp-prompt__error" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}
