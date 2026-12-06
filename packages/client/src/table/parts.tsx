// 牌桌的子元件：座位、情報區、人物卡、桌心
import { cardDef, characterDef, CONTENT_TEXT, isCardToken, missionOf, skillsOf, type IntelClass, type Locale, type RulesetKey } from '@fogport/content';
import type { AreaEntry, DView, FView, PView, StackItem } from '@fogport/rules';
import type { SeatId } from '@platform/game-sdk';
import { TimerRing, useCountdown, type TableSeat } from '@platform/ui-kit';
import type { CSSProperties } from 'react';
import { CardFace, ClassMark, FactionMark, FolderBack, Icon, IntelStrip, Portrait, Stamp } from '../assets';
import { itemName, skillTag, trigName, type T } from './text';

export type Flash = { kind: 'received' | 'reject' | 'void' | 'arrive' | 'show' | 'rescued'; key: number };

export function counts(area: AreaEntry[]): Record<IntelClass, number> {
  const out: Record<IntelClass, number> = { tide: 0, amber: 0, forgery: 0 };
  for (const e of area) {
    if (!isCardToken(e.card)) continue;
    for (const c of cardDef(e.card).intel.classes) out[c]++;
  }
  return out;
}

export function actingSeats(d: DView | null): SeatId[] {
  if (!d) return [];
  if (d.k === 'pick') return d.waiting;
  if (d.k === 'window') return d.seats;
  if (d.k === 'offer') return d.seats;
  return [d.seat];
}

/** 情報區：依類別計數，接近 3 張時警示（ART §5.1） */
export function AreaSummary({ area, t, locale, compact }: { area: AreaEntry[]; t: T; locale: Locale; compact?: boolean }) {
  const k = counts(area);
  const c = CONTENT_TEXT[locale];
  return (
    <div className={`fp-area-sum${compact ? ' is-compact' : ''}`} aria-label={t('fogport.label.area')}>
      {(['tide', 'amber', 'forgery'] as const).map((cls) => (
        <span key={cls} className={`fp-area-sum__n${k[cls] >= 2 ? ' is-warn' : ''}`} title={`${c.classes[cls]} ${k[cls]}`}>
          <ClassMark cls={cls} size={compact ? 12 : 14} title={c.classes[cls]} />
          <b>{k[cls]}</b>
        </span>
      ))}
    </div>
  );
}

export function AreaStrips({
  area,
  ruleset,
  locale,
  seat,
  pickable,
  onPick,
}: {
  area: AreaEntry[];
  ruleset: RulesetKey;
  locale: Locale;
  seat: SeatId;
  pickable?: Set<string>;
  onPick?: (seat: SeatId, ref: string) => void;
}) {
  if (!area.length) return null;
  return (
    <div className="fp-area-strips">
      {area.map((e) => {
        const can = pickable?.has(`${seat}|${e.card}`);
        return (
          <IntelStrip
            key={e.card}
            token={e.card}
            ruleset={ruleset}
            locale={locale}
            size="sm"
            highlight={can}
            onClick={can && onPick ? () => onPick(seat, e.card) : undefined}
          />
        );
      })}
    </div>
  );
}

