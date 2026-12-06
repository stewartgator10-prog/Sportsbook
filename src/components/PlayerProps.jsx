import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { fmtAm } from '../lib/format.js';
import { PROP_TYPES, enabledProps, propByKey, propSport, propTypesFor } from '../lib/props.js';
import { getsBack, nick } from '../lib/plain.js';
import { usePro } from '../hooks/usePro.js';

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
    sport_key: game.sport_key,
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
    sport_key: game.sport_key,
    live: started(game),
  };
}

// The feed has no positions, so infer a role from the lines a player has.
export function rolesFrom(props) {
  const ou = props?.ou || {};
  const has = (k) => new Map((ou[k] || []).map((p) => [p.id, p.line]));
  const pass = new Set([...has('pass_tds').keys(), ...has('pass_yds').keys()]);
  const rush = has('rush_yds');
  const rec = has('rec_yds');
  const roles = {};
  const all = new Set([...pass, ...rush.keys(), ...rec.keys()]);
  // real positions from the roster when the server has them
  for (const p of [...(props?.anytime || []), ...(props?.first || []), ...Object.values(ou).flat()]) if (p.pos) roles[p.id] = p.pos;
  for (const id of all) {
    if (roles[id]) continue;
    if (pass.has(id)) roles[id] = 'QB';
    else if (rush.has(id) && (!rec.has(id) || rush.get(id) >= rec.get(id))) roles[id] = 'RB';
    else if (rec.has(id)) roles[id] = 'WR/TE';
  }
  return roles;
}

// Plain words for one side of an over/under ("throws 2+ TDs", "56+ yards").
const POSITION = {
  QB: 'Quarterback', RB: 'Running back', FB: 'Fullback', WR: 'Wide receiver', TE: 'Tight end', 'WR/TE': 'Receiver',
  K: 'Kicker', G: 'Guard', F: 'Forward', C: 'Center', PG: 'Point guard', SG: 'Shooting guard', SF: 'Small forward', PF: 'Power forward',
};
const UNIT = { receptions: 'catches', points: 'points', rebounds: 'rebounds', assists: 'assists', threes: '3-pointers' };
function ouWords(type, line, side) {
  const n = Math.floor(line);
  if (type.key === 'pass_tds') return side === 'over' ? `Throws ${n + 1}+ TDs` : n === 0 ? 'Throws no TDs' : `Throws ${n} or fewer`;
  const unit = UNIT[type.key] || 'yards';
  return side === 'over' ? `${Math.ceil(line)}+ ${unit}` : `Under ${Math.ceil(line)}`;
}

