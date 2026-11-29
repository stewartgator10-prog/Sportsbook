import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import QRCode from 'qrcode';
import { useRoom } from '../hooks/useRoom.js';
import { usePresence } from '../hooks/usePresence.js';
import { useMoods } from '../hooks/useMoods.js';
import { useNow } from '../hooks/useNow.js';
import { useGames } from '../hooks/useGames.js';
import Track from '../components/Track.jsx';
import Feed from '../components/Feed.jsx';
import Podium from '../components/Podium.jsx';
import PopOutOverlay from '../components/PopOutOverlay.jsx';
import { LiveOverlay } from '../components/Overlay.jsx';

// Big-screen view for the TV at the party: join code, the race, live Quick Call, feed.
export default function TV() {
  const { code } = useParams();
  const r = useRoom(code);
  const now = useNow(1000);
  const online = usePresence(r.room?.id, null);
  const { moods, projectiles, clearShot } = useMoods(r.events);
  const [qr, setQr] = useState(null);
  const link = `${window.location.origin}/r/${code.toUpperCase()}`;
  useEffect(() => {
    QRCode.toDataURL(link, { margin: 1, width: 360, color: { dark: '#20123A', light: '#FFFFFF' } }).then(setQr).catch(() => {});
  }, [link]);

  const legsByBet = useMemo(() => {
    const m = {};
    for (const l of Object.values(r.legs)) (m[l.bet_id] ||= []).push(l);
    return m;
  }, [r.legs]);
  const ticketGameIds = useMemo(() => Object.values(r.legs).map((l) => l.game_id).filter(Boolean), [r.legs]);
  const { games } = useGames(r.room?.sports, ticketGameIds);

  if (r.status !== 'ready') return <main className="center-page tv"><div className="loader" /></main>;
  const players = Object.values(r.players);
  const call = Object.values(r.calls).filter((c) => c.status === 'open').sort((a, b) => new Date(b.created_at) - new Date(a.created_at))[0];
  const tally = {};
  if (call) for (const a of Object.values(r.answers)) if (a.call_id === call.id) tally[a.option] = (tally[a.option] || 0) + 1;
  const left = call ? Math.max(0, Math.ceil((new Date(call.closes_at).getTime() - now) / 1000)) : 0;

  return (
    <div className="tv">
      <aside className="tv-side">
        <h1 className="wordmark">Bad Beat Club</h1>
        <p className="tv-room">{r.room.name}</p>
        {qr && <img className="tv-qr" src={qr} alt={`QR code to join room ${r.room.code}`} />}
        <p className="tv-join">
          Join with code <b>{r.room.code}</b>
        </p>
        <section className="tv-overlay-tools" aria-label="Watch with the game">
          <h2>Watching the game on this screen?</h2>
          <PopOutOverlay
            render={(win, layout) => (
              <LiveOverlay win={win} room={r.room} players={r.players} online={online} events={r.events} layout={layout} />
            )}
          />
          <a className="link" href={`/r/${r.room.code}/rail`}>
            Open the split-screen rail
          </a>
        </section>
        {call && (
          <section className="tv-call">
            <p className="qc-tag">⚡ Quick Call {left > 0 ? `${left}s` : 'locked'}</p>
            <h2>{call.question}</h2>
            <ul>
              {call.options.map((o) => (
                <li key={o.key}>
                  <span>{o.label}</span>
                  <b>{tally[o.key] || 0}</b>
                </li>
              ))}
            </ul>
          </section>
        )}
      </aside>
      <main className="tv-main">
        {r.room.status === 'closed' ? (
          <Podium players={players} room={r.room} />
        ) : (
          <Track players={players} room={r.room} online={online} moods={moods} projectiles={projectiles} clearShot={clearShot} big />
        )}
        <Feed events={r.events} bets={r.bets} legsByBet={legsByBet} players={r.players} reactionsByBet={{}} games={games} limit={8} />
      </main>
    </div>
  );
}
