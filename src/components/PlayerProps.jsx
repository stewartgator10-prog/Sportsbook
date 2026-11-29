import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { fmtAm } from '../lib/format.js';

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
    live: new Date(game.commence_time).getTime() <= Date.now(),
  };
}

// Anytime TD and First TD scorer odds for one NFL game, loaded on first open.
export default function PlayerProps({ game, selected, onPick, liveOpen = false }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [q, setQ] = useState('');
  const props = game.props || {};
  const started = new Date(game.commence_time).getTime() <= Date.now();

  useEffect(() => {
    let alive = true;
    const stale = !props.updated_at || Date.now() - new Date(props.updated_at).getTime() > 2 * 3600_000;
    if (!stale || started) return undefined;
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

  // Merge both markets into one row per player.
  const rows = new Map();
  for (const p of props.anytime || []) rows.set(p.id, { ...p, anytime: p });
  for (const p of props.first || []) rows.set(p.id, { ...(rows.get(p.id) || p), first: p });
  const teamName = (t) => (t === 'home' ? game.home_team : t === 'away' ? game.away_team : '');
  const list = [...rows.values()]
    .filter((r) => !q || r.name.toLowerCase().includes(q.toLowerCase()) || teamName(r.team).toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (a.anytime?.price ?? 99999) - (b.anytime?.price ?? 99999));

  return (
    <section className="player-props" aria-label="Touchdown scorer props">
      <header className="pp-head">
        <h3>Touchdown scorers</h3>
        {rows.size > 0 && (
          <input className="pp-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a player or team" aria-label="Find a player" />
        )}
      </header>
      {loading && !rows.size && <p className="muted">Loading player props…</p>}
      {error && !rows.size && <p className="muted">{error}</p>}
      {rows.size > 0 && (
        <div className="pp-grid">
          <span className="col-h left">Player</span>
          <span className="col-h">Anytime</span>
          <span className="col-h">First TD</span>
          {list.slice(0, 60).map((r) => (
            <div className="pp-row" key={r.id}>
              <span className="pp-name">
                {r.name}
                {r.team && <small>{teamName(r.team).split(' ').slice(-1)[0]}</small>}
              </span>
              {['anytime', 'first'].map((k) => {
                const p = r[k];
                if (!p) return <span key={k} className="odds-btn empty">—</span>;
                const leg = playerLeg(game, k === 'anytime' ? 'player_td' : 'player_first_td', p);
                return (
                  <button
                    key={k}
                    type="button"
                    className={`odds-btn ${selected.has(leg.key) ? 'on' : ''}`}
                    disabled={started && !liveOpen}
                    onClick={() => onPick(leg)}
                    aria-pressed={selected.has(leg.key)}
                    aria-label={`${leg.label} at ${fmtAm(p.price)}`}
                  >
                    <span className="odds-price">{fmtAm(p.price)}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
      {started && liveOpen && <p className="pp-foot live">🔴 Live odds. Players who already scored are off the board{(props.first || []).length ? '' : ', and First TD is closed'}.</p>}
      {props.updated_at && <p className="pp-foot">Odds via {props.source === 'odds_api' ? 'The Odds API' : 'Sports Game Odds'}. Graded from the play-by-play.</p>}
    </section>
  );
}
