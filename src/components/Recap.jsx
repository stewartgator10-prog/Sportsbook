import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { fmtBucks } from '../lib/format.js';
import { useAuth } from '../lib/account.jsx';
import { useToast } from './Toasts.jsx';

const signed = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmtBucks(Math.abs(n))}`;
const duration = (m) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`);

// The game recap shown once a room has closed: awards, final standings, and the night in numbers.
// Built by the database when the room closed (bbc_room_summaries).
export default function Recap({ roomId, meId }) {
  const auth = useAuth();
  const toast = useToast();
  const [summary, setSummary] = useState(null);
  const [all, setAll] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = () =>
      supabase
        .from('bbc_room_summaries')
        .select('summary')
        .eq('room_id', roomId)
        .maybeSingle()
        .then(({ data }) => alive && data && setSummary(data.summary));
    load();
    // the recap is written a moment after the room closes; pick it up live
    const ch = supabase
      .channel(`bbc-recap-${roomId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bbc_room_summaries', filter: `room_id=eq.${roomId}` }, (p) => p.new?.summary && setSummary(p.new.summary))
      .subscribe();
    return () => {
      alive = false;
      supabase.removeChannel(ch);
    };
  }, [roomId]);

  if (!summary) return null;
  const { room, standings, awards, totals } = summary;
  const shown = all ? standings : standings.slice(0, 6);
  const mineAwards = awards.filter((a) => a.player_id === meId).length;

  const share = async () => {
    const url = `${window.location.origin}/r/${room.code}`;
    const winner = standings[0];
    const text = `${winner?.nickname} took ${room.name} on Bad Beat Club with ${fmtBucks(winner?.bankroll)} Bucks 🏆`;
    try {
      if (navigator.share) await navigator.share({ title: `${room.name} recap`, text, url });
      else {
        await navigator.clipboard.writeText(`${text} ${url}`);
        toast('Recap link copied', 'good');
      }
    } catch {
      /* closed the share sheet */
    }
  };

  return (
    <section className="recap" aria-labelledby="recap-title">
      <header className="recap-head">
        <h2 id="recap-title">Game recap</h2>
        <p className="muted">
          {room.name} · {duration(room.minutes)} · {room.players} players
          {mineAwards > 0 && <b className="recap-mine"> · You won {mineAwards} award{mineAwards === 1 ? '' : 's'} 🎉</b>}
        </p>
      </header>

      {awards.length > 0 && (
        <ul className="awards">
          {awards.map((a) => (
            <li key={a.key} className={a.player_id === meId ? 'mine' : ''}>
              <span className="aw-emoji" aria-hidden="true">
                {a.emoji}
              </span>
              <img src={`/avatars/${a.avatar}-cheer.webp`} alt="" width="56" height="56" />
              <span className="aw-text">
                <small>{a.title}</small>
                <b>{a.player_id === meId ? `${a.nickname} (you)` : a.nickname}</b>
                <span>{a.detail}</span>
              </span>
            </li>
          ))}
        </ul>
      )}

      <h3 className="recap-sub">Final standings</h3>
      <ol className="standings">
        {shown.map((p) => (
          <li key={p.player_id} className={p.player_id === meId ? 'mine' : ''}>
            <span className="st-rank">{p.rank === 1 ? '🏆' : p.rank}</span>
            <img src={`/avatars/${p.avatar}-${p.rank === 1 ? 'cheer' : p.net < 0 ? 'ouch' : 'idle'}.webp`} alt="" width="40" height="40" />
            <span className="st-name">
              {p.nickname}
              {p.player_id === meId ? ' (you)' : ''}
              {p.is_bot ? ' 🤖' : ''}
              <small>
                {p.won}-{p.lost} tickets{p.calls_total ? ` · ${p.calls_right}/${p.calls_total} calls` : ''}
              </small>
            </span>
            <span className="st-bank">
              {fmtBucks(p.bankroll)}
              <small className={p.net > 0 ? 'up' : p.net < 0 ? 'down' : ''}>{signed(p.net)}</small>
            </span>
          </li>
        ))}
      </ol>
      {standings.length > 6 && (
        <button type="button" className="link" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${standings.length}`}
        </button>
      )}

      <h3 className="recap-sub">The night in numbers</h3>
      <dl className="totals">
        <div><dt>Tickets</dt><dd>{totals.tickets}</dd></div>
        <div><dt>Bucks wagered</dt><dd>{fmtBucks(totals.wagered)}</dd></div>
        <div><dt>Parlays hit</dt><dd>{totals.parlays_hit}</dd></div>
        <div><dt>Items thrown</dt><dd>{totals.items_used}</dd></div>
        <div><dt>Blue Shells</dt><dd>{totals.blue_shells}</dd></div>
        <div><dt>Quick Calls</dt><dd>{totals.calls}</dd></div>
        <div><dt>Live windows</dt><dd>{totals.live_windows}</dd></div>
        <div><dt>Trash talk</dt><dd>{totals.chats}</dd></div>
      </dl>

      <div className="recap-actions">
        <button type="button" className="btn btn-go" onClick={share}>
          📣 Share the recap
        </button>
        {auth?.user ? (
          <Link className="btn btn-ghost" to="/me">
            📊 Your stats
          </Link>
        ) : (
          <Link className="btn btn-ghost" to="/me">
            📊 Track your stats
          </Link>
        )}
      </div>
    </section>
  );
}
