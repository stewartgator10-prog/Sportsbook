import { createPortal } from 'react-dom';

// "What do the numbers mean?": the betting words, translated, with football examples.
export default function Explainer({ open, onClose, onReplay = null }) {
  if (!open) return null;
  return createPortal(
    <div className="tut-backdrop" role="dialog" aria-modal="true" aria-labelledby="explain-title" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="tut-card explain-card">
        <button type="button" className="tut-skip link" onClick={onClose}>
          Close
        </button>
        <h2 id="explain-title">How picks work</h2>
        <dl className="explain">
          <dt>🏆 Who wins?</dt>
          <dd>Tap the team you think wins. That&apos;s it. If they win, you get Bucks back.</dd>
          <dt>💰 “10 → 26”</dt>
          <dd>Put in 10 Bucks, get 26 back if you&apos;re right. Underdogs pay more, favorites pay less, so a long shot can jump you up the race.</dd>
          <dt>📏 Win by how much?</dt>
          <dd>
            “Bucs win by 4+” only counts if they win by 4 or more. “Panthers win, or lose by 3 or less” also counts if the Panthers keep it close. Bettors call this the <i>spread</i>{' '}
            (Bucs −3.5 / Panthers +3.5).
          </dd>
          <dt>🔥 High or low scoring?</dt>
          <dd>Guess whether both teams together score more or less than a number: “44+ total points”. Bettors call it the <i>total</i>, or over/under (O 43.5 / U 43.5).</dd>
          <dt>🏈 Who scores tonight?</dt>
          <dd>Pick a player to score a touchdown, or to have a big night (“Mayfield throws 2+ TDs”).</dd>
          <dt>🎟️ Combining picks</dt>
          <dd>Add a few picks to one ticket for a bigger payout. Every pick on it has to come true. Bettors call it a <i>parlay</i>.</dd>
          <dt>🔢 The small numbers (+158, −110)</dt>
          <dd>The same odds a sportsbook would show. +158 means 100 wins 158. −110 means you put in 110 to win 100. Switch to “Pro odds” to see the classic grid.</dd>
        </dl>
        <p className="explain-foot">It&apos;s all play money: no deposits, no cash-outs, just bragging rights.</p>
        <button type="button" className="btn btn-go big" onClick={onClose}>
          Got it
        </button>
        {onReplay && (
          <button type="button" className="link explain-replay" onClick={onReplay}>
            ▶ Replay the quick walkthrough
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
}