const TABS = [
  ['td', '🏈 TD scorers'],
  ['passing', '🎯 Passing'],
  ['rushing', '🏃 Rushing'],
  ['receiving', '🙌 Receiving'],
  ['points', '🏀 Points'],
  ['rebounds', '🙌 Rebounds'],
  ['assists', '🤝 Assists'],
  ['threes', '👌 3-pointers'],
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
  const types = propTypesFor(game.sport_key).filter((t) => on.has(t.key));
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

  const [pro] = usePro();
  const roles = useMemo(() => rolesFrom(props), [props]);
  if (!types.length) return <section id={`pp-${game.id}`} className="player-props"><p className="muted">The host turned off player props for this game.</p></section>;

  // Simple view: a big plain-words button.
  const pick = (leg, words) => (
    <button
      key={leg.key}
      type="button"
      className={`pick-btn small ${selected.has(leg.key) ? 'on' : ''}`}
      disabled={locked}
      onClick={() => onPick(leg)}
      aria-pressed={selected.has(leg.key)}
      aria-label={`${words}. Bet 10, get ${getsBack(leg.price)} back.`}
    >
      <span className="pick-words">{words}</span>
      <span className="pick-pay">
        10 → <b>{getsBack(leg.price)}</b>
      </span>
    </button>
  );
  const who = (p, showTeam = true) => (
    <span className="pp-name">
      <span className="pp-player">{p.name}</span>
      {p.injury && <em className={`inj inj-${p.injury}`} title={p.injury === 'Q' ? 'Questionable' : 'Doubtful'}>{p.injury === 'Q' ? 'Questionable' : 'Doubtful'}</em>}
      <small>{[pro ? roles[p.id] : POSITION[roles[p.id]] || roles[p.id], showTeam && p.team ? nick(teamName(p.team), game.sport_key) : null].filter(Boolean).join(' · ')}</small>
    </span>
  );
  const byTeam = (rows) => ['away', 'home'].map((t) => [t, rows.filter((r) => (r.team || 'away') === t)]).filter(([, r]) => r.length);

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
    <section id={`pp-${game.id}`} className={`player-props ${pro ? '' : 'simple'}`} aria-label="Player props">
      <header className="pp-head">
        <h3>{pro ? 'Player props' : propSport(game.sport_key) === 'basketball' ? 'Big nights' : `Who scores ${new Date(game.commence_time).getHours() >= 17 ? 'tonight' : 'today'}?`}</h3>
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
      {!loading && !error && !tabs.length && <p className="muted">No player picks for this game yet. Pick who wins, by how much, or the total instead.</p>}

      {!pro && active === 'td' &&
        byTeam(tdRows.slice(0, 40)).map(([t, rows]) => (
          <div key={t} className="pp-team">
            <h4>{nick(teamName(t), game.sport_key)}</h4>
            {rows.map((r) => (
              <div className="pp-card" key={r.id}>
                {who(r, false)}
                <div className="pp-picks">
                  {r.anytime && on.has('anytime') && pick(playerLeg(game, 'player_td', r.anytime), 'Scores a TD')}
                  {r.first && on.has('first') && pick(playerLeg(game, 'player_first_td', r.first), 'Scores first')}
                </div>
              </div>
            ))}
          </div>
        ))}

      {!pro && active && active !== 'td' &&
        types
          .filter((t) => t.tab === active && count(t) > 0)
          .map((t) => (
            <div key={t.key} className="pp-ou">
              <h4>{t.title}</h4>
              {(props.ou[t.key] || []).filter(match).map((p) => (
                <div className="pp-card" key={p.id}>
                  {who(p)}
                  <div className="pp-picks">
                    {pick(ouLeg(game, t, p, 'over'), ouWords(t, p.line, 'over'))}
                    {pick(ouLeg(game, t, p, 'under'), ouWords(t, p.line, 'under'))}
                  </div>
                </div>
              ))}
            </div>
          ))}

      {pro && active === 'td' && (
        <div className="pp-grid">
          <span className="col-h left">Player</span>
          <span className="col-h">{on.has('anytime') ? 'Anytime' : ''}</span>
          <span className="col-h">{on.has('first') ? 'First TD' : ''}</span>
          {tdRows.slice(0, 60).map((r) => (
            <div className="pp-row" key={r.id}>
              {who(r)}
              {['anytime', 'first'].map((k) =>
                r[k] && on.has(k) ? btn(playerLeg(game, k === 'anytime' ? 'player_td' : 'player_first_td', r[k])) : <span key={k} className="odds-btn empty">—</span>,
              )}
            </div>
          ))}
        </div>
      )}

      {pro && active && active !== 'td' &&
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
                    {who(p)}
                    {btn(ouLeg(game, t, p, 'over'), `O ${p.line}`)}
                    {btn(ouLeg(game, t, p, 'under'), `U ${p.line}`)}
                  </div>
                ))}
              </div>
            </div>
          ))}

      {isStarted && liveOpen && <p className="pp-foot live">🔴 Live lines. Players who already scored are off the TD board{(props.first || []).length ? '' : ', and First TD is closed'}.</p>}
      <p className="pp-foot">Injured players who are ruled out aren’t listed. “10 → 28” means a 10 Buck pick gets 28 back if it happens.</p>
      {props.updated_at && <p className="pp-foot">Odds via {props.source === 'odds_api' ? 'The Odds API' : 'Sports Game Odds'}. Graded from the official box score and play-by-play.</p>}
    </section>
  );
}

export { propByKey };
