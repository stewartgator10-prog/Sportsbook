// Mid-game touchdown watch: when a player with an open Anytime TD or First TD pick scores,
// the bots get to talk about it right away. Nothing settles here: TD props still grade
// after the final. Only touchdowns scored after the bet went in, and recently, count.
import { personKey, scorerFromText } from './espn.mjs';

export const TD_MARKETS = ['player_td', 'player_first_td'];
export const TD_MAX_AGE_MS = 20 * 60_000;

export const tdName = (label) => String(label || '').replace(/ (anytime|first) TD$/i, '');

export function samePerson(a, b) {
  const x = personKey(a);
  const y = personKey(b);
  return !!x && !!y && (x === y || (x.length > 5 && y.length > 5 && (x.endsWith(y) || y.endsWith(x))));
}

// Touchdowns in game order, with the wall-clock time of each (from the matching play).
export function tdScores(L) {
  const wall = Object.fromEntries((L?.plays || []).filter((p) => p.id && p.wallclock).map((p) => [String(p.id), p.wallclock]));
  return (L?.scoring || [])
    .filter((s) => /touchdown/i.test(s.type))
    .map((s, i) => ({ name: scorerFromText(s.text), text: s.text, team: s.team, period: s.period, clock: s.clock, at: (s.id && wall[s.id]) || null, first: i === 0 }))
    .filter((s) => s.name);
}

// legs: pending TD legs on one game, each with betAt (when its ticket was placed).
// → { hits: [{ leg, score }], busted: [{ leg, score }] } (busted = First TD picks on someone else)
export function matchTdLegs(legs, scores, now = Date.now()) {
  const fresh = (s, betAt) => {
    const t = s?.at ? new Date(s.at).getTime() : NaN;
    return Number.isFinite(t) && t > new Date(betAt).getTime() && now - t < TD_MAX_AGE_MS;
  };
  const hits = [];
  const busted = [];
  const first = scores[0];
  for (const leg of legs) {
    const name = tdName(leg.label);
    if (leg.market === 'player_td') {
      const s = scores.find((x) => samePerson(x.name, name) && fresh(x, leg.betAt));
      if (s) hits.push({ leg, score: s });
    } else if (leg.market === 'player_first_td' && first && fresh(first, leg.betAt)) {
      (samePerson(first.name, name) ? hits : busted).push({ leg, score: first });
    }
  }
  return { hits, busted };
}

export const quarter = (s) => (s?.period ? `${s.period > 4 ? 'OT' : `Q${s.period}`}${s.clock ? ` ${s.clock}` : ''}` : '');
