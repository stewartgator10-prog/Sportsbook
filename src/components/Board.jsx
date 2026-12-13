import { useEffect, useMemo, useState } from 'react';
import { fmtAm, fmtKickoff, fmtPoint, linesStale, shortDate } from '../lib/format.js';
import { getsBack, nick, plainLeg } from '../lib/plain.js';
import { usePro } from '../hooks/usePro.js';
import Explainer from './Explainer.jsx';
import { api } from '../lib/api.js';

// NFL and NBA cards fetch their props once (cached on the server) so the card can show records (and QBs).
const asked = new Map(); // game id -> when the board last asked for its player picks
import { sportByKey, LIVE_SPORTS } from '../lib/sports.js';
import PlayerProps from './PlayerProps.jsx';
import { splitTeam } from '../lib/teams.js';
import { onSlate } from '../lib/day.js';
import { PROP_SPORTS, enabledProps, propSport, propsOff, PROPS_RECHECK_MS } from '../lib/props.js';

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
    sport_key: game.sport_key,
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
      <span className="live-state">{`${String(game.sport_key).startsWith('basketball') ? '🏀' : '🏈'} ${game.live_detail || 'In progress'}`}</span>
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

// A game with no lines today: matchup and kickoff only, no dead prices.
function NoLinesCard({ game, simple }) {
  return (
    <article className={`game ${simple ? 'simple ' : ''}paused no-lines`}>
      <header className={simple ? 'sg-head' : 'game-head'}>
        <span className={simple ? 'sg-when' : 'game-time'}>
          {fmtKickoff(game.commence_time)}
          <span className={`${simple ? 'sg-tag' : 'demo-tag'} stale-tag`}>{simple ? 'No picks on this one today' : 'No lines today'}</span>
        </span>
        <h3 className={simple ? 'sg-title' : 'no-lines-title'}>{matchup(game)}</h3>
      </header>
    </article>
  );
}

