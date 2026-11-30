import { useEffect, useRef, useState } from 'react';
import { ITEMS } from '../lib/items.js';

const ATTACKS = new Set(['shell', 'freeze', 'jinx', 'swap']);

// Which feed events are big enough to take over the TV overlay.
export function toHighlight(e) {
  const p = e.payload || {};
  if (e.kind === 'item_used' && ATTACKS.has(p.item) && p.target_id && p.target_id !== p.actor_id) {
    return {
      id: e.id,
      kind: p.blocked ? 'block' : 'hit',
      item: p.item,
      golden: !!p.golden,
      emoji: p.blocked ? '🛡️' : ITEMS[p.item].emoji,
      from: p.actor_id,
      to: p.target_id,
      text: e.message.replace(/^\S+\s/, ''),
    };
  }
  if (e.kind === 'bet_settled') {
    if (p.bad_beat) return { id: e.id, kind: 'badbeat', emoji: '💀', to: e.player_id, text: e.message };
    const payout = Number(p.payout);
    const stake = Number(p.stake);
    if (p.status === 'won' && (payout >= stake * 3 || payout - stake >= 500)) {
      return { id: e.id, kind: 'cash', emoji: '💸', from: e.player_id, text: e.message };
    }
  }
  // A pick that just hit mid-game, straight off the play-by-play.
  if (e.kind === 'ai_graded' && p.live && p.status === 'won') {
    const who = (p.holders || []).join(', ');
    return { id: e.id, kind: 'livehit', emoji: '🎯', from: p.holder_ids?.length === 1 ? p.holder_ids[0] : null, text: `LIVE: ${p.label || 'A pick'} hits${who ? ` for ${who}` : ''}!` };
  }
  if (e.kind === 'room_closed') return { id: e.id, kind: 'winner', emoji: '🏆', from: e.player_id, text: e.message };
  return null;
}

// Queue of big moments, shown one at a time. Timers run on `win` (the overlay's own
// window when popped out) so they keep ticking while the main tab sits in the background.
export function useHighlights(events, win = window, holdMs = 5200) {
  const seen = useRef(null);
  const [queue, setQueue] = useState([]);

  useEffect(() => {
    if (!events.length) return;
    if (seen.current === null) {
      seen.current = events[0].id; // don't replay history
      return;
    }
    const fresh = events.filter((e) => e.id > seen.current).reverse();
    if (!fresh.length) return;
    seen.current = events[0].id;
    const hl = fresh.map(toHighlight).filter(Boolean);
    if (hl.length) setQueue((q) => [...q, ...hl].slice(-6));
  }, [events]);

  const current = queue[0] || null;
  useEffect(() => {
    if (!current) return undefined;
    const t = win.setTimeout(() => setQueue((q) => q.slice(1)), holdMs);
    return () => win.clearTimeout(t);
  }, [current?.id, win, holdMs]); // eslint-disable-line react-hooks/exhaustive-deps

  return current;
}
