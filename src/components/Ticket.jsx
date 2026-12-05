import { useEffect, useRef, useState } from 'react';
import { fmtAm, fmtBucks, parlayKind, REACTIONS } from '../lib/format.js';
import { characterOf } from '../lib/characters.js';
import { potentialPayout } from './ticket-math.js';
import { nick, plainLeg } from '../lib/plain.js';
import { usePro } from '../hooks/usePro.js';

// "Carolina Panthers @ Tampa Bay Buccaneers" → "Panthers @ Buccaneers"
export const shortEvent = (label, sportKey = '') => {
  const parts = String(label || '').split(' @ ');
  return parts.length === 2 ? parts.map((t) => nick(t, sportKey)).join(' @ ') : label;
};

const STAMP = { won: 'CASHED', lost: 'LOST', push: 'PUSH', void: 'VOID' };

// "0-6, 2:00 - 2nd" on "Saints @ Bengals" → "Saints 0, Bengals 6 · 2:00 - 2nd"
export function liveNote(note, eventLabel, sportKey = '') {
  const m = /^(\d+)-(\d+),\s*(.*)$/.exec(note || '');
  const [away, home] = String(eventLabel || '').split(' @ ').map((t) => nick(t, sportKey));
  if (!m || !away || !home) return note;
  return `${away} ${m[1]}, ${home} ${m[2]} · ${m[3]}`;
}
const LEG_MARK = { won: '✓', lost: '✗', push: '–', void: '–', pending: '' };

// A paper bet ticket. Settles with a rubber stamp; friends can react to it.
export default function Ticket({ bet, legs, owner, players, reactions = [], meId, onReact, games = {}, compact = false }) {
  const prev = useRef(bet.status);
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    if (prev.current === 'pending' && bet.status !== 'pending') {
      setFresh(true);
      const t = setTimeout(() => setFresh(false), 1200);
      prev.current = bet.status;
      return () => clearTimeout(t);
    }
    prev.current = bet.status;
    return undefined;
  }, [bet.status]);

  const [pro] = usePro();
  const parlay = legs.length > 1;
  const kind = parlayKind(legs.map((l) => ({ gameKey: l.market === 'prop' ? `m:${l.market_id}` : l.game_id || l.id })));
  const anyLive = legs.some((l) => l.live);
  const stamp = bet.bad_beat ? 'BAD BEAT' : STAMP[bet.status];
  const jinxer = bet.jinxed_by ? players[bet.jinxed_by] : null;
  const counts = {};
  const mine = new Set();
  for (const r of reactions) {
    counts[r.emoji] = (counts[r.emoji] || 0) + 1;
    if (r.player_id === meId) mine.add(r.emoji);
  }

  return (
    <article className={`ticket status-${bet.status} ${bet.bad_beat ? 'badbeat' : ''} ${compact ? 'compact' : ''}`}>
      <header className="ticket-head">
        <span className="ticket-owner">
          <img src={`/avatars/${characterOf(owner?.avatar).key}-idle.webp`} alt="" width="22" height="22" />
          {owner?.nickname || 'Someone'}
        </span>
        <span className="ticket-kind">
          {anyLive && <span className="live-tag">LIVE</span>}
          {pro ? (parlay ? `${legs.length}-leg ${kind === 'Parlay' ? 'parlay' : kind}` : 'Single') : parlay ? `${legs.length} picks, one ticket` : '1 pick'}
        </span>
      </header>
      <ul className="ticket-legs">
        {legs.map((l) => {
          const g = l.game_id ? games[l.game_id] : null;
          const live = g && g.home_score !== null && g.home_score !== undefined;
          const sk = g?.sport_key || '';
          return (
            <li key={l.id} className={`leg leg-${l.status}`}>
              <span className="leg-main">
                <span className="leg-label">{pro ? l.label : plainLeg(l, sk)}</span>
                <span className="leg-event">
                  {pro ? l.event_label : shortEvent(l.event_label, sk)}
                  {live && (
                    <b className="leg-score">
                      {' '}
                      {g.away_score}–{g.home_score}
                      {g.completed ? ' F' : g.live_detail ? ` ${g.live_detail}` : ' live'}
                    </b>
                  )}
                </span>
                {l.live && l.live_note && l.status !== 'void' && <span className="leg-live">🔴 Bet live at {liveNote(l.live_note, l.event_label, games[l.game_id]?.sport_key)}</span>}
                {l.void_reason && <span className="leg-void">📉 Line moved: {l.void_reason} before this went in. Leg voided.</span>}
              </span>
              {pro && <span className="leg-odds">{fmtAm(l.american_odds)}</span>}
              <span className="leg-mark" aria-label={l.status}>
                {LEG_MARK[l.status]}
              </span>
            </li>
          );
        })}
      </ul>
      {(bet.boosted || bet.mulligan || jinxer) && (
        <div className="ticket-mods">
          {bet.boosted && <span className={`mod mod-boost ${bet.boost_golden ? 'mod-gold' : ''}`}>{bet.boost_golden ? '🌟 Golden Boost +100%' : '🍄 Boosted +50%'}</span>}
          {bet.mulligan && <span className={`mod mod-mulligan ${bet.mulligan_golden ? 'mod-gold' : ''}`}>{bet.mulligan_golden ? '🌟 Golden Mulligan, full refund' : '☂️ Mulligan'}</span>}
          {jinxer && (
            <span className={`mod mod-jinx ${bet.jinx_golden ? 'mod-gold' : ''}`}>
              {bet.jinx_golden ? '🌟 Golden Jinx (50%)' : '🍌 Jinxed'} by {jinxer.nickname}
            </span>
          )}
        </div>
      )}
      <footer className="ticket-foot">
        <span>
          {pro ? 'Risk' : 'Put in'} <b>{pro ? fmtBucks(bet.stake) : Math.round(bet.stake)}</b>
        </span>
        {parlay && pro && <span className="ticket-odds">{fmtAm(bet.american_odds)}</span>}
        <span>
          {bet.status === 'pending' ? (pro ? 'Pays' : 'Could win') : bet.status === 'won' ? 'Won' : 'Got back'}{' '}
          <b>{pro ? fmtBucks(bet.status === 'pending' ? potentialPayout(bet) : bet.payout) : Math.round(bet.status === 'pending' ? potentialPayout(bet) : bet.payout || 0)}</b>
        </span>
      </footer>
      {stamp && (
        <span className={`stamp stamp-${bet.bad_beat ? 'badbeat' : bet.status} ${fresh ? 'stamp-new' : ''}`} aria-hidden="true">
          {stamp}
        </span>
      )}
      {onReact && (
        <div className="reactions">
          {REACTIONS.map((e) => (
            <button
              key={e}
              type="button"
              className={`react ${mine.has(e) ? 'on' : ''} ${counts[e] ? 'has' : ''}`}
              onClick={() => onReact(bet.id, e)}
              aria-label={`React ${e}`}
              aria-pressed={mine.has(e)}
            >
              {e}
              {counts[e] ? <span>{counts[e]}</span> : null}
            </button>
          ))}
        </div>
      )}
    </article>
  );
}
