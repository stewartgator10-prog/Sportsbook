// Backup lines from ESPN's free scoreboard (DraftKings' spread, total and moneyline), used when
// The Odds API is out of credits or down. Pregame only: ESPN drops a game's odds at kickoff.
import { ESPN_PATHS, etDate, norm } from './espn.mjs';
import { sportByKey } from '../../src/lib/sports.js';

const BASE = 'https://site.api.espn.com/apis/site/v2/sports';

// "-120" → -120, "+101" → 101, "EVEN" → 100; "OFF" or missing → null
export function amOdds(v) {
  const s = String(v ?? '').trim().toUpperCase();
  if (s === 'EVEN' || s === 'EV') return 100;
  const n = parseInt(s.replace('+', ''), 10);
  return Number.isFinite(n) && Math.abs(n) >= 100 ? n : null;
}
// "-16.5" / "+7" / "o44.5" / "u44.5" / "PK" → number
export function lineNum(v) {
  const s = String(v ?? '').trim().toLowerCase().replace(/^[ou]/, '');
  if (s === 'pk' || s === 'pick') return 0;
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}

// One ESPN competition → our odds shape, named with OUR team names so bets match the board.
export function oddsFromCompetition(c, homeName, awayName, { threeWay = false } = {}) {
  const o = (c?.odds || []).find((x) => /draftkings/i.test(x.provider?.name || '')) || (c?.odds || [])[0];
  if (!o) return null;
  // the current price only: an opening number from days ago is not a line anyone can bet now
  const cur = (side) => side?.close || side?.current || null;
  const odds = {};
  const mlH = amOdds(cur(o.moneyline?.home)?.odds);
  const mlA = amOdds(cur(o.moneyline?.away)?.odds);
  const mlD = amOdds(cur(o.moneyline?.draw)?.odds);
  // Soccer's moneyline is three-way: without the draw price it would be a free roll (both sides
  // can't lose, a draw refunds), so it's only offered with the draw.
  if (mlH !== null && mlA !== null && (!threeWay || mlD !== null)) {
    odds.h2h = [{ name: awayName, price: mlA }, { name: homeName, price: mlH }];
    if (threeWay) odds.h2h.push({ name: 'Draw', price: mlD });
  }
  const spH = cur(o.pointSpread?.home);
  const spA = cur(o.pointSpread?.away);
  const [pH, pA, sH, sA] = [lineNum(spH?.line), lineNum(spA?.line), amOdds(spH?.odds), amOdds(spA?.odds)];
  if (pH !== null && pA !== null && sH !== null && sA !== null && pH === -pA) {
    odds.spreads = [{ name: awayName, point: pA, price: sA }, { name: homeName, point: pH, price: sH }];
  }
  const tO = cur(o.total?.over);
  const tU = cur(o.total?.under);
  const [lO, lU, prO, prU] = [lineNum(tO?.line), lineNum(tU?.line), amOdds(tO?.odds), amOdds(tU?.odds)];
  if (lO !== null && lO === lU && prO !== null && prU !== null) {
    odds.totals = [{ name: 'Over', point: lO, price: prO }, { name: 'Under', point: lU, price: prU }];
  }
  if (!Object.keys(odds).length) return null;
  return { odds, bookmaker: o.provider?.name || 'DraftKings' };
}

// "Los Angeles Clippers" vs ESPN "LA Clippers", "Indiana St Sycamores" vs "Indiana State Sycamores":
// same full name, one inside the other, or the same mascot.
const mascot = (n) => norm(String(n || '').split(' ').slice(-1)[0]);
export function sameTeam(a, b) {
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return false;
  return x === y || (x.length > 4 && y.length > 4 && (x.includes(y) || y.includes(x))) || mascot(a) === mascot(b);
}
// How well two names match: 2 = full name (or one inside the other), 1 = mascot only, 0 = no.
export function teamMatch(a, b) {
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return 0;
  if (x === y || (x.length > 4 && y.length > 4 && (x.includes(y) || y.includes(x)))) return 2;
  return mascot(a) === mascot(b) ? 1 : 0;
}
// Is game (h1 vs a1) the same game as (h2 vs a2), and listed the other way round?
// → null (different games), false (same order) or true (flipped). Full names beat mascots,
// so LSU Tigers vs Auburn Tigers can't be read backwards.
export function pairOrder(h1, a1, h2, a2) {
  const same = Math.min(teamMatch(h1, h2), teamMatch(a1, a2));
  const flip = Math.min(teamMatch(h1, a2), teamMatch(a1, h2));
  if (!same && !flip) return null;
  return flip > same;
}
// A team name from another feed → the matching one of ours (home or away), or itself.
export const ourName = (n, home, away) => {
  const [h, a] = [teamMatch(n, home), teamMatch(n, away)];
  return h > a ? home : a > h ? away : n;
};

