import { useState } from 'react';
import { decToAm, fmtAm, fmtBucks, parlayDecimal, parlayKind, round2, amToDec } from '../lib/format.js';

const CHIPS = [25, 50, 100, 250];

// The slip: singles or a parlay, stake chips, and a big "Place it" button.
export default function BetSlip({ legs, bankroll, frozen, onRemove, onClear, onPlace, busy, error, expanded, setExpanded, liveOpen = () => true, timeUp = false }) {
  const [stake, setStake] = useState('50');
  const [mode, setMode] = useState('parlay');
  const kind = parlayKind(legs);
  const sameGame = kind === 'SGP' || kind === 'SGP+';
  const parlayOk = legs.length > 1;
  const effective = legs.length === 1 ? 'single' : parlayOk ? mode : 'singles';
  // Live legs need their game's window to still be open when the ticket goes in.
  const closedLive = legs.filter((l) => l.live && l.type === 'game' && !liveOpen(l.game_id));
  const amt = Number(stake) || 0;
  const dec = parlayDecimal(legs);
  const total = effective === 'singles' ? amt * legs.length : amt;
  const toWin = effective === 'singles' ? legs.reduce((s, l) => s + amt * amToDec(l.price), 0) : amt * dec;
  const over = total > Number(bankroll);

  if (!legs.length) return null;

  if (!expanded) {
    return (
      <button type="button" className="slip-bar" onClick={() => setExpanded(true)}>
        <span className="slip-count">{legs.length}</span>
        <span>{legs.length === 1 ? legs[0].label : mode === 'parlay' ? `${kind} ${fmtAm(decToAm(dec))}` : `${legs.length} singles`}</span>
        <span className="slip-go">Review slip</span>
      </button>
    );
  }

  return (
    <section className="slip" aria-label="Bet slip">
      <header className="slip-head">
        <h2>Your slip</h2>
        <button type="button" className="link" onClick={onClear}>
          Clear
        </button>
        <button type="button" className="icon-btn" onClick={() => setExpanded(false)} aria-label="Minimize slip">
          ▾
        </button>
      </header>

      {legs.length > 1 && (
        <div className="seg" role="radiogroup" aria-label="Bet type">
          <button type="button" role="radio" aria-checked={effective === 'parlay'} className={effective === 'parlay' ? 'on' : ''} disabled={!parlayOk} onClick={() => setMode('parlay')}>
            {kind}
          </button>
          <button type="button" role="radio" aria-checked={effective === 'singles'} className={effective === 'singles' ? 'on' : ''} onClick={() => setMode('singles')}>
            Singles
          </button>
        </div>
      )}
      {sameGame && effective === 'parlay' && (
        <p className="hint">Same-game legs are priced together: linked picks (like a team's moneyline and spread) pay as one.</p>
      )}

      <ul className="slip-legs">
        {legs.map((l) => (
          <li key={l.key} className={closedLive.includes(l) ? 'leg-stale' : ''}>
            <span className="leg-main">
              <span className="leg-label">
                {l.live && l.type === 'game' && <span className="live-tag">LIVE</span>}
                {l.label}
              </span>
              <span className="leg-event">{l.event_label}</span>
            </span>
            <b>{fmtAm(l.price)}</b>
            <button type="button" className="icon-btn" onClick={() => onRemove(l.key)} aria-label={`Remove ${l.label}`}>
              ✕
            </button>
          </li>
        ))}
      </ul>

      <label className="stake">
        <span>{effective === 'singles' ? 'Stake per bet' : 'Stake'}</span>
        <input inputMode="decimal" value={stake} onChange={(e) => setStake(e.target.value.replace(/[^\d.]/g, ''))} aria-label="Stake in Bucks" />
      </label>
      <div className="chip-row">
        {CHIPS.map((c) => (
          <button type="button" key={c} className="chip" onClick={() => setStake(String(c))}>
            {c}
          </button>
        ))}
        <button type="button" className="chip" onClick={() => setStake(String(Math.floor(Number(bankroll) / (effective === 'singles' ? legs.length : 1))))}>
          All in
        </button>
      </div>

      <dl className="slip-sum">
        <div>
          <dt>Risk</dt>
          <dd>{fmtBucks(round2(total))}</dd>
        </div>
        <div>
          <dt>Pays</dt>
          <dd className="pays">{fmtBucks(round2(toWin))}</dd>
        </div>
      </dl>
      {amt >= 25 && <p className="hint">Tickets of 25+ have a shot at an item box 🎁</p>}
      {closedLive.length > 0 && (
        <p className="error">The live window closed for {closedLive.length === 1 ? closedLive[0].label : `${closedLive.length} legs`}. Go live again or remove {closedLive.length === 1 ? 'it' : 'them'}.</p>
      )}
      {error && <p className="error">{error}</p>}
      <button
        type="button"
        className="btn btn-go big"
        disabled={busy || frozen || timeUp || amt < 1 || over || closedLive.length > 0}
        onClick={() => onPlace({ mode: effective, stake: amt })}
      >
        {timeUp ? '⏰ Time’s up' : frozen ? '🧊 You’re frozen' : over ? 'Not enough Bucks' : busy ? 'Placing…' : `Place ${effective === 'singles' ? `${legs.length} bets` : 'it'}`}
      </button>
    </section>
  );
}
