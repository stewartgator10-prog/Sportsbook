import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { allSeats } from '../lib/api.js';
import { useAuth } from '../lib/account.jsx';
import { fmtBucks } from '../lib/format.js';

// "Your games": every room this device (or your account) has a seat in, with a Rejoin button.
// Guests: seats saved on this device. Logged in: the account's seats from every device.
async function loadLocal(skip) {
  const seats = allSeats();
  const codes = Object.keys(seats).filter((c) => !skip.has(c)).slice(0, 40);
  if (!codes.length) return [];
  const { data: rooms } = await supabase.from('bbc_rooms').select('id, code, name, status, created_at, ends_at, winner_player_id').in('code', codes);
  const ids = codes.map((c) => seats[c].playerId);
  const { data: players } = await supabase.from('bbc_players').select('id, room_id, nickname, avatar, bankroll, is_host').in('id', ids);
  const byId = Object.fromEntries((players || []).map((p) => [p.id, p]));
  return (rooms || [])
    .map((r) => {
      const p = byId[seats[r.code]?.playerId];
      if (!p || p.room_id !== r.id) return null;
      return {
        code: r.code, room_name: r.name, status: r.status, created_at: r.created_at, ends_at: r.ends_at,
        nickname: p.nickname, avatar: p.avatar, bankroll: p.bankroll, is_host: p.is_host, won: r.winner_player_id === p.id,
      };
    })
    .filter(Boolean);
}

function when(g) {
  if (g.status !== 'open') return g.won ? '🏆 You won' : 'Final';
  if (g.ends_at) {
    const left = new Date(g.ends_at).getTime() - Date.now();
    if (left <= 0) return '⏰ Last call';
    const mins = Math.ceil(left / 60_000), h = Math.floor(mins / 60), m = mins % 60;
    return `⏱ ${[h && `${h}h`, m && `${m}m`].filter(Boolean).join(' ')} left`;
  }
  return '🟢 Live';
}

export default function MyGames({ onLogin }) {
  const auth = useAuth();
  const [games, setGames] = useState(null);
  const [all, setAll] = useState(false);

  useEffect(() => {
    let alive = true;
    const acct = auth?.games || [];
    loadLocal(new Set(acct.map((g) => g.code))).then((local) => {
      if (!alive) return;
      const merged = [...acct, ...local].sort((a, b) => (b.status === 'open') - (a.status === 'open') || new Date(b.created_at) - new Date(a.created_at));
      setGames(merged);
    });
    return () => {
      alive = false;
    };
  }, [auth?.games, auth?.user?.id]);

  if (!games || (!games.length && !auth?.user)) return null;
  const shown = all ? games : games.slice(0, 4);
  return (
    <section className="panel my-games" aria-labelledby="my-games-title">
      <header className="mg-head">
        <h2 id="my-games-title">Your games</h2>
        {auth?.user ? (
          <Link className="link" to="/me">
            📊 Stats &amp; history
          </Link>
        ) : (
          <button type="button" className="link" onClick={onLogin}>
            Save them to an account
          </button>
        )}
      </header>
      {!games.length && <p className="muted">No games yet. Host one below or join with a code.</p>}
      <ul className="mg-list">
        {shown.map((g) => (
          <li key={g.code} className={g.status === 'open' ? 'open' : 'done'}>
            <img src={`/avatars/${g.avatar}-${g.won ? 'cheer' : 'idle'}.webp`} alt="" width="52" height="52" />
            <span className="mg-main">
              <b>{g.room_name}</b>
              <small>
                {g.nickname} · {fmtBucks(g.bankroll)} Bucks · <span className="mg-code">{g.code}</span>
              </small>
            </span>
            <span className="mg-when">{when(g)}</span>
            <Link className={`btn ${g.status === 'open' ? 'btn-go' : 'btn-ghost'}`} to={`/r/${g.code}`}>
              {g.status === 'open' ? 'Rejoin' : 'Recap'}
            </Link>
          </li>
        ))}
      </ul>
      {games.length > 4 && (
        <button type="button" className="link" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${games.length}`}
        </button>
      )}
      <p className="fine">
        {auth?.user ? 'Saved to your account: log in anywhere to get back in.' : 'Saved on this device. Create a free account to get back in from any phone or computer.'}
      </p>
    </section>
  );
}