export function Seat({
  p,
  info,
  v,
  me,
  acting,
  targetable,
  onTarget,
  pickable,
  onPick,
  deadline,
  bank,
  timeBankMs,
  serverNow,
  flash,
  t,
  locale,
  style,
}: {
  p: PView;
  info: TableSeat | undefined;
  v: FView;
  me: boolean;
  acting: boolean;
  targetable: boolean;
  onTarget: () => void;
  pickable: Set<string>;
  onPick: (seat: SeatId, ref: string) => void;
  deadline: number | undefined;
  bank: number | undefined;
  timeBankMs?: number;
  serverNow: () => number;
  flash: Flash | undefined;
  t: T;
  locale: Locale;
  style?: CSSProperties;
}) {
  const c = CONTENT_TEXT[locale];
  const remaining = useCountdown(deadline, serverNow);
  const name = info?.name ?? `#${p.seat + 1}`;
  const charName = p.character ? c.characters[p.character as keyof typeof c.characters]?.name : null;
  const winner = v.end?.winners.includes(p.seat);
  const cls = [
    'fp-seat',
    acting ? 'is-acting' : '',
    targetable ? 'is-targetable' : '',
    !p.alive ? 'is-out' : '',
    me ? 'is-me' : '',
    winner ? 'is-winner' : '',
    flash ? `flash-${flash.kind}` : '',
  ]
    .filter(Boolean)
    .join(' ');
  const body = (
    <>
      <div className="fp-seat__portrait">
        {p.character ? <Portrait id={p.character} size={64} title={charName ?? undefined} dimmed={!p.alive} /> : <FolderBack size={64} title={t('fogport.label.characterHidden')} />}
        {p.character && !p.faceUp && <span className="fp-seat__facedown">{t('fogport.label.characterHidden')}</span>}
        {p.identity && (
          <span className="fp-seat__faction" title={c.factions[p.identity.faction].name}>
            <FactionMark faction={p.identity.faction} size={18} title={c.factions[p.identity.faction].name} />
          </span>
        )}
        {remaining !== null && acting && (
          <span className="fp-seat__timer">
            <TimerRing remaining={remaining} total={20_000} bank={bank} bankTotal={timeBankMs} size={30} />
          </span>
        )}
      </div>
      <div className="fp-seat__info">
        <div className="fp-seat__name">
          <span className="fp-seat__no">{p.seat + 1}</span>
          <span className="fp-seat__nick">{name}</span>
          {me && <span className="fp-tag fp-tag--brass">{t('fogport.label.you')}</span>}
        </div>
        <div className="fp-seat__meta">
          {charName && <span className="fp-seat__char">{charName}</span>}
          <span className="fp-seat__hand" title={t('fogport.label.handCount', { n: p.handCount })}>
            <Icon name="hand" size={14} /> {p.handCount}
          </span>
          {info?.bot && <span className="fp-tag">{t('fogport.label.bot')}</span>}
          {info && !info.bot && info.left && <span className="fp-tag fp-tag--danger">{t('fogport.label.left')}</span>}
          {info && !info.bot && !info.left && info.autopilot && <span className="fp-tag">{t('fogport.label.autopilot')}</span>}
          {info && !info.bot && !info.connected && !info.autopilot && <span className="fp-tag">{t('fogport.label.offline')}</span>}
        </div>
        <AreaSummary area={p.area} t={t} locale={locale} compact />
      </div>
      {p.area.length > 0 && <AreaStrips area={p.area} ruleset={v.ruleset} locale={locale} seat={p.seat} pickable={pickable} onPick={onPick} />}
      {!p.alive && p.out && (
        <span className="fp-seat__stamp">
          <Stamp kind={p.out === 'eliminated' ? 'eliminated' : 'knocked-out'} locale={locale} size={92} />
        </span>
      )}      {winner && (
        <span className="fp-seat__stamp is-win">
          <Stamp kind="winner" locale={locale} size={92} />
        </span>
      )}
      {flash?.kind === 'received' && (
        <span key={flash.key} className="fp-seat__stamp is-flash">
          <Stamp kind="received" locale={locale} size={86} animate />
        </span>
      )}
    </>
  );
  return (
    <div className={cls} style={style} data-seat={p.seat}>
      {targetable ? (
        <button type="button" className="fp-seat__btn" onClick={onTarget} aria-label={`${t('fogport.need.target')}: ${name}`}>
          {body}
        </button>
      ) : (
        <div className="fp-seat__btn">{body}</div>
      )}
    </div>
  );
}

/** 人物卡：肖像、技能、暗線使命（自己的人物與選人物時使用） */
export function CharacterCard({ id, ruleset, locale, t, compact }: { id: string; ruleset: RulesetKey; locale: Locale; t: T; compact?: boolean }) {
  const c = CONTENT_TEXT[locale];
  const def = characterDef(id);
  const ch = c.characters[id as keyof typeof c.characters];
  const skills = skillsOf(def, ruleset);
  const mission = missionOf(def, ruleset);
  return (
    <div className={`fp-char${compact ? ' is-compact' : ''}`}>
      <Portrait id={id} size={compact ? 72 : 112} title={ch?.name} />
      <div className="fp-char__text">
        <div className="fp-char__name">
          {ch?.name} <small>{ch?.title}</small>
          <span className="fp-tag">{c.genders[def.gender]}</span>
          {def.loseAtIntel !== undefined && <span className="fp-tag fp-tag--danger">{t('fogport.label.loseAtIntel', { n: def.loseAtIntel })}</span>}
        </div>
        <ul className="fp-char__skills" aria-label={t('fogport.label.skills')}>
          {skills.map((s) => {
            const tag = skillTag(locale, s.id);
            return (
              <li key={s.id}>
                <b>{c.skills[s.id]?.name}</b>
                {tag && <span className="fp-tag">{tag}</span>}
                <span>{c.skills[s.id]?.text}</span>
              </li>
            );
          })}
        </ul>
        <div className="fp-char__mission">
          <span className="fp-tag fp-tag--brass">{c.terms.mission}</span> {mission ? c.missions[mission.id] : t('fogport.label.noMission')}
        </div>
      </div>
    </div>
  );
}

