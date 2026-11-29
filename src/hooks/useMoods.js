import { useEffect, useRef, useState } from 'react';

// Turns live feed events into short-lived character reactions:
//   hit by an item → ouch, landed an item / cashed a ticket → cheer, shield ate it → block.
// Only events that arrive after mount animate, so reloading never replays old hits.
const HOLD_MS = 4200;

export function useMoods(events, win = window) {
  const [moods, setMoods] = useState({}); // playerId -> { mood, fx, until }
  const seen = useRef(null);
  const [projectiles, setProjectiles] = useState([]);

  useEffect(() => {
    if (!events.length) return;
    if (seen.current === null) {
      seen.current = events[0].id; // ignore history
      return;
    }
    const fresh = events.filter((e) => e.id > seen.current).reverse();
    if (!fresh.length) return;
    seen.current = events[0].id;

    const until = Date.now() + HOLD_MS;
    const next = {};
    const shots = [];
    for (const e of fresh) {
      const p = e.payload || {};
      if (e.kind === 'item_used') {
        if (p.target_id && p.target_id !== p.actor_id) {
          shots.push({ id: `${e.id}`, item: p.item, golden: !!p.golden, from: p.actor_id, to: p.target_id, blocked: p.blocked });
          next[p.target_id] = { mood: p.blocked ? 'idle' : 'ouch', fx: p.blocked ? 'block' : p.item, golden: !!p.golden, until };
          next[p.actor_id] = { mood: p.blocked ? 'ouch' : 'cheer', fx: p.blocked ? 'denied' : 'throw', until };
        } else {
          next[p.actor_id] = { mood: 'cheer', fx: p.item, until };
        }
      } else if (e.kind === 'bet_settled') {
        if (p.status === 'won') next[e.player_id] = { mood: 'cheer', fx: 'cash', until };
        else if (p.status === 'lost') next[e.player_id] = { mood: 'ouch', fx: p.bad_beat ? 'badbeat' : 'loss', until };
        if (p.skimmed > 0 && p.jinxed_by) next[p.jinxed_by] = { mood: 'cheer', fx: 'skim', until };
      } else if (e.kind === 'item_drop') {
        next[e.player_id] = { mood: 'cheer', fx: 'box', until: Date.now() + 2500 };
      } else if (e.kind === 'call_resolved' && p.on_fire?.length) {
        // handled by name in the feed; the streak flame shows from player.streak
      }
    }
    setMoods((m) => ({ ...m, ...next }));
    if (shots.length) setProjectiles((s) => [...s, ...shots]);
  }, [events]);

  // expire (on `win`'s clock so a popped-out overlay keeps ticking)
  useEffect(() => {
    const t = win.setInterval(() => {
      const now = Date.now();
      setMoods((m) => {
        let changed = false;
        const out = {};
        for (const [k, v] of Object.entries(m)) {
          if (v.until > now) out[k] = v;
          else changed = true;
        }
        return changed ? out : m;
      });
    }, 500);
    return () => win.clearInterval(t);
  }, [win]);

  const clearShot = (id) => setProjectiles((s) => s.filter((x) => x.id !== id));
  return { moods, projectiles, clearShot };
}