// ESPN scoreboard events (raw) → { espnId, date, home, away, state, competition }
export function scoreboardGames(json) {
  return (json?.events || []).map((e) => {
    const c = e.competitions?.[0] || {};
    const side = (ha) => c.competitors?.find((x) => x.homeAway === ha)?.team?.displayName;
    return { espnId: e.id, date: e.date, home: side('home'), away: side('away'), state: e.status?.type?.state || c.status?.type?.state, competition: c };
  });
}

// Our game ↔ an ESPN event: both teams, kickoff within 3 hours, and only one candidate. The two
// feeds sometimes list home and away the other way round (neutral sites), so that matches too,
// flagged `flipped`. → { ...event, flipped } or null
export function findEspnGame(events, game) {
  const t = new Date(game.commence_time).getTime();
  const near = events.filter((e) => Math.abs(new Date(e.date).getTime() - t) < 3 * 3600_000);
  const hits = near
    .map((e) => ({ ...e, flipped: pairOrder(e.home, e.away, game.home_team, game.away_team) }))
    .filter((e) => e.flipped !== null);
  if (hits.length <= 1) return hits[0] || null;
  // two "Tigers vs Bulldogs" in one window: only a full-name match will do
  const full = (e) => (e.flipped ? [e.home, e.away] : [e.away, e.home]);
  const strict = hits.filter((e) => norm(full(e)[0]) === norm(game.away_team) || norm(full(e)[1]) === norm(game.home_team));
  return strict.length === 1 ? strict[0] : null;
}

async function fetchDay(sportKey, yyyymmdd) {
  const cfg = ESPN_PATHS[sportKey];
  if (!cfg) return [];
  const res = await fetch(`${BASE}/${cfg.path}/scoreboard?dates=${yyyymmdd}&limit=300${cfg.query || ''}`);
  if (!res.ok) throw new Error(`ESPN scoreboard ${res.status}`);
  return scoreboardGames(await res.json());
}

const DAYS = 3; // today and the next two days (ET), like the board's window

