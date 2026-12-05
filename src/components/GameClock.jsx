import { useEffect, useRef } from 'react';
import { api } from '../lib/api.js';
import { nick } from '../lib/plain.js';

const hms = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
};

export function timeUp(room, now = Date.now()) {
  return !!room?.ends_at && new Date(room.ends_at).getTime() <= now;
}

// The strip under the room bar: how long is left, or last call once the clock runs out.
// Any phone in the room nudges the server when time is up so the winner is crowned promptly.
export default function GameClock({ room, games, now, pendingTickets }) {
  const ends = room?.ends_at ? new Date(room.ends_at).getTime() : null;
  const over = ends !== null && ends <= now;
  const endGame = room?.end_game_id ? games[room.end_game_id] : null;

  const last = useRef(0);
  useEffect(() => {
    if (!room || room.status !== 'open') return;
    const due = over || (room.end_game_id && !room.ends_at && (endGame?.completed || endGame?.live_state === 'post'));
    if (!due) return;
    if (Date.now() - last.current < 20_000) return; // at most every 20 s per phone
    last.current = Date.now();
    api.checkRoomEnd(room.id).catch(() => {});
  }, [room, over, endGame, now, pendingTickets]);

  if (!room || room.status !== 'open') return null;
  if (over) {
    return (
      <div className="game-clock last-call" role="status">
        <span>⏰ <b>Time&apos;s up!</b> Betting is closed.</span>
        <span className="gc-sub">
          {pendingTickets > 0
            ? `${pendingTickets} open ticket${pendingTickets === 1 ? '' : 's'} still riding. Winner crowned when they settle.`
            : 'Crowning the winner…'}
        </span>
      </div>
    );
  }
  if (ends !== null) {
    const left = ends - now;
    return (
      <div className={`game-clock ${left < 10 * 60_000 ? 'hot' : ''}`} role="timer" aria-label={`${hms(left)} left in the game`}>
        <span>⏱ <b className="gc-time">{hms(left)}</b> left</span>
        <span className="gc-sub">{left < 10 * 60_000 ? 'Final minutes! Get your last picks in.' : 'Most Bucks at the final whistle wins'}</span>
      </div>
    );
  }
  if (room.end_game_id) {
    return (
      <div className="game-clock" role="status">
        <span>🏁 Ends when <b>{endGame ? `${nick(endGame.away_team, endGame.sport_key)} @ ${nick(endGame.home_team, endGame.sport_key)}` : 'the featured game'}</b> goes final</span>
        {endGame?.live_detail && <span className="gc-sub">{endGame.live_detail}</span>}
      </div>
    );
  }
  return null;
}
