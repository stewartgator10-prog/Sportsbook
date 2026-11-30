import { useMemo, useState } from 'react';
import { fmtAm, fmtKickoff, fmtPoint } from '../lib/format.js';
import { sportByKey, LIVE_SPORTS } from '../lib/sports.js';
import PlayerProps from './PlayerProps.jsx';
import { splitTeam } from '../lib/teams.js';
import { onSlate } from '../lib/day.js';
import { enabledProps } from '../lib/props.js';

export function gameLeg(game, market, outcome) {
  const label =
    market === 'h2h'
      ? outcome.name === 'Draw' ? 'Draw' : `${outcome.name} ML`
      : market === 'spreads'
        ? `${outcome.name} ${fmtPoint(outcome.point)}`
        : `${outcome.name} ${outcome.point}`;
  return {
    key: `${game.id}:${market}:${outcome.name}`,
    group: `${game.id}:${market}`,
    gameKey: game.id,
    type: 'game',
    game_id: game.id,
    market,
    selection: outcome.name,
    point: outcome.point ?? null,
    price: outcome.price,
    label,
    event_label: `${game.away_team} @ ${game.home_team}`,
    live: new Date(game.commence_time).getTime() <= Date.now(),
  };
}

function OddsButton({ game, market, outcome, selected, onPick, locked }) {
  if (!outcome) return <span className="odds-btn empty">—</span>;
  const leg = gameLeg(game, market, outcome);
  const top = market === 'spreads' ? fmtPoint(outcome.point) : market === 'totals' ? `${outcome.name[0]} ${outcome.point}` : null;
  return (
    <button
      type="button"
      className={`odds-btn ${selected.has(leg.key) ? 'on' : ''}`}
      onClick={() => onPick(leg)}
      disabled={locked}
      aria-pressed={selected.has(leg.key)}
      aria-label={`${leg.label} at ${fmtAm(outcome.price)}`}
    >
      {top && <span className="odds-top">{top}</span>}
      <span className="odds-price">{fmtAm(outcome.price)}</span>
    </button>
  );
}

// The live strip on a game in progress: countdown while a window is open, otherwise the
// "Go live" button (each player gets 5 per game; the window is open to the whole room).
function LiveStrip({ game, live, now, onGoLive, going }) {
  const open = live?.open;
  if (open) {
    const left = Math.max(0, Math.ceil((new Date(open.closes_at).getTime() - now) / 1000));
    return (
      <div className={`live-strip open ${left <= 15 ? 'ending' : ''}`} role="status">
        <span className="live-dot" aria-hidden="true" />
        <b>LIVE BETTING</b>
        <span className="live-clock">0:{String(left).padStart(2, '0')}</span>
        <span className="live-by">opened by {live.openedBy || 'someone'}</span>
      </div>
    );
  }
  const loading = going === game.id || live?.loading;
  const left = live?.left ?? 5;
  return (
    <div className="live-strip">
      <span className="live-state">{game.live_detail ? `🏈 ${game.live_detail}` : '🏈 In progress'}</span>
      <button type="button" className="btn btn-live" disabled={loading || left <= 0 || !onGoLive} onClick={() => onGoLive(game.id)}>
        {loading ? 'Pulling live odds…' : left <= 0 ? 'No live resets left' : (
          <>
            🔴 Go live <small>{left} left</small>
          </>
        )}
      </button>
    </div>
  );
}

