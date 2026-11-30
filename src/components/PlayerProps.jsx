import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { fmtAm } from '../lib/format.js';
import { PROP_TYPES, enabledProps, propByKey } from '../lib/props.js';

const started = (game) => new Date(game.commence_time).getTime() <= Date.now();

export function playerLeg(game, market, p) {
  return {
    key: `${game.id}:${market}:${p.id}`,
    group: market === 'player_first_td' ? `${game.id}:${market}` : `${game.id}:${market}:${p.id}`,
    gameKey: game.id,
    type: 'game',
    game_id: game.id,
    market,
    selection: p.id,
    point: null,
    price: p.price,
    label: `${p.name} ${market === 'player_td' ? 'anytime TD' : 'first TD'}`,
    event_label: `${game.away_team} @ ${game.home_team}`,
    live: started(game),
  };
}

// An Over or Under on a player line. Picking the other side replaces it in the slip.
export function ouLeg(game, type, p, side) {
  return {
    key: `${game.id}:${type.market}:${p.id}:${side}`,
    group: `${game.id}:${type.market}:${p.id}`,
    gameKey: game.id,
    type: 'game',
    game_id: game.id,
    market: type.market,
    selection: `${p.id}|${side}`,
    point: p.line,
    price: side === 'over' ? p.over : p.under,
    label: `${p.name} ${side === 'over' ? 'Over' : 'Under'} ${p.line} ${type.short}`,
    event_label: `${game.away_team} @ ${game.home_team}`,
    live: started(game),
  };
}

const TABS = [
  ['td', '🏈 TD scorers'],
  ['passing', '🎯 Passing'],
  ['rushing', '🏃 Rushing'],
  ['receiving', '🙌 Receiving'],
];

