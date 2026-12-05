import { useState } from 'react';
import { decToAm, fmtAm, fmtBucks, hasSamePlayerPair, parlayDecimal, parlayKind, round2, amToDec } from '../lib/format.js';
import { plainLeg, whole } from '../lib/plain.js';
import { usePro } from '../hooks/usePro.js';

const CHIPS = [25, 50, 100, 250];

// The slip: singles or a parlay, stake chips, and a big "Place it" button.
export default function BetSlip({ legs, bankroll, frozen, onRemove, onClear, onPlace, busy, error, expanded, setExpanded, liveOpen = () => true, timeUp = false }) {
  const [stake, setStake] = useState('');
  const [pro] = usePro();
  const words = (l) => (pro ? l.label : plainLeg(l, l.sport_key));
  const [mode, setMode] = useState('parlay');
  const kind = parlayKind(legs);
  const sameGame = kind === 'SGP' || kind === 'SGP+';
  const parlayOk = legs.length > 1;
  const effective = legs.length === 1 ? 'single' : parlayOk ? mode : 'singles';
  // Live legs need their game's window to still be open when the ticket goes in.
  const closedLive = legs.filter((l) => l.live && l.type === 'game' && !liveOpen(l.game_id));
  const amt = Number(stake) || 0;
  // A parlay pays the American price it shows (the server locks in that same price).
  const dec = legs.length > 1 ? amToDec(decToAm(parlayDecimal(legs))) : parlayDecimal(legs);
  const total = effective === 'singles' ? amt * legs.length : amt;
  const toWin = effective === 'singles' ? legs.reduce((s, l) => s + amt * amToDec(l.price), 0) : amt * dec;
  const over = total > Number(bankroll);

  if (!legs.length) return null;

  if (!expanded) {
    return (
      <button type="button" className="slip-bar" onClick={() => setExpanded(true)}>
        <span className="slip-count">{legs.length}</span>
        <span>{legs.length === 1 ? words(legs[0]) : pro ? (mode === 'parlay' ? `${kind} ${fmtAm(decToAm(dec))}` : `${legs.length} singles`) : `${legs.length} picks`}</span>
        <span className="slip-go">{pro ? 'Review slip' : 'Finish my pick →'}</span>
      </button>
    );
  }

  return (
    <section className="slip" aria-label="Bet slip">
      <header className="slip-head">
        <h2>{pro ? 'Your slip' : legs.length === 1 ? 'Your pick' : 'Your picks'}</h2>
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
            {pro ? kind : 'One ticket'}
          </button>
          <button type="button" role="radio" aria-checked={effective === 'singles'} className={effective === 'singles' ? 'on' : ''} onClick={() => setMode('singles')}>
            {pro ? 'Singles' : 'Separate picks'}
          </button>
        </div>
      )}
      {!pro && legs.length > 1 && (
        <p className="hint">{effective === 'parlay' ? 'One ticket: every pick has to come true, and it pays a lot more.' : 'Separate picks: each one pays on its own.'}</p>
      )}
      {pro && sameGame && effective === 'parlay' && (
        <p className="hint">Same-game legs are priced together: linked picks (a team's moneyline and spread, or two props on the same player) pay as the riskier one.</p>
      )}
      {!pro && effective === 'parlay' && hasSamePlayerPair(legs) && (
        <p className="hint">Two picks on the same player count as one pick on this ticket: it pays like the harder of the two.</p>
      )}

      <ul className="slip-legs">
        {legs.map((l) => (
          <li key={l.key} className={closedLive.includes(l) ? 'leg-stale' : ''}>
            <span className="leg-main">
              <span className="leg-label">
                {l.live && l.type === 'game' && <span className="live-tag">LIVE</span>}
                {words(l)}
              </span>
              <span className="leg-event">{l.event_label}</span>
            </span>
            {pro && <b>{fmtAm(l.price)}</b>}
            <button type="button" className="icon-btn" onClick={() => onRemove(l.key)} aria-label={`Remove ${l.label}`}>
              ✕
            </button>
          </li>
        ))}
      </ul>

      <label className="stake">
        <span>{pro ? (effective === 'singles' ? 'Stake per bet' : 'Stake') : effective === 'singles' ? 'Bucks on each pick' : 'How many Bucks?'}</span>
        <input inputMode="decimal" value={stake} placeholder="Tap an amount" onChange={(e) => setStake(e.target.value.replace(/[^\d.]/g, ''))} aria-label="Stake in Bucks" />
      </label>
      <div className="chip-row">
        {CHIPS.map((c) => (
          <button type="button" key={c} className={`chip ${stake === String(c) ? 'on' : ''}`} onClick={() => setStake(String(c))}>
            {c}
          </button>
        ))}
        <button type="button" className="chip" onClick={() => setStake(String(Math.floor(Number(bankroll) / (effective === 'singles' ? legs.length : 1))))}>
          Max
        </button>
      </div>

      {!pro && amt > 0 && (
        <p className="slip-plain">
          Put in <b>{whole(total)}</b> Bucks → get <b className="pays">{whole(toWin)}</b> back if {effective === 'singles' ? 'they all hit' : legs.length > 1 ? 'every pick hits' : 'it happens'}.
        </p>
      )}
      {pro && (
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
      )}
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
        {timeUp ? '⏰ Time’s up' : frozen ? '🧊 You’re frozen' : over ? 'Not enough Bucks' : busy ? 'Placing…' : amt < 1 ? 'Pick an amount' : pro ? `Place ${effective === 'singles' ? `${legs.length} bets` : 'it'}` : `Lock it in${effective === 'singles' && legs.length > 1 ? ` (${legs.length})` : ''} 🎟️`}
      </button>
    </section>
  );
}