function GameCard({ game, selected, onPick, propCount, onShowProps, onShowPlayers, playersOpen, live, now, onGoLive, going, room }) {
  const started = new Date(game.commence_time).getTime() <= now;
  const liveSport = LIVE_SPORTS.has(game.sport_key) && !game.is_demo;
  const liveOpen = started && !!live?.open;
  const locked = started && !liveOpen;
  const o = game.odds || {};
  const find = (m, name) => o[m]?.find((x) => x.name === name);
  const rows = [game.away_team, game.home_team];
  const draw = find('h2h', 'Draw');
  const hasScore = game.home_score !== null && game.home_score !== undefined;
  return (
    <article className={`game ${started ? 'started' : ''} ${liveOpen ? 'live-open' : ''}`}>
      <header className="game-head">
        <span className="game-time">
          {started
            ? game.completed
              ? 'Final'
              : liveSport
                ? 'Live'
                : `Live${game.live_detail ? `: ${game.live_detail}` : ''}, betting closed`
            : fmtKickoff(game.commence_time)}
        </span>
        {game.is_demo && <span className="demo-tag">Demo line</span>}
        {propCount > 0 && (
          <button type="button" className="link" onClick={onShowProps}>
            {propCount} prop{propCount === 1 ? '' : 's'}
          </button>
        )}
        {game.sport_key === 'americanfootball_nfl' && !game.is_demo && enabledProps(room, game.id).size > 0 && (!started || (liveOpen && live.open.props_live)) && (
          <button type="button" className={`link td-link ${playersOpen ? 'on' : ''}`} onClick={onShowPlayers} aria-expanded={playersOpen}>
            🏈 Player props
          </button>
        )}
      </header>
      {started && !game.completed && liveSport && <LiveStrip game={game} live={live} now={now} onGoLive={onGoLive} going={going} />}
      <div className="game-grid">
        <span className="col-h" />
        <span className="col-h">Spread</span>
        <span className="col-h">Money</span>
        <span className="col-h">Total</span>
        {rows.map((team, i) => (
          <div className="game-row" key={team}>
            <span className="team" title={team}>
              <span className="team-name">
                <b>{splitTeam(team, game.sport_key).main}</b>
                {splitTeam(team, game.sport_key).sub && <small>{splitTeam(team, game.sport_key).sub}</small>}
              </span>
              {hasScore && <b className="team-score">{i === 0 ? game.away_score : game.home_score}</b>}
            </span>
            <OddsButton game={game} market="spreads" outcome={find('spreads', team)} selected={selected} onPick={onPick} locked={locked} />
            <OddsButton game={game} market="h2h" outcome={find('h2h', team)} selected={selected} onPick={onPick} locked={locked} />
            <OddsButton
              game={game}
              market="totals"
              outcome={find('totals', i === 0 ? 'Over' : 'Under')}
              selected={selected}
              onPick={onPick}
              locked={locked}
            />
          </div>
        ))}
        {draw && (
          <div className="game-row">
            <span className="team">
              <span className="team-name">Draw</span>
            </span>
            <span />
            <OddsButton game={game} market="h2h" outcome={draw} selected={selected} onPick={onPick} locked={locked} />
            <span />
          </div>
        )}
      </div>
    </article>
  );
}

export function PropCard({ market, game, selected, onPick, now }) {
  const locked = market.status !== 'open' || (market.locks_at && new Date(market.locks_at).getTime() <= now);
  return (
    <article className={`prop ${market.status}`}>
      <header className="prop-head">
        <span className={`prop-src ${market.source}`}>{market.source === 'ai' ? '🎙️ The Bookie' : '🏠 House prop'}</span>
        {game && <span className="prop-game">{game.away_team} @ {game.home_team}</span>}
      </header>
      <h3 className="prop-title">{market.title}</h3>
      <div className="prop-opts">
        {market.options.map((opt) => {
          const leg = {
            key: `${market.id}:${opt.key}`,
            group: `${market.id}`,
            gameKey: `m:${market.id}`,
            type: 'prop',
            market_id: market.id,
            option: opt.key,
            price: opt.price,
            label: opt.label,
            event_label: market.title,
          };
          const won = market.status === 'settled' && market.winning_option === opt.key;
          return (
            <button
              type="button"
              key={opt.key}
              className={`prop-opt ${selected.has(leg.key) ? 'on' : ''} ${won ? 'won' : ''}`}
              disabled={locked}
              onClick={() => onPick(leg)}
              aria-pressed={selected.has(leg.key)}
            >
              <span>{opt.label}</span>
              <b>{fmtAm(opt.price)}</b>
            </button>
          );
        })}
      </div>
      {market.status === 'settled' && <p className="prop-note">Settled</p>}
      {market.status === 'void' && <p className="prop-note">Voided, stakes returned</p>}
      {market.status !== 'settled' && market.status !== 'void' && locked && <p className="prop-note">Locked</p>}
    </article>
  );
}

