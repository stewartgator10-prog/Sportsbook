import Avatar from './Avatar.jsx';
import { useMoods } from '../hooks/useMoods.js';
import { useHighlights } from '../hooks/useHighlights.js';
import { fmtBucks } from '../lib/format.js';

const ORD = ['1st', '2nd', '3rd'];
const ord = (n) => ORD[n] || `${n + 1}th`;

function Banner({ hl, players }) {
  const from = hl.from ? players[hl.from] : null;
  const to = hl.to ? players[hl.to] : null;
  return (
    <div key={hl.id} className={`ov-banner ov-${hl.kind} ${hl.item ? `ov-item-${hl.item}` : ''} ${hl.golden ? 'ov-golden' : ''}`} role="status" aria-live="polite">
      <div className="ov-actors" aria-hidden="true">
        {from && <Avatar avatar={from.avatar} size={84} react={{ mood: hl.kind === 'block' ? 'ouch' : 'cheer' }} />}
        <span className="ov-emoji">{hl.emoji}</span>
        {to && <Avatar avatar={to.avatar} size={84} shielded={hl.kind === 'block'} react={{ mood: hl.kind === 'block' ? 'cheer' : 'ouch' }} />}
      </div>
      <p className="ov-text">{hl.text}</p>
    </div>
  );
}

// Overlay with its own reactions and banner queue, timed on `win` (the pop-out window).
export function LiveOverlay({ win, room, players, online, events, layout }) {
  const { moods } = useMoods(events, win);
  const highlight = useHighlights(events, win);
  return <Overlay room={room} players={players} online={online} moods={moods} highlight={highlight} layout={layout} />;
}

// The TV overlay: a slim standings strip (or a tall rail), taken over by a banner
// whenever something big happens. Display only: no buttons, nothing to tap.
export default function Overlay({ room, players, online, moods, highlight, layout = 'strip' }) {
  const list = Object.values(players).sort((a, b) => b.bankroll - a.bankroll || new Date(a.created_at) - new Date(b.created_at));
  const now = Date.now();
  return (
    <div className={`overlay ov-${layout}`}>
      <header className="ov-brand">
        <span className="wordmark small">Bad Beat Club</span>
        <span className="ov-code">
          Join <b>{room.code}</b>
        </span>
      </header>
      <ol className="ov-standings" aria-label="Standings">
        {list.map((p, i) => {
          const delta = Number(p.bankroll) - Number(room.starting_bank);
          return (
            <li key={p.id} className={`ov-player rank-row-${i}`}>
              <span className={`rank rank-${i}`}>{ord(i)}</span>
              <Avatar
                avatar={p.avatar}
                size={layout === 'rail' ? 72 : 54}
                asleep={!p.is_bot && !online.has(p.id)}
                frozen={p.frozen_until && new Date(p.frozen_until).getTime() > now}
                shielded={p.shielded}
                shieldCharges={p.shield_charges}
                onFire={p.streak >= 3}
                react={moods[p.id]}
              />
              <span className="ov-who">
                <span className="ov-name">{p.nickname}</span>
                <span className="ov-bank">
                  {fmtBucks(p.bankroll)}
                  <small className={delta >= 0 ? 'up' : 'down'}>
                    {delta >= 0 ? ' +' : ' −'}
                    {fmtBucks(Math.abs(delta))}
                  </small>
                </span>
              </span>
            </li>
          );
        })}
      </ol>
      {highlight && <Banner hl={highlight} players={players} />}
    </div>
  );
}
