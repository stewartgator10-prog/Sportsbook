import Avatar from './Avatar.jsx';
import { fmtBucks } from '../lib/format.js';

export default function Podium({ players, room }) {
  const ranked = [...players].sort((a, b) => b.bankroll - a.bankroll || new Date(a.created_at) - new Date(b.created_at));
  const [first, second, third] = ranked;
  const last = ranked.length > 3 ? ranked[ranked.length - 1] : null;
  const step = (p, place, height) =>
    p && (
      <div className={`podium-step place-${place}`} style={{ '--h': `${height}px` }}>
        <Avatar avatar={p.avatar} size={place === 1 ? 132 : 96} react={{ mood: place === 1 ? 'cheer' : 'idle' }} />
        <span className="podium-name">{p.nickname}</span>
        <span className="podium-bank">{fmtBucks(p.bankroll)}</span>
        <span className="podium-block">{place}</span>
      </div>
    );
  return (
    <section className="podium" aria-label="Final standings">
      <h2 className="podium-title">{first ? `${first.nickname} takes ${room.name}` : 'Book closed'}</h2>
      <div className="podium-steps">
        {step(second, 2, 90)}
        {step(first, 1, 130)}
        {step(third, 3, 64)}
      </div>
      {last && (
        <p className="podium-last">
          <Avatar avatar={last.avatar} size={48} react={{ mood: 'ouch' }} /> {last.nickname} finished last with {fmtBucks(last.bankroll)}. Rematch?
        </p>
      )}
    </section>
  );
}