export default function Board({ sports, games, markets, selected, onPick, demo, syncing, now, live = {}, onGoLive, going, room = null }) {
  const [sport, setSport] = useState('all');
  const [showProps, setShowProps] = useState(null);
  const [showPlayers, setShowPlayers] = useState(null);
  const list = useMemo(() => {
    const all = Object.values(games).filter(
      (g) => sports.includes(g.sport_key) && !g.completed && new Date(g.commence_time).getTime() > now - 5 * 3600_000 && onSlate(room, g),
    );
    const hasReal = new Set(all.filter((g) => !g.is_demo).map((g) => g.sport_key));
    return all
      .filter((g) => !(g.is_demo && hasReal.has(g.sport_key)))
      .filter((g) => sport === 'all' || g.sport_key === sport)
      .sort((a, b) => new Date(a.commence_time) - new Date(b.commence_time));
  }, [games, sports, sport, now, room]);

  const propsByGame = {};
  const specials = [];
  for (const m of Object.values(markets)) {
    if (m.game_id) (propsByGame[m.game_id] ||= []).push(m);
    else specials.push(m);
  }
  const openSpecials = specials.filter((m) => m.status === 'open' || m.status === 'locked');

  return (
    <section className="board">
      <div className="chips" role="tablist" aria-label="Sport">
        <button type="button" role="tab" aria-selected={sport === 'all'} className={`chip ${sport === 'all' ? 'on' : ''}`} onClick={() => setSport('all')}>
          All
        </button>
        {sports.map((k) => (
          <button type="button" role="tab" key={k} aria-selected={sport === k} className={`chip ${sport === k ? 'on' : ''}`} onClick={() => setSport(k)}>
            {sportByKey[k]?.short || k}
          </button>
        ))}
      </div>
      {room?.games_from && <p className="slate-note">📅 Today&apos;s games only</p>}
      {demo && (
        <p className="notice">Demo lines: the host hasn't connected live odds yet. Everything still works, and games finish 45 minutes after they start.</p>
      )}

      {openSpecials.length > 0 && (
        <div className="specials">
          <h2 className="section-title">Room specials</h2>
          {openSpecials.map((m) => (
            <PropCard key={m.id} market={m} selected={selected} onPick={onPick} now={now} />
          ))}
        </div>
      )}

      {list.length === 0 && (
        <div className="empty">
          <p>{syncing ? 'Loading the board…' : room?.games_from ? 'That’s today’s whole slate for these sports.' : 'No games on the board for these sports right now.'}</p>
          {!syncing && (
            <p className="muted">
              {room?.games_from ? 'This room plays today’s games only. Start a new room tomorrow for the next slate.' : 'The host can add more sports or post room specials from the Host tab.'}
            </p>
          )}
        </div>
      )}

      {list.map((g) => (
        <div key={g.id} className="game-wrap">
          <GameCard
            game={g}
            selected={selected}
            onPick={onPick}
            propCount={(propsByGame[g.id] || []).filter((m) => m.status === 'open').length}
            onShowProps={() => setShowProps(showProps === g.id ? null : g.id)}
            onShowPlayers={() => setShowPlayers(showPlayers === g.id ? null : g.id)}
            playersOpen={showPlayers === g.id}
            live={live[g.id]}
            now={now}
            onGoLive={onGoLive}
            going={going}
            room={room}
          />
          {showPlayers === g.id && <PlayerProps game={g} room={room} selected={selected} onPick={onPick} liveOpen={!!live[g.id]?.open?.props_live} />}
          {showProps === g.id &&
            (propsByGame[g.id] || []).map((m) => <PropCard key={m.id} market={m} game={g} selected={selected} onPick={onPick} now={now} />)}
        </div>
      ))}
    </section>
  );
}
