import { CONTENT_TEXT, characterDef } from '@fogport/content';
import type { FCmd, FEvent, FView, StackItem } from '@fogport/rules';
import type { SeatId } from '@platform/game-sdk';
import { TimerRing, useCountdown, type TableProps } from '@platform/ui-kit';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { CardFace, FactionMark, FolderBack, Portrait } from '../assets';
import { actingSeats, AreaStrips, AreaSummary, Center, CharacterCard, Seat, type Flash } from './parts';
import { cardUsable, clickCard, clickSeat, looseCommands, refine, simpleCommands, skillIds, type Draft } from './selection';
import { describeCmd, describeEvent, content, type T } from './text';

type Props = TableProps<FView, FCmd, FEvent>;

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

  // 只剩單一類型而且都要選目標（尾聲／燈號）時，直接進入選目標
  const effective: Draft = useMemo(() => {
    if (Object.keys(draft).length) return draft;
    if (legal.length && legal.every((c) => c.t === 'heir')) return { t: 'heir' };
    return draft;
  }, [draft, legal]);
  const need = useMemo(() => refine(legal, effective), [legal, effective]);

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
      if (e.t === 'transmit' || e.t === 'swap' || e.t === 'redirect') setXmitKey((k) => k + 1);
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
  const onPickRef = (seat: SeatId, ref: string) => setDraft((d) => ({ ...d, target: seat, ref }));
  const onTarget = (seat: SeatId) => {
    const nd = clickSeat(legal, effective, seat);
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
          draft={effective}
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
      if (!legal.length) return t('fogport.prompt.window.none', { point });
      return t('fogport.prompt.window', { point });
    }
    case 'give':
      return mine ? t('fogport.prompt.give', { name: nameOf(d.to) }) : t('fogport.prompt.other', { name: nameOf(d.seat) });
    default:
      return mine ? t(`fogport.prompt.${d.k}`) : t('fogport.prompt.other', { name: nameOf(d.seat) });
  }
}