function StackEntry({ item, locale, t, name }: { item: StackItem; locale: Locale; t: T; name: (s: SeatId) => string }) {
  return (
    <li className={`fp-stack__item${item.voided ? ' is-voided' : ''}`}>
      <span className="fp-stack__who">{name(item.by)}</span>
      <span className="fp-stack__what">{itemName(locale, item)}</span>
      {item.targets.length > 0 && <span className="fp-stack__target">→ {item.targets.map(name).join('、')}</span>}
      {item.voided && <span className="fp-tag fp-tag--danger">{t('fogport.label.voided')}</span>}
    </li>
  );
}

export function Center({ v, t, locale, name, xmitKey, voidKey }: { v: FView; t: T; locale: Locale; name: (s: SeatId) => string; xmitKey: number; voidKey: number }) {
  const x = v.xmit;
  const d = v.decision;
  const c = CONTENT_TEXT[locale];
  const top = v.discard[v.discard.length - 1];
  return (
    <div className="fp-center">
      <div className="fp-center__piles">
        <div className="fp-pile" title={t('fogport.label.deck')}>
          <Icon name="deck" size={18} />
          <span>{t('fogport.label.deck')}</span>
          <b>{v.deckCount}</b>
        </div>
        <div className="fp-pile" title={t('fogport.label.discard')}>
          {top ? <CardFace token={top} ruleset={v.ruleset} locale={locale} size="sm" /> : <Icon name="discard" size={18} />}
          <span>{t('fogport.label.discard')}</span>
          <b>{v.discard.length}</b>
        </div>
        {v.ruleset === 'brisk' && v.idDiscardCount > 0 && <div className="fp-pile fp-pile--muted">{t('fogport.label.idPool', { n: v.idDiscardCount })}</div>}
      </div>

      <div className="fp-transit" aria-live="polite">
        {x ? (
          <>
            <div className="fp-transit__label">{t('fogport.label.transit')}</div>
            <div key={xmitKey} className="fp-transit__strip anim-xmit">
              <IntelStrip token={x.card} ruleset={v.ruleset} locale={locale} mode={x.mode} dir={x.dir} faceDown={!x.card} size="md" />
            </div>
            <div className="fp-transit__route">
              <span>{t('fogport.label.sender', { name: name(x.sender) })}</span>
              {x.mode === 'courier' && x.target !== null && <span>{t('fogport.label.toward', { name: name(x.target) })}</span>}
              {x.mode !== 'courier' && (
                <span className="fp-transit__dir">
                  <Icon name={x.dir} size={14} /> {c.dirs[x.dir]}
                </span>
              )}
              {x.declared ? (
                <span className="fp-transit__at">{t('fogport.label.declared', { name: name(x.declared.seat) })}</span>
              ) : x.candidate !== null ? (
                <span className="fp-transit__at">{t('fogport.label.candidate', { name: name(x.candidate) })}</span>
              ) : null}
            </div>
            {(x.must.length > 0 || x.skip.length > 0) && (
              <div className="fp-transit__flags">
                {x.must.map((s) => (
                  <span key={`m${s}`} className="fp-tag fp-tag--danger">
                    {t('fogport.label.must')}：{name(s)}
                  </span>
                ))}
                {x.skip.map((s) => (
                  <span key={`s${s}`} className="fp-tag">
                    {t('fogport.label.skip')}：{name(s)}
                  </span>
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="fp-transit__empty">{t('fogport.label.noTransit')}</div>
        )}
      </div>

      {v.stack.length > 0 && (
        <div className="fp-stack" key={voidKey}>
          <div className="fp-transit__label">
            <Icon name="stack" size={14} /> {t('fogport.label.stack')}
          </div>
          <ol className="fp-stack__list" reversed>
            {[...v.stack].reverse().map((it) => (
              <StackEntry key={it.id} item={it} locale={locale} t={t} name={name} />
            ))}
          </ol>
        </div>
      )}

      {d?.k === 'window' && (
        <div className="fp-window">
          <Icon name="response" size={16} /> {c.points[d.point]}
          <span className="fp-window__seats">{t('fogport.label.windowSeats', { names: d.seats.map(name).join('、') })}</span>
        </div>
      )}
      {d?.k === 'offer' && (
        <div className="fp-window">
          <Icon name="response" size={16} /> {t('fogport.label.offerWindow', { trigger: trigName(t, d.trig.id) })}
        </div>
      )}
    </div>
  );
}
