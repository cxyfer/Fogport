import type { RoomSettings, RoomSummary } from '@platform/protocol';
import { Badge, Button, DecoRule, Dialog, Field, Panel, Segmented, Select, TextInput } from '@platform/ui-kit';
import { useCallback, useEffect, useState } from 'react';
import { defaultSettings, RoomSettingsForm } from '../components/RoomSettingsForm';
import { useT } from '../i18n';
import { ApiError, api } from '../lib/http';
import { realtime } from '../lib/realtime';
import { Link, navigate } from '../lib/router';
import { toast, useStore } from '../state/store';

export function Home() {
  const t = useT();
  const me = useStore((s) => s.me)!;
  const config = useStore((s) => s.config)!;
  const active = useStore((s) => s.activeMatch);
  const queue = useStore((s) => s.queue);
  const room = useStore((s) => s.room);
  const [rooms, setRooms] = useState<RoomSummary[] | null>(null);
  const [filter, setFilter] = useState<string>('');
  const [creating, setCreating] = useState(false);
  const [code, setCode] = useState('');
  const game = config.games[0]!;
  const [qRuleset, setQRuleset] = useState(game.rulesets[0]!.id);
  const [qRanked, setQRanked] = useState(false);
  const [pRuleset, setPRuleset] = useState(game.rulesets[0]!.id);
  const [pLevel, setPLevel] = useState<'easy' | 'normal' | 'hard'>('normal');
  const [busy, setBusy] = useState(false);
  const canRanked = me.kind === 'member' && (me.emailVerified || me.credentials.some((c) => c !== 'password'));

  const load = useCallback(() => {
    api<RoomSummary[]>('GET', `/api/rooms${filter ? `?rulesetId=${encodeURIComponent(filter)}` : ''}`)
      .then(setRooms)
      .catch(() => setRooms([]));
  }, [filter]);
  useEffect(() => {
    load();
    const h = setInterval(load, 10_000);
    return () => clearInterval(h);
  }, [load]);

  // 快速配對成桌後，伺服器會推 room.state；直接進房間
  useEffect(() => {
    if (room && room.quick && room.state === 'playing') navigate(`/room/${room.id}`);
  }, [room]);

  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!queue.queued) return;
    const h = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(h);
  }, [queue.queued]);

  const createRoom = async (settings: RoomSettings, after?: string) => {
    setBusy(true);
    try {
      const r = await api<{ roomId: string; code: string }>('POST', '/api/rooms', { settings });
      navigate(`/room/${r.roomId}${after ?? ''}`);
    } catch (e) {
      toast(t(e instanceof ApiError ? e.messageKey : 'platform.err.internal'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const practice = () => {
    const rs = game.rulesets.find((r) => r.id === pRuleset)!;
    void createRoom(defaultSettings(config, { rulesetId: rs.id, seats: Math.min(rs.seats.max, 5), visibility: 'private', botFill: pLevel, windowMode: 'standard' }), '?autostart=1');
  };
  const watch = () => {
    const rs = game.rulesets.find((r) => r.id === pRuleset)!;
    void createRoom(defaultSettings(config, { rulesetId: rs.id, seats: Math.min(rs.seats.max, 6), visibility: 'private', botFill: pLevel }), '?autostart=1&watch=1');
  };

  const joinCode = async () => {
    const c = code.trim().toUpperCase();
    if (c.length !== 6) return;
    try {
      const r = await api<{ roomId: string }>('GET', `/api/rooms/by-code/${encodeURIComponent(c)}`);
      navigate(`/room/${r.roomId}`);
    } catch {
      toast(t('home.joinNotFound'), 'error');
    }
  };

  return (
    <div className="page home">
      <section className="hero">
        <div className="hero__deco" aria-hidden>
          <span>FOGPORT</span>
        </div>
        <h1 className="hero__title">{t('app.name')}</h1>
        <p className="hero__tagline">{t('app.tagline')}</p>
        <p className="hero__welcome">{t('home.welcome', { name: me.name })}</p>
        {me.kind === 'guest' && (
          <p className="hero__guest">
            {t('home.guestHint')}{' '}
            <Link to="/login" className="link">
              {t('home.bind')}
            </Link>
          </p>
        )}
        {active && (
          <div className="hero__active">
            <span>{t('home.active')}</span>
            <Button variant="primary" onClick={() => navigate(`/room/${active.roomId}`)}>
              {t('home.activeGo')}
            </Button>
          </div>
        )}
      </section>

      <div className="home__grid">
        <Panel title={t('home.quick')}>
          <p className="muted">{t('home.quickHint')}</p>
          <Field label={t('home.ruleset')}>
            {(id) => (
              <Select id={id} value={qRuleset} disabled={queue.queued} onChange={(e) => setQRuleset(e.target.value)}>
                {game.rulesets.map((r) => (
                  <option key={r.id} value={r.id}>
                    {t(r.nameKey)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <div className="row">
            <Segmented
              label={t('home.mode')}
              value={qRanked ? 'ranked' : 'casual'}
              onChange={(v) => setQRanked(v === 'ranked')}
              options={[
                { value: 'casual', label: t('common.casual'), disabled: queue.queued },
                { value: 'ranked', label: t('common.ranked'), disabled: queue.queued || !canRanked },
              ]}
            />
          </div>
          {queue.queued ? (
            <div className="row">
              <span className="pulse">{t('home.queued', { s: Math.max(0, Math.floor((now - (queue.since ?? now)) / 1000)) })}</span>
              <Button onClick={() => realtime.send({ type: 'queue.leave' })}>{t('home.queueLeave')}</Button>
            </div>
          ) : (
            <Button variant="primary" size="lg" onClick={() => realtime.send({ type: 'queue.join', gameId: game.id, rulesetId: qRuleset, ranked: qRanked })}>
              {t('home.queue')}
            </Button>
          )}
        </Panel>

        <Panel title={t('home.create')}>
          <p className="muted">{t('home.createHint')}</p>
          <Button variant="primary" size="lg" onClick={() => setCreating(true)}>
            {t('home.create')}
          </Button>
          <DecoRule />
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              void joinCode();
            }}
          >
            <TextInput
              aria-label={t('home.join')}
              placeholder={t('home.joinPlaceholder')}
              value={code}
              maxLength={6}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
              className="code-input"
            />
            <Button type="submit" disabled={code.length !== 6}>
              {t('home.joinGo')}
            </Button>
          </form>
        </Panel>

        <Panel title={t('home.practice')}>
          <p className="muted">{t('home.practiceHint')}</p>
          <Field label={t('home.ruleset')}>
            {(id) => (
              <Select id={id} value={pRuleset} onChange={(e) => setPRuleset(e.target.value)}>
                {game.rulesets.map((r) => (
                  <option key={r.id} value={r.id}>
                    {t(r.nameKey)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('home.botLevel')}>
            {(id) => (
              <Select id={id} value={pLevel} onChange={(e) => setPLevel(e.target.value as 'normal')}>
                <option value="easy">{t('bot.easy')}</option>
                <option value="normal">{t('bot.normal')}</option>
                <option value="hard">{t('bot.hard')}</option>
              </Select>
            )}
          </Field>
          <div className="row">
            <Button variant="primary" busy={busy} onClick={practice}>
              {t('home.practiceGo')}
            </Button>
            <Button busy={busy} onClick={watch} title={t('home.watchHint')}>
              {t('home.watchGo')}
            </Button>
          </div>
        </Panel>
      </div>

      <Panel
        title={t('home.rooms')}
        actions={
          <>
            <Select aria-label={t('home.ruleset')} value={filter} onChange={(e) => setFilter(e.target.value)} className="select-sm">
              <option value="">{t('home.filter.all')}</option>
              {game.rulesets.map((r) => (
                <option key={r.id} value={r.id}>
                  {t(r.nameKey)}
                </option>
              ))}
            </Select>
            <Button size="sm" onClick={load}>
              {t('home.refresh')}
            </Button>
          </>
        }
      >
        {rooms === null ? (
          <p className="muted">{t('common.loading')}</p>
        ) : rooms.length === 0 ? (
          <p className="muted">{t('home.roomsEmpty')}</p>
        ) : (
          <ul className="room-list">
            {rooms.map((r) => (
              <li key={r.id} className="room-list__item">
                <div className="room-list__main">
                  <b>{t(game.rulesets.find((x) => x.id === r.rulesetId)?.nameKey ?? r.rulesetId)}</b>
                  <Badge tone={r.ranked ? 'brass' : 'neutral'}>{t(r.ranked ? 'common.ranked' : 'common.casual')}</Badge>
                  <Badge>{t(`room.state.${r.state}`)}</Badge>
                  <span className="muted small">{t('home.roomHost', { name: r.hostName })}</span>
                </div>
                <span className="room-list__seats num">
                  {r.taken} / {r.seats}
                </span>
                {r.state === 'waiting' && r.taken < r.seats ? (
                  <Button size="sm" variant="primary" onClick={() => navigate(`/room/${r.id}`)}>
                    {t('home.roomJoin')}
                  </Button>
                ) : r.spectators ? (
                  <Button size="sm" onClick={() => navigate(`/room/${r.id}?watch=1`)}>
                    {t('home.roomWatch')}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <CreateRoomDialog open={creating} onClose={() => setCreating(false)} onCreate={(s) => void createRoom(s)} canRanked={canRanked} busy={busy} />
    </div>
  );
}

function CreateRoomDialog({ open, onClose, onCreate, canRanked, busy }: { open: boolean; onClose: () => void; onCreate: (s: RoomSettings) => void; canRanked: boolean; busy: boolean }) {
  const t = useT();
  const config = useStore((s) => s.config)!;
  const [s, setS] = useState<RoomSettings>(() => defaultSettings(config));
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('home.create')}
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" busy={busy} onClick={() => onCreate(s)}>
            {t('home.create')}
          </Button>
        </>
      }
    >
      <RoomSettingsForm value={s} onChange={(p) => setS((x) => ({ ...x, ...p }))} config={config} canRanked={canRanked} />
    </Dialog>
  );
}
