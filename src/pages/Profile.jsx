import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { useAuth } from '../lib/account.jsx';
import { fmtAm, fmtBucks } from '../lib/format.js';
import AccountButton, { AccountSheet } from '../components/AccountSheet.jsx';
import StartPlaying from '../components/StartPlaying.jsx';
import MyGames from '../components/MyGames.jsx';

const signed = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmtBucks(Math.abs(n || 0))}`;
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');
const ordinal = (n) => `${n}${['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) || n % 10 > 3 ? 0 : n % 10]}`;
const day = (iso) => new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });

function Tile({ label, value, sub, tone }) {
  return (
    <div className={`tile ${tone || ''}`}>
      <dt>{label}</dt>
      <dd>{value}</dd>
      {sub && <small>{sub}</small>}
    </div>
  );
}

// Your stats: lifetime numbers, trophy case, and every game you've played (accounts only;
// guests see what an account would track and their games on this device).
export default function Profile() {
  const auth = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [sheet, setSheet] = useState(null);

  useEffect(() => {
    if (!auth?.user) return;
    let alive = true;
    setError(null);
    supabase.rpc('bbc_my_profile').then(({ data: d, error: e }) => {
      if (!alive) return;
      if (e) setError(e.message);
      else setData(d);
    });
    return () => {
      alive = false;
    };
  }, [auth?.user?.id, auth?.games]); // eslint-disable-line react-hooks/exhaustive-deps

  const chrome = (
    <>
      <AccountButton className="corner" />
      <StartPlaying />
      <AccountSheet open={!!sheet} startMode={sheet || 'login'} onClose={() => setSheet(null)} />
    </>
  );

  if (!auth?.ready) return <main className="center-page"><div className="loader" aria-label="Loading" /></main>;

  if (!auth.user) {
    return (
      <div className="profile">
        {chrome}
        <section className="panel profile-guest">
          <h1>Your stats</h1>
          <p>Create a free account and every game you play counts toward your record: wins, podium finishes, best nights, biggest hits, Quick Call streaks and every award you take home.</p>
          <div className="btn-row">
            <button type="button" className="btn btn-go big" onClick={() => setSheet('signup')}>
              Create an account
            </button>
            <button type="button" className="btn btn-ghost big" onClick={() => setSheet('login')}>
              Log in
            </button>
          </div>
          <p className="fine">Games you&apos;ve already played on this device are added to your account when you sign up.</p>
        </section>
        <div className="profile-games">
          <MyGames onLogin={() => setSheet('signup')} />
        </div>
      </div>
    );
  }

  const s = data?.stats;
  const counts = {};
  for (const a of data?.awards || []) counts[a.key] = { ...a, n: (counts[a.key]?.n || 0) + 1 };

  return (
    <div className="profile">
      {chrome}
      <header className="profile-head">
        <img src={`/avatars/${s?.favorite_avatar || auth.profile.avatar || 'goat'}-cheer.webp`} alt="" width="120" height="120" />
        <div>
          <p className="kicker">Your stats</p>
          <h1>{s?.nickname || auth.profile.nickname || auth.user.email.split('@')[0]}</h1>
          <p className="muted">{auth.user.email}</p>
        </div>
      </header>

      {error && <p className="error">{error}</p>}
      {!data && !error && <div className="loader" aria-label="Loading your stats" />}

      {s && (
        <>
          {s.games === 0 && (
            <section className="panel">
              <p>No games yet. Host one or join with a code and your stats start here.</p>
              <Link className="btn btn-go" to="/#start">Start playing</Link>
            </section>
          )}
          {s.games > 0 && (
            <dl className="tiles">
              <Tile label="Games" value={s.games} sub={s.finished !== s.games ? `${s.games - s.finished} still going` : null} />
              <Tile label="Wins" value={`🏆 ${s.wins}`} sub={`${pct(s.wins, s.finished)} of finished games`} tone="gold" />
              <Tile label="Podiums" value={s.podiums} sub="Top 3 finishes" />
              <Tile label="Net Bucks" value={signed(s.net)} sub="Across finished games" tone={s.net > 0 ? 'up' : s.net < 0 ? 'down' : ''} />
              <Tile label="Best night" value={s.best_night ? signed(s.best_night.net) : '—'} sub={s.best_night?.room} />
              <Tile label="Tickets" value={`${s.tickets_won}-${s.tickets_lost}`} sub={`${pct(s.tickets_won, s.tickets_won + s.tickets_lost)} cashed · ${s.tickets} placed`} />
              <Tile label="Biggest payout" value={s.biggest_payout ? fmtBucks(s.biggest_payout) : '—'} />
              <Tile label="Longest hit" value={s.longest_hit > 0 ? fmtAm(s.longest_hit) : '—'} sub={s.parlays_hit ? `${s.parlays_hit} parlay${s.parlays_hit === 1 ? '' : 's'} hit` : null} />
              <Tile label="Quick Calls" value={`${s.calls_right}/${s.calls_total}`} sub={`${pct(s.calls_right, s.calls_total)} right · best streak ${s.best_streak}`} />
              <Tile label="Items thrown" value={s.items_used} sub={s.blue_shells ? `${s.blue_shells} Blue Shell${s.blue_shells === 1 ? '' : 's'}` : null} />
              <Tile label="Hits taken" value={s.hits_taken} sub="Items that landed on you" />
              <Tile label="Bucks wagered" value={fmtBucks(s.wagered)} />
            </dl>
          )}

          <section className="panel trophies" aria-labelledby="trophies-title">
            <h2 id="trophies-title">Trophy case</h2>
            {data.awards.length === 0 ? (
              <p className="muted">Awards are handed out when a game ends: Biggest Hit, Sharpshooter, Chaos Agent and more. Your first one goes here.</p>
            ) : (
              <>
                <ul className="trophy-row">
                  {Object.values(counts).map((a) => (
                    <li key={a.key} title={a.title}>
                      <span aria-hidden="true">{a.emoji}</span>
                      <b>{a.title}</b>
                      {a.n > 1 && <small>×{a.n}</small>}
                    </li>
                  ))}
                </ul>
                <ul className="trophy-list">
                  {data.awards.slice(0, 8).map((a, i) => (
                    <li key={i}>
                      <span aria-hidden="true">{a.emoji}</span>
                      <span>
                        <b>{a.title}</b> in <Link to={`/r/${a.code}`}>{a.room}</Link>
                        <small>{a.detail}</small>
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          {data.history.length > 0 && (
            <section className="panel history" aria-labelledby="history-title">
              <h2 id="history-title">Game history</h2>
              <ul className="mg-list">
                {data.history.map((g) => (
                  <li key={g.code} className={g.status === 'open' ? 'open' : 'done'}>
                    <img src={`/avatars/${g.avatar}-${g.won ? 'cheer' : 'idle'}.webp`} alt="" width="52" height="52" />
                    <span className="mg-main">
                      <b>{g.name}</b>
                      <small>
                        {day(g.created_at)} · {g.nickname}
                        {g.awards.length ? ` · ${g.awards.join(' ')}` : ''}
                      </small>
                    </span>
                    <span className="mg-when">
                      {g.status === 'open' ? '🟢 Live' : g.won ? '🏆 1st' : `${ordinal(g.rank)} of ${g.players}`}
                      <small className={g.net > 0 ? 'up' : g.net < 0 ? 'down' : ''}>{signed(g.net)}</small>
                    </span>
                    <Link className={`btn ${g.status === 'open' ? 'btn-go' : 'btn-ghost'}`} to={`/r/${g.code}`}>
                      {g.status === 'open' ? 'Rejoin' : 'Recap'}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