// Player props for one NFL game: TD scorers plus passing / rushing / receiving over-unders,
// limited to the prop types the host switched on for this game.
export default function PlayerProps({ game, room, selected, onPick, liveOpen = false }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [q, setQ] = useState('');
  const props = game.props || {};
  const isStarted = started(game);
  const on = enabledProps(room, game.id);

  useEffect(() => {
    let alive = true;
    const stale = !props.updated_at || Date.now() - new Date(props.updated_at).getTime() > 2 * 3600_000 || !props.ou;
    if (!stale || isStarted) return undefined;
    setLoading(true);
    setError(null);
    api
      .loadProps(game.id)
      .then((r) => alive && !r?.ok && !r?.pending && setError(r?.error || 'Player props are not posted yet.'))
      .catch(() => alive && setError('Could not load player props. Try again in a minute.'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [game.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // tabs that are switched on and have lines
  const types = PROP_TYPES.filter((t) => on.has(t.key));
  const count = (t) => (t.tab === 'td' ? (props[t.key] || []).length : (props.ou?.[t.key] || []).length);
  const tabs = TABS.filter(([id]) => types.some((t) => t.tab === id && count(t) > 0));
  const [tab, setTab] = useState(null);
  const active = tabs.find(([id]) => id === tab)?.[0] || tabs[0]?.[0];
  const teamName = (t) => (t === 'home' ? game.home_team : t === 'away' ? game.away_team : '');
  const match = (p) => !q || p.name.toLowerCase().includes(q.toLowerCase()) || teamName(p.team).toLowerCase().includes(q.toLowerCase());
  const locked = isStarted && !liveOpen;

  const tdRows = useMemo(() => {
    const rows = new Map();
    if (on.has('anytime')) for (const p of props.anytime || []) rows.set(p.id, { ...p, anytime: p });
    if (on.has('first')) for (const p of props.first || []) rows.set(p.id, { ...(rows.get(p.id) || p), first: p });
    return [...rows.values()].filter(match).sort((a, b) => (a.anytime?.price ?? 99999) - (b.anytime?.price ?? 99999));
  }, [props.anytime, props.first, on, q]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!types.length) return <section className="player-props"><p className="muted">The host turned off player props for this game.</p></section>;

  const btn = (leg, top) => (
    <button
      key={leg.key}
      type="button"
      className={`odds-btn ${selected.has(leg.key) ? 'on' : ''}`}
      disabled={locked}
      onClick={() => onPick(leg)}
      aria-pressed={selected.has(leg.key)}
      aria-label={`${leg.label} at ${fmtAm(leg.price)}`}
    >
      {top && <span className="odds-top">{top}</span>}
      <span className="odds-price">{fmtAm(leg.price)}</span>
    </button>
  );

  return (
    <section className="player-props" aria-label="Player props">
      <header className="pp-head">
        <h3>Player props</h3>
        {tabs.length > 0 && <input className="pp-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a player or team" aria-label="Find a player" />}
      </header>
      {tabs.length > 1 && (
        <div className="chips pp-tabs" role="tablist" aria-label="Prop type">
          {tabs.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={active === id} className={`chip ${active === id ? 'on' : ''}`} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>
      )}
      {loading && !tabs.length && <p className="muted">Loading player props…</p>}
      {error && !tabs.length && <p className="muted">{error}</p>}
      {!loading && !error && !tabs.length && <p className="muted">No lines posted yet for the props the host picked.</p>}

      {active === 'td' && (
        <div className="pp-grid">
          <span className="col-h left">Player</span>
          <span className="col-h">{on.has('anytime') ? 'Anytime' : ''}</span>
          <span className="col-h">{on.has('first') ? 'First TD' : ''}</span>
          {tdRows.slice(0, 60).map((r) => (
            <div className="pp-row" key={r.id}>
              <span className="pp-name">
                {r.name}
                {r.injury && <em className={`inj inj-${r.injury}`} title={r.injury === 'Q' ? 'Questionable' : 'Doubtful'}>{r.injury}</em>}
                {r.team && <small>{teamName(r.team).split(' ').slice(-1)[0]}</small>}
              </span>
              {['anytime', 'first'].map((k) =>
                r[k] && on.has(k) ? btn(playerLeg(game, k === 'anytime' ? 'player_td' : 'player_first_td', r[k])) : <span key={k} className="odds-btn empty">—</span>,
              )}
            </div>
          ))}
        </div>
      )}

      {active && active !== 'td' &&
        types
          .filter((t) => t.tab === active && count(t) > 0)
          .map((t) => (
            <div key={t.key} className="pp-ou">
              <h4>{t.title}</h4>
              <div className="pp-grid">
                <span className="col-h left">Player</span>
                <span className="col-h">Over</span>
                <span className="col-h">Under</span>
                {(props.ou[t.key] || []).filter(match).map((p) => (
                  <div className="pp-row" key={p.id}>
                    <span className="pp-name">
                      {p.name}
                      {p.injury && <em className={`inj inj-${p.injury}`} title={p.injury === 'Q' ? 'Questionable' : 'Doubtful'}>{p.injury}</em>}
                      {p.team && <small>{teamName(p.team).split(' ').slice(-1)[0]}</small>}
                    </span>
                    {btn(ouLeg(game, t, p, 'over'), `O ${p.line}`)}
                    {btn(ouLeg(game, t, p, 'under'), `U ${p.line}`)}
                  </div>
                ))}
              </div>
            </div>
          ))}

      {isStarted && liveOpen && <p className="pp-foot live">🔴 Live lines. Players who already scored are off the TD board{(props.first || []).length ? '' : ', and First TD is closed'}.</p>}
      <p className="pp-foot">Players on injured reserve or ruled out don’t get lines. Q = questionable, D = doubtful.</p>
      {props.updated_at && <p className="pp-foot">Odds via {props.source === 'odds_api' ? 'The Odds API' : 'Sports Game Odds'}. Graded from the official box score and play-by-play.</p>}
    </section>
  );
}

export { propByKey };
