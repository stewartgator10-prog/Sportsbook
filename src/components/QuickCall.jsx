import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { useToast } from './Toasts.jsx';
import { nick } from '../lib/plain.js';

export const KIND = {
  snap: { icon: '⚡', name: 'Snap call', waiting: 'Waiting for the snap…' },
  drive: { icon: '🏈', name: 'Drive call', waiting: 'Settles when the drive ends.' },
  recap: { icon: '🧠', name: 'Recap', waiting: 'Revealing the answer…' },
  stat: { icon: '📊', name: 'Stat line', waiting: 'Settles at the final whistle.' },
  custom: { icon: '⚡', name: 'Quick Call', waiting: 'Waiting on the host to call it…' },
};

// The fast loop. The most urgent open call takes the bottom of the screen with a
// countdown; once it closes it shows what it's waiting on, then flashes right or wrong.
export default function QuickCall({ seat, me, calls, answers, now, frozen, games = {} }) {
  const toast = useToast();
  const call = useMemo(() => {
    const open = Object.values(calls).filter((c) => c.status === 'open' && c.closes_at);
    const answerable = open.filter((c) => new Date(c.closes_at).getTime() > now).sort((a, b) => new Date(a.closes_at) - new Date(b.closes_at));
    // Closed calls stay in the dock while they settle, except stat lines (those ride to the final).
    const waiting = open
      .filter((c) => c.kind !== 'stat' && new Date(c.closes_at).getTime() <= now && now - new Date(c.closes_at).getTime() < 4 * 60_000)
      .sort((a, b) => new Date(b.closes_at) - new Date(a.closes_at));
    return answerable[0] || waiting[0] || null;
  }, [calls, now]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [minimized, setMinimized] = useState({}); // callId -> true

  // Flash result for calls I answered when they resolve.
  const prevStatus = useRef({});
  useEffect(() => {
    for (const c of Object.values(calls)) {
      const before = prevStatus.current[c.id];
      if (before === 'open' && c.status === 'resolved' && me) {
        const mine = answers[`${c.id}:${me.id}`];
        const label = c.options.find((o) => o.key === c.correct_option)?.label;
        if (mine) setResult({ id: c.id, right: mine.option === c.correct_option, label });
      }
      prevStatus.current[c.id] = c.status;
    }
  }, [calls, answers, me]);
  useEffect(() => {
    if (!result) return undefined;
    const t = setTimeout(() => setResult(null), 3200);
    return () => clearTimeout(t);
  }, [result]);

  const tally = {};
  let total = 0;
  if (call) {
    for (const a of Object.values(answers)) {
      if (a.call_id === call.id) {
        tally[a.option] = (tally[a.option] || 0) + 1;
        total++;
      }
    }
  }

  return (
    <>
      {result && (
        <div className={`call-result ${result.right ? 'right' : 'wrong'}`} role="status">
          <span className="call-result-big">{result.right ? 'Called it!' : 'Nope.'}</span>
          <span>{result.right ? `It was ${result.label}. Item box incoming 🎁` : `It was ${result.label}.`}</span>
        </div>
      )}
      {call && (() => {
        const left = Math.max(0, Math.ceil((new Date(call.closes_at).getTime() - now) / 1000));
        const totalSecs = Math.max(1, (new Date(call.closes_at).getTime() - new Date(call.created_at).getTime()) / 1000);
        const mine = me ? answers[`${call.id}:${me.id}`] : null;
        const lockedOut = left === 0;
        const kind = KIND[call.kind] || KIND.custom;
        const game = call.game_id ? games[call.game_id] : null;
        const clock = left >= 60 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : `${left}s`;
        const pick = async (opt) => {
          if (!seat || lockedOut) return;
          setBusy(true);
          try {
            await api.answerCall(seat, call.id, opt);
            // Answered: tuck the card away so the game stays visible.
            setTimeout(() => setMinimized((m) => ({ ...m, [call.id]: true })), 900);
          } catch (e) {
            toast(e.message, 'error');
          } finally {
            setBusy(false);
          }
        };
        if (minimized[call.id] ?? !!mine) {
          const myLabel = mine && call.options.find((o) => o.key === mine.option)?.label;
          return (
            <button type="button" className="qc-bar" onClick={() => setMinimized((m) => ({ ...m, [call.id]: false }))} aria-label="Open Quick Call">
              <span className="qc-bar-icon" aria-hidden="true">{kind.icon}</span>
              <span className="qc-bar-q">
                <span className="qc-bar-text">{call.question}</span>
                <small>
                  {game ? `${nick(game.away_team, game.sport_key)} @ ${nick(game.home_team, game.sport_key)}. ` : ''}
                  {myLabel ? `You: ${myLabel}` : lockedOut ? 'Locked' : 'Tap to answer'}
                  {lockedOut && myLabel ? `. ${kind.waiting}` : ''}
                </small>
              </span>
              <span className="qc-timer" style={{ '--p': lockedOut ? 0 : left / totalSecs }}>
                {lockedOut ? '⏳' : clock}
              </span>
            </button>
          );
        }
        return (
          <section className={`quick-call ${mine ? 'answered' : ''} ${lockedOut ? 'locked' : ''}`} aria-label="Quick Call" aria-live="polite">
            <header>
              <span className="qc-tag">
                {kind.icon} {kind.name}
                {game && (
                  <small className="qc-game">
                    {nick(game.away_team, game.sport_key)} @ {nick(game.home_team, game.sport_key)}
                    {game.live_detail ? `, ${game.live_detail}` : ''}
                  </small>
                )}
              </span>
              <span className="qc-timer" style={{ '--p': lockedOut ? 0 : left / totalSecs }}>
                {lockedOut ? 'Locked' : clock}
              </span>
              <button type="button" className="qc-min" onClick={() => setMinimized((m) => ({ ...m, [call.id]: true }))} aria-label="Minimize Quick Call">
                ▾
              </button>
            </header>
            <h2 className="qc-q">{call.question}</h2>
            <div className="qc-opts">
              {call.options.map((o) => (
                <button
                  key={o.key}
                  type="button"
                  className={`qc-opt ${mine?.option === o.key ? 'on' : ''}`}
                  disabled={busy || lockedOut || frozen || !seat}
                  onClick={() => pick(o.key)}
                  aria-pressed={mine?.option === o.key}
                >
                  <span>{o.label}</span>
                  {total > 0 && <small>{tally[o.key] || 0}</small>}
                </button>
              ))}
            </div>
            <p className="qc-foot">
              {frozen
                ? '🧊 Frozen. You can’t answer this one.'
                : lockedOut
                  ? kind.waiting
                  : mine
                    ? 'Locked in. You can switch until time runs out.'
                    : 'Free to play. Call it right for an item box.'}
            </p>
          </section>
        );
      })()}
    </>
  );
}
