// Sports Game Odds (backup API): player TD props, results and final scores.
// Plan limits matter: each event returned counts against a monthly allowance,
// so callers fetch one game (or one time slot) at a time and cache the event IDs.
import { sgoKey } from './env.mjs';
import { norm } from './espn.mjs';

const BASE = 'https://api.sportsgameodds.com/v2';
export const SGO_LEAGUES = {
  americanfootball_nfl: 'NFL',
  americanfootball_ncaaf: 'NCAAF',
  basketball_nba: 'NBA',
  basketball_ncaab: 'NCAAB',
  icehockey_nhl: 'NHL',
  baseball_mlb: 'MLB',
  soccer_epl: 'EPL',
  soccer_usa_mls: 'MLS',
  mma_mixed_martial_arts: 'UFC',
};

export const hasSgo = () => !!sgoKey();

async function sgo(path) {
  const key = sgoKey();
  if (!key) return null;
  const res = await fetch(`${BASE}${path}`, { headers: { 'x-api-key': key } });
  if (!res.ok) throw new Error(`Sports Game Odds ${res.status}: ${(await res.text()).slice(0, 160)}`);
  const j = await res.json();
  return j?.data || [];
}

export async function fetchEventById(eventId) {
  const data = await sgo(`/events?eventIDs=${encodeURIComponent(eventId)}`);
  return data?.[0] || null;
}

// Every match in a time window (one request maps a whole kickoff slot).
export async function fetchEventsInWindow(sportKey, fromIso, toIso) {
  const league = SGO_LEAGUES[sportKey];
  if (!league) return [];
  return (
    (await sgo(
      `/events?leagueID=${league}&type=match&startsAfter=${encodeURIComponent(fromIso)}&startsBefore=${encodeURIComponent(toIso)}&limit=20`,
    )) || []
  );
}

const longName = (t) => t?.names?.long || t?.name || '';

export function matchSgoEvent(events, game) {
  const t = new Date(game.commence_time).getTime();
  for (const e of events) {
    const h = norm(longName(e.teams?.home));
    const a = norm(longName(e.teams?.away));
    const start = new Date(e.status?.startsAt || 0).getTime();
    if (Math.abs(start - t) > 6 * 3600_000) continue;
    if (h === norm(game.home_team) && a === norm(game.away_team)) return { event: e, swapped: false };
    if (h === norm(game.away_team) && a === norm(game.home_team)) return { event: e, swapped: true };
  }
  return null;
}

const price = (s) => {
  const n = parseInt(String(s || '').replace('+', ''), 10);
  return Number.isFinite(n) && Math.abs(n) >= 100 ? n : null;
};

// Anytime TD and First TD "yes" markets, consensus book odds.
export function parseTdProps(event, game) {
  const players = event.players || {};
  const sgoHomeID = event.teams?.home?.teamID;
  const sgoHomeIsOurs = norm(longName(event.teams?.home)) === norm(game.home_team);
  const out = { anytime: [], first: [] };
  for (const o of Object.values(event.odds || {})) {
    if (o.periodID !== 'game' || o.sideID !== 'yes' || !o.playerID || !o.bookOddsAvailable) continue;
    const bucket = o.statID === 'touchdowns' && o.betTypeID === 'yn' ? 'anytime' : o.statID === 'firstTouchdown' ? 'first' : null;
    if (!bucket) continue;
    const p = price(o.bookOdds);
    if (!p) continue;
    const pl = players[o.playerID] || {};
    const onSgoHome = pl.teamID && pl.teamID === sgoHomeID;
    out[bucket].push({
      id: o.playerID,
      name: pl.name || o.playerID.replace(/_\d+_[A-Z]+$/, '').replace(/_/g, ' '),
      team: pl.teamID ? (onSgoHome === sgoHomeIsOurs ? 'home' : 'away') : null,
      price: p,
    });
  }
  for (const k of ['anytime', 'first']) out[k].sort((x, y) => x.price - y.price);
  return out;
}

// Final score plus per-player touchdowns (passing TDs excluded) from `results`.
export function parseResult(event, game) {
  const done = !!(event.status?.completed || event.status?.finalized);
  const g = event.results?.game || {};
  const swapped = norm(longName(event.teams?.home)) !== norm(game.home_team);
  const homePts = g.home?.points;
  const awayPts = g.away?.points;
  const playerTds = {};
  for (const [pid, stats] of Object.entries(g)) {
    if (pid === 'home' || pid === 'away' || pid === 'all' || !stats) continue;
    let n = 0;
    if (typeof stats.touchdowns === 'number') n = stats.touchdowns; // an all-in total, when present
    else
      for (const [stat, v] of Object.entries(stats)) {
        if (/_touchdowns$/i.test(stat) && !/^passing_/i.test(stat) && typeof v === 'number') n += v;
      }
    playerTds[pid] = { name: event.players?.[pid]?.name || pid, tds: n };
  }
  return {
    completed: done,
    home: swapped ? awayPts : homePts,
    away: swapped ? homePts : awayPts,
    playerTds,
  };
}