function GameCard({ game, selected, onPick, propCount, onShowProps, onShowPlayers, playersOpen, live, now, onGoLive, going, room, noLive = false, frozen = false }) {
  const started = new Date(game.commence_time).getTime() <= now;
  const liveSport = LIVE_SPORTS.has(game.sport_key) && !game.is_demo && !noLive;
  const liveOpen = started && !!live?.open;
  const stale = !started && linesStale(game, now);
  const locked = (started && !liveOpen) || stale;
  const o = game.odds || {};
  const find = (m, name) => o[m]?.find((x) => x.name === name);
  const rows = [game.away_team, game.home_team];
  if (stale && frozen) return <NoLinesCard game={game} />;
  const draw = find('h2h', 'Draw');
  const hasScore = game.home_score !== null && game.home_score !== undefined;
  return (
    <article className={`game ${started ? 'started' : ''} ${stale ? 'paused' : ''} ${liveOpen ? 'live-open' : ''}`}>
      <header className="game-head">
        <span className="game-time">
          {started
            ? game.completed
              ? 'Final'
              : liveSport
                ? 'Live'
                : `Live${game.live_detail ? `: ${game.live_detail}` : ''}, ${noLive && LIVE_SPORTS.has(game.sport_key) ? 'live betting off today' : 'betting closed'}`
            : fmtKickoff(game.commence_time)}
        </span>
        {game.is_demo && <span className="demo-tag">Demo line</span>}
        {stale && <span className="demo-tag stale-tag">{frozen ? 'No lines today' : '⏸ Lines updating'}</span>}
        {propCount > 0 && (
          <button type="button" className="link" onClick={onShowProps}>
            {propCount} prop{propCount === 1 ? '' : 's'}
          </button>
        )}
        {PROP_SPORTS.has(game.sport_key) && !game.is_demo && !propsOff(game) && enabledProps(room, game.id).size > 0 && (!started || (liveOpen && live.open.props_live)) && (
          <button type="button" className={`link td-link ${playersOpen ? 'on' : ''}`} onClick={onShowPlayers} aria-expanded={playersOpen}>
            {String(game.sport_key).startsWith('basketball') ? '🏀' : '🏈'} Player props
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

// A matchup the way a fan says it: "Panthers @ Buccaneers · Monday Night Football".
function matchup(game) {
  return `${nick(game.away_team, game.sport_key)} @ ${nick(game.home_team, game.sport_key)}`;
}
// "today" for a noon kickoff, "tonight" for an evening one (local time).
export const dayOrNight = (game) => (new Date(game.commence_time).getHours() >= 17 ? 'tonight' : 'today');

// "Panthers 5-5 · Buccaneers 6-4 · Young vs Mayfield"
export function matchupLine(game) {
  const m = game.props?.matchup || {};
  const rec = (side, team) => (m[side]?.record ? `${nick(team, game.sport_key)} ${m[side].record}` : null);
  const last = (n) => (n ? String(n).split(' ').filter((w) => !/^(jr\.?|sr\.?|ii|iii|iv)$/i.test(w)).slice(-1)[0] : null);
  const qbs = m.away?.qb && m.home?.qb ? `${last(m.away.qb)} vs ${last(m.home.qb)}` : null;
  return [rec('away', game.away_team), rec('home', game.home_team), qbs].filter(Boolean).join(' · ');
}
function primetime(game) {
  if (game.sport_key !== 'americanfootball_nfl') return null;
  const d = new Date(game.commence_time);
  const day = d.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'America/New_York' });
  const hour = Number(d.toLocaleTimeString('en-US', { hour: 'numeric', hour12: false, timeZone: 'America/New_York' }));
  if (hour < 19) return null;
  return { Monday: 'Monday Night Football', Thursday: 'Thursday Night Football', Sunday: 'Sunday Night Football' }[day] || null;
}

// One plain-words pick: what happens, what 10 Bucks gets back, and the odds in small print.
function PickButton({ game, market, outcome, selected, onPick, locked, big = false }) {
  if (!outcome) return null;
  const leg = gameLeg(game, market, outcome);
  const on = selected.has(leg.key);
  const words = market === 'h2h' ? nick(outcome.name, game.sport_key) : plainLeg(leg, game.sport_key);
  return (
    <button
      type="button"
      className={`pick-btn ${big ? 'big' : ''} ${on ? 'on' : ''}`}
      onClick={() => onPick(leg)}
      disabled={locked}
      aria-pressed={on}
      aria-label={`${plainLeg(leg, game.sport_key)}. Bet 10, get ${getsBack(outcome.price)} back.`}
    >
      <span className="pick-words">{words}</span>
      <span className="pick-pay">
        10 → <b>{getsBack(outcome.price)}</b>
      </span>
      <span className="pick-odds">{market === 'spreads' ? `${fmtPoint(outcome.point)} ` : market === 'totals' ? `${outcome.name[0]} ${outcome.point} ` : ''}{fmtAm(outcome.price)}</span>
    </button>
  );
}

function SimpleCard({ game, selected, onPick, live, now, onGoLive, going, room, playersOpen, onShowPlayers, propCount, onShowProps, noLive = false, frozen = false }) {
  const [more, setMore] = useState(false);
  // ask once per game; while player picks are off, ask again every 30 minutes in the background
  const recheck = propsOff(game, now) ? Math.floor(now / PROPS_RECHECK_MS) : 0;
  useEffect(() => {
    if (!PROP_SPORTS.has(game.sport_key) || game.is_demo || game.props?.matchup) return;
    if (new Date(game.commence_time).getTime() <= Date.now()) return;
    const last = asked.get(game.id);
    if (last !== undefined && !(recheck && Date.now() - last >= PROPS_RECHECK_MS)) return;
    asked.set(game.id, Date.now());
    api.loadProps(game.id).catch(() => {});
  }, [game.id, recheck]); // eslint-disable-line react-hooks/exhaustive-deps
  const started = new Date(game.commence_time).getTime() <= now;
  const liveSport = LIVE_SPORTS.has(game.sport_key) && !game.is_demo && !noLive;
  const liveOpen = started && !!live?.open;
  const stale = !started && linesStale(game, now);
  const locked = (started && !liveOpen) || stale;
  const o = game.odds || {};
  const find = (m, name) => o[m]?.find((x) => x.name === name);
  const hasScore = game.home_score !== null && game.home_score !== undefined;
  const tag = primetime(game);
  const props = PROP_SPORTS.has(game.sport_key) && !game.is_demo && !propsOff(game) && enabledProps(room, game.id).size > 0 && (!started || (liveOpen && live.open.props_live));
  const spreads = find('spreads', game.away_team) || find('spreads', game.home_team);
  const totals = find('totals', 'Over');
  if (stale && frozen) return <NoLinesCard game={game} simple />;
  return (
    <article className={`game simple ${started ? 'started' : ''} ${stale ? 'paused' : ''} ${liveOpen ? 'live-open' : ''}`}>
      <header className="sg-head">
        <span className="sg-when">
          {started ? (game.completed ? 'Final' : liveSport ? '🔴 Live now' : `🔴 Live${game.live_detail ? `: ${game.live_detail}` : ''} · ${noLive && LIVE_SPORTS.has(game.sport_key) ? 'live picks off today' : 'picks closed'}`) : fmtKickoff(game.commence_time)}
          {tag && <span className="sg-tag">{tag}</span>}
          {stale && <span className="sg-tag stale-tag">{frozen ? 'No picks on this one today' : '⏸ Picks paused while the odds update'}</span>}
        </span>
        <h3 className="sg-title">
          {hasScore ? (
            <>
              {nick(game.away_team, game.sport_key)} <b>{game.away_score}</b> @ {nick(game.home_team, game.sport_key)} <b>{game.home_score}</b>
            </>
          ) : (
            matchup(game)
          )}
        </h3>
        {game.props?.matchup && <p className="sg-matchup">{matchupLine(game)}</p>}
      </header>
      {started && !game.completed && liveSport && <LiveStrip game={game} live={live} now={now} onGoLive={onGoLive} going={going} />}
      <p className="sg-q">Who wins?</p>
      <div className="sg-wins">
        <PickButton big game={game} market="h2h" outcome={find('h2h', game.away_team)} selected={selected} onPick={onPick} locked={locked} />
        <PickButton big game={game} market="h2h" outcome={find('h2h', game.home_team)} selected={selected} onPick={onPick} locked={locked} />
      </div>
      {find('h2h', 'Draw') && (
        <div className="sg-wins one">
          <PickButton game={game} market="h2h" outcome={find('h2h', 'Draw')} selected={selected} onPick={onPick} locked={locked} />
        </div>
      )}
      {props && (
        <button type="button" className={`sg-scorers ${playersOpen ? 'on' : ''}`} onClick={onShowPlayers} aria-expanded={playersOpen}>
          {propSport(game.sport_key) === 'basketball' ? '🏀 Big nights: points, rebounds, 3-pointers' : `🏈 Who scores ${dayOrNight(game)}?`} <span aria-hidden="true">{playersOpen ? '▴' : '▾'}</span>
        </button>
      )}
      {(spreads || totals || propCount > 0) && (
        <button type="button" className="link sg-more" onClick={() => setMore(!more)} aria-expanded={more}>
          {more ? 'Fewer picks ▴' : 'More picks ▾'}
        </button>
      )}
      {more && (
        <div className="sg-extra">
          {spreads && (
            <>
              <p className="sg-q small">Win by how much?</p>
              <div className="sg-wins">
                <PickButton game={game} market="spreads" outcome={find('spreads', game.away_team)} selected={selected} onPick={onPick} locked={locked} />
                <PickButton game={game} market="spreads" outcome={find('spreads', game.home_team)} selected={selected} onPick={onPick} locked={locked} />
              </div>
            </>
          )}
          {totals && (
            <>
              <p className="sg-q small">High scoring or low scoring?</p>
              <div className="sg-wins">
                <PickButton game={game} market="totals" outcome={find('totals', 'Over')} selected={selected} onPick={onPick} locked={locked} />
                <PickButton game={game} market="totals" outcome={find('totals', 'Under')} selected={selected} onPick={onPick} locked={locked} />
              </div>
            </>
          )}
          {propCount > 0 && (
            <button type="button" className="link" onClick={onShowProps}>
              {propCount} room special{propCount === 1 ? '' : 's'} for this game
            </button>
          )}
        </div>
      )}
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

export default function Board({ sports, games, markets, selected, onPick, demo, backup = [], frozen = [], propsBack = null, linesBack = null, syncing, now, live = {}, onGoLive, going, room = null }) {
  const [sport, setSport] = useState('all');
  const [showProps, setShowProps] = useState(null);
  const [showPlayers, setShowPlayers] = useState(null);
  const [pro, setPro] = usePro();
  const [explain, setExplain] = useState(false);
  const slate = useMemo(() => {
    const all = Object.values(games).filter(
      (g) => sports.includes(g.sport_key) && !g.completed && new Date(g.commence_time).getTime() > now - 5 * 3600_000 && onSlate(room, g),
    );
    const hasReal = new Set(all.filter((g) => !g.is_demo).map((g) => g.sport_key));
    // Football first: on a football night that's the game everyone's on the couch for.
    const prio = (g) => (g.sport_key === 'americanfootball_nfl' ? 0 : g.sport_key === 'americanfootball_ncaaf' ? 1 : 2);
    return all
      .filter((g) => !(g.is_demo && hasReal.has(g.sport_key)))
      // sports with no lines today go to the bottom, under the games you can pick
      .sort((a, b) => frozen.includes(a.sport_key) - frozen.includes(b.sport_key) || prio(a) - prio(b) || new Date(a.commence_time) - new Date(b.commence_time));
  }, [games, sports, now, room, frozen]);
  const list = slate.filter((g) => sport === 'all' || g.sport_key === sport);
  const frozenOn = frozen.filter((k) => slate.some((g) => g.sport_key === k && !g.is_demo));
  const propKinds = new Set(slate.filter((g) => PROP_SPORTS.has(g.sport_key) && !g.is_demo).map((g) => (String(g.sport_key).startsWith('basketball') ? 'basketball' : 'football')));
  // games you can still pick right now (not started, lines fresh)
  const openCount = slate.filter((g) => new Date(g.commence_time).getTime() > now && !linesStale(g, now)).length;
  const sportsOn = sports.filter((k) => slate.some((g) => g.sport_key === k)); // no chips for sports with nothing tonight

  // Opening a game's player picks scrolls them into view (they open under the card).
  useEffect(() => {
    if (!showPlayers) return;
    const t = setTimeout(() => document.getElementById(`pp-${showPlayers}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
    return () => clearTimeout(t);
  }, [showPlayers]);

  const propsByGame = {};
  const specials = [];
  for (const m of Object.values(markets)) {
    if (m.game_id) (propsByGame[m.game_id] ||= []).push(m);
    else specials.push(m);
  }
  const openSpecials = specials.filter((m) => m.status === 'open' || m.status === 'locked');

  return (
    <section className="board">
      <div className="board-bar">
        <div className="view-toggle" role="radiogroup" aria-label="How picks are shown">
          <button type="button" role="radio" aria-checked={!pro} className={!pro ? 'on' : ''} onClick={() => setPro(false)}>
            Simple
          </button>
          <button type="button" role="radio" aria-checked={pro} className={pro ? 'on' : ''} onClick={() => setPro(true)}>
            Pro odds
          </button>
        </div>
        <button type="button" className="link explain-link" onClick={() => setExplain(true)}>
          What do the numbers mean?
        </button>
      </div>
      <Explainer open={explain} onClose={() => setExplain(false)} />
      {sportsOn.length > 1 && (
      <div className="chips" role="tablist" aria-label="Sport">
        <button type="button" role="tab" aria-selected={sport === 'all'} className={`chip ${sport === 'all' ? 'on' : ''}`} onClick={() => setSport('all')}>
          All
        </button>
        {sportsOn.map((k) => (
          <button type="button" role="tab" key={k} aria-selected={sport === k} className={`chip ${sport === k ? 'on' : ''}`} onClick={() => setSport(k)}>
            {sportByKey[k]?.short || k}
          </button>
        ))}
      </div>
      )}
      {room?.games_from && <p className="slate-note">🗓️ Tonight&apos;s games</p>}
      {frozenOn.length > 0 && (
        <p className="notice">
          {frozenOn.some((k) => k.startsWith('mma')) ? '🥊 ' : ''}No {frozenOn.map((k) => sportByKey[k]?.short || k).join(' or ')} picks {linesBack ? `until ${shortDate(linesBack)}` : 'today'}. We&apos;ve used up this month&apos;s odds for {frozenOn.length > 1 ? 'them' : 'it'}.{openCount > 0 ? ' The other games still work.' : ''}
        </p>
      )}
      {propsBack && propKinds.size > 0 && (
        <p className="notice">
          {propKinds.has('football') ? '🏈' : ''}{propKinds.has('basketball') ? '🏀' : ''} Player picks ({[propKinds.has('football') && 'who scores', propKinds.has('football') && 'yards', propKinds.has('basketball') && 'points', propKinds.has('basketball') && 'rebounds'].filter(Boolean).join(', ')}) are back {shortDate(propsBack)}.
          {openCount > 0 ? ' Pick who wins, by how much, or high or low scoring for now.' : ''}
        </p>
      )}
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
          {!pro ? (
            <SimpleCard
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
              noLive={backup.includes(g.sport_key)}
              frozen={frozen.includes(g.sport_key)}
            />
          ) : (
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
            noLive={backup.includes(g.sport_key)}
            frozen={frozen.includes(g.sport_key)}
          />
          )}
          {showPlayers === g.id && <PlayerProps game={g} room={room} selected={selected} onPick={onPick} liveOpen={!!live[g.id]?.open?.props_live} />}
          {showProps === g.id &&
            (propsByGame[g.id] || []).map((m) => <PropCard key={m.id} market={m} game={g} selected={selected} onPick={onPick} now={now} />)}
        </div>
      ))}
    </section>
  );
}