// Refresh one sport's pregame lines from ESPN. Updates games we already have; adds the ones we
// don't (ids "espn-<id>") so the board still fills when The Odds API can't create them.
export async function syncEspnOdds(sb, sport, now = Date.now()) {
  const dates = [...new Set(Array.from({ length: DAYS }, (_, i) => etDate(new Date(now + i * 86_400_000).toISOString())))];
  const events = (await Promise.all(dates.map((d) => fetchDay(sport, d)))).flat();
  // one game can show up on two days' scoreboards; keep it once (a repeat would break the upsert)
  const byId = new Map(events.map((e) => [e.espnId, e]));
  const upcoming = [...byId.values()].filter((e) => e.state === 'pre' && new Date(e.date).getTime() > now);
  if (!upcoming.length) return { games: 0, source: 'espn' };

  const { data: ours } = await sb
    .from('bbc_games')
    .select('id, sport_key, home_team, away_team, commence_time, espn_event_id')
    .eq('sport_key', sport)
    .gte('commence_time', new Date(now - 6 * 3600_000).toISOString())
    .lte('commence_time', new Date(now + (DAYS + 1) * 86_400_000).toISOString());
  const at = new Date().toISOString();
  const threeWay = sport.startsWith('soccer');
  const updates = [];
  const inserts = [];
  const used = new Set();
  for (const g of ours || []) {
    const byId = g.espn_event_id && upcoming.find((x) => x.espnId === String(g.espn_event_id));
    const e = byId ? { ...byId, flipped: pairOrder(byId.home, byId.away, g.home_team, g.away_team) === true } : findEspnGame(upcoming, g);
    if (!e) continue;
    used.add(e.espnId);
    // ESPN's home side under our name for that team
    const [home, away] = e.flipped ? [g.away_team, g.home_team] : [g.home_team, g.away_team];
    const lines = oddsFromCompetition(e.competition, home, away, { threeWay });
    if (!lines) {
      // DraftKings has pulled this game's lines (usually breaking news): lock it now rather than
      // leave the old number up. The lines stay on the card; picks reopen when ESPN posts again.
      updates.push({ id: g.id, odds_updated_at: null, espn_event_id: e.espnId });
      continue;
    }
    const times = Object.fromEntries(Object.keys(lines.odds).map((k) => [k, at]));
    const row = { id: g.id, odds: lines.odds, odds_times: times, bookmaker: lines.bookmaker, odds_updated_at: at, espn_event_id: e.espnId };
    // a kickoff ESPN has moved (flexed, weather) moves here too, so picks close at the real start
    if (Math.abs(new Date(e.date).getTime() - new Date(g.commence_time).getTime()) > 5 * 60_000) row.commence_time = new Date(e.date).toISOString();
    updates.push(row);
  }
  for (const e of upcoming) {
    if (used.has(e.espnId) || !e.home || !e.away) continue;
    const lines = oddsFromCompetition(e.competition, e.home, e.away, { threeWay });
    if (!lines) continue;
    inserts.push({
      id: `espn-${e.espnId}`,
      sport_key: sport,
      sport_title: sportByKey[sport]?.short || sport,
      commence_time: new Date(e.date).toISOString(),
      home_team: e.home,
      away_team: e.away,
      odds: lines.odds,
      odds_times: Object.fromEntries(Object.keys(lines.odds).map((k) => [k, at])),
      bookmaker: lines.bookmaker,
      is_demo: false,
      odds_updated_at: at,
      espn_event_id: e.espnId,
    });
  }
  // updates touch only the odds columns of existing rows
  for (const u of updates) {
    const { id, ...cols } = u;
    const { error } = await sb.from('bbc_games').update(cols).eq('id', id);
    if (error) throw error;
  }
  if (inserts.length) {
    const { error } = await sb.from('bbc_games').upsert(inserts, { onConflict: 'id' });
    if (error) throw error;
  }
  return { games: updates.length + inserts.length, updated: updates.length, added: inserts.length, source: 'espn' };
}

// When The Odds API is back, a game we first created from ESPN keeps its row (bets, calls and
// rooms point at it; deleting it could strand a bet placed a moment earlier). The Odds API's
// row is folded into it: its lines, under the ESPN row's team names, plus `odds_api_id` so live
// lines and scores can be fetched for it again.
export async function reconcileEspnGames(sb, sport, rows) {
  const { data: standIns } = await sb
    .from('bbc_games')
    .select('id, home_team, away_team, commence_time')
    .eq('sport_key', sport)
    .like('id', 'espn-%')
    .gte('commence_time', new Date(Date.now() - 12 * 3600_000).toISOString());
  if (!standIns?.length) return rows;
  return rows.map((r) => {
    const near = (g) => Math.abs(new Date(g.commence_time).getTime() - new Date(r.commence_time).getTime()) < 3 * 3600_000;
    const s = standIns.find((g) => near(g) && pairOrder(g.home_team, g.away_team, r.home_team, r.away_team) !== null);
    if (!s) return r;
    const flip = pairOrder(s.home_team, s.away_team, r.home_team, r.away_team);
    const names = flip ? { [r.home_team]: s.away_team, [r.away_team]: s.home_team } : { [r.home_team]: s.home_team, [r.away_team]: s.away_team };
    const odds = Object.fromEntries(Object.entries(r.odds || {}).map(([k, list]) => [k, list.map((o) => (names[o.name] ? { ...o, name: names[o.name] } : o))]));
    return { ...r, id: s.id, home_team: s.home_team, away_team: s.away_team, odds, odds_api_id: r.id };
  });
}

// The Odds API's event id for a game: its own id, or the one remembered on an ESPN-made row.
export const oddsApiId = (g) => g?.odds_api_id || (String(g?.id || '').startsWith('espn-') ? null : g?.id || null);