function confirmLabel(cmd: FCmd, t: T, locale: Props['locale'], nameOf: (s: SeatId) => string): string {
  const x = content(locale);
  switch (cmd.t) {
    case 'play':
      return t('fogport.btn.play', { name: x.card(cmd.card) });
    case 'skill':
      return t('fogport.btn.skill', { name: x.skill(cmd.skill) });
    case 'transmit':
      return t('fogport.btn.transmit');
    case 'discard':
      return t('fogport.btn.discard');
    case 'give':
      return t('fogport.btn.give');
    case 'swap':
      return t('fogport.btn.swap');
    case 'heir':
      return t('fogport.btn.heir', { name: nameOf(cmd.target) });
    default:
      return describeCmd(cmd, t, locale, nameOf);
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
  const simple = Object.keys(draft).length ? [] : simpleCommands(legal);
  const skills = skillIds(legal);
  const queued = props.queued;
  // 重播沒有合法指令可言：改顯示目前輪到誰，避免出現「已送出，等待…」這類即時對局的提示
  const prompt = props.mode === 'replay' ? statusLine(v, t, nameOf) || t('fogport.prompt.replay') : promptText(v, mySeat, legal, queued, t, locale, nameOf);
  const active = me.character ? characterDef(me.character).skills.find((s) => s.kind === 'active') : undefined;
  const timeoutTotal = v.decision?.k === 'window' ? 8_000 : v.decision?.k === 'main' ? 40_000 : 20_000;
  const winner = v.end?.winners.includes(mySeat);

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
                {c.characters[me.character]?.name}
                {!me.faceUp && <span className="fp-tag">{t('fogport.label.characterHidden')}</span>}
              </span>
            )}
            {winner && <span className="fp-tag fp-tag--brass">{t('fogport.label.winner')}</span>}
          </div>
          <AreaSummary area={me.area} t={t} locale={locale} />
          <AreaStrips area={me.area} ruleset={v.ruleset} locale={locale} seat={mySeat} pickable={props.pickable} onPick={props.onPickRef} />
          {me.character && (
            <details className="fp-me__details">
              <summary>
                {t('fogport.label.skills')}・{t('fogport.label.mission')}
                {me.missionMet && <span className="fp-tag fp-tag--brass">{t('fogport.label.missionMet')}</span>}
              </summary>
              <CharacterCard id={me.character} ruleset={v.ruleset} locale={locale} t={t} compact />
            </details>
          )}
          {me.idKnownBy.length > 0 && <div className="fp-me__known">{t('fogport.label.knownBy', { names: me.idKnownBy.map(nameOf).join('、') })}</div>}
        </div>
      </div>

      <div className="fp-prompt" role="region" aria-label={prompt}>
        <div className="fp-prompt__row">
          {remaining !== null && props.acting && <TimerRing remaining={remaining} total={timeoutTotal} bank={props.banks[mySeat]} size={44} />}
          <div className="fp-prompt__text">
            <div>{prompt}</div>
            {need.kind !== 'none' && need.kind !== 'ready' && Object.keys(draft).length > 0 && (
              <div className="fp-prompt__need">
                {need.kind === 'cards' ? t('fogport.need.cards', { count: need.count }) : t(`fogport.need.${need.kind}`)}
              </div>
            )}
            {queued && <div className="fp-prompt__need">{t('fogport.label.queued', { what: describeCmd(queued, t, locale, nameOf) })}</div>}
            {props.error && (
              <div className="fp-prompt__error" role="alert">
                {props.error}
              </div>
            )}
          </div>
        </div>
        <div className="fp-prompt__actions">
          {need.kind === 'ready' && Object.keys(draft).length > 0 && (
            <button type="button" className="uk-btn uk-btn--primary" disabled={busy} onClick={() => void submit(need.cmd)}>
              {confirmLabel(need.cmd, t, locale, nameOf)}
            </button>
          )}
          {need.kind === 'dir' &&
            need.dirs.map((d) => (
              <button key={d} type="button" className="uk-btn uk-btn--primary" disabled={busy} onClick={() => setDraft({ ...draft, dir: d })}>
                {t(`fogport.btn.dir.${d}`)}
              </button>
            ))}
          {/* 草稿進行中：剩下多個無法再細分的候選；草稿為空：只列沒有牌或技能入口的指令（避免重複按鈕） */}
          {(Object.keys(draft).length > 0 ? (need.kind === 'choose' ? need.cmds : []) : looseCommands(legal)).map((cmd, i) => (
            <button key={i} type="button" className="uk-btn" disabled={busy} onClick={() => void submit(cmd)}>
              {confirmLabel(cmd, t, locale, nameOf)}
            </button>
          ))}
          {skills.map((id) => (
            <button
              key={id}
              type="button"
              className={`uk-btn${draft.skill === id ? ' uk-btn--primary' : ''}`}
              disabled={busy}
              onClick={() => setDraft(draft.skill === id ? {} : { skill: id })}
              title={active ? c.skills[active.id]?.text : undefined}
            >
              {t('fogport.btn.skill', { name: c.skills[id]?.name ?? id })}
            </button>
          ))}
          {simple.map((cmd) => (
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
          {Object.keys(draft).length > 0 && legal.every((x) => x.t !== 'heir') && (
            <button type="button" className="uk-btn uk-btn--ghost" onClick={() => setDraft({})}>
              {t('fogport.btn.cancel')}
            </button>
          )}
        </div>
      </div>

      <div className="fp-hand" role="list" aria-label={t('fogport.label.hand')}>
        {me.hand.map((card) => {
          const usable = cardUsable(legal, card) || (need.kind === 'cards' && need.options.includes(card));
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
                disabled={legal.length > 0 && !usable}
                onClick={usable || selected ? () => setDraft(clickCard(legal, draft, card)) : undefined}
              />
            </div>
          );
        })}
      </div>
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
        {remaining !== null && <TimerRing remaining={remaining} total={20_000} size={40} />}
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
                    <button key={String(p.faceUp)} type="button" className={`uk-btn${p.faceUp ? ' uk-btn--primary' : ''}`} disabled={busy} onClick={() => void submit(p)}>
                      {picks.filter((x) => x.character === id).length > 1 ? t(p.faceUp ? 'fogport.pick.faceUp' : 'fogport.pick.faceDown') : t('fogport.btn.pick', { name: c.characters[id]?.name ?? id })}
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

