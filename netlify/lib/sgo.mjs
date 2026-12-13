// Sports Game Odds (backup API): player TD props, results and final scores.
// Plan limits matter: each event returned counts against a monthly allowance,
// so callers fetch one game (or one time slot) at a time and cache the event IDs.
import { sgoKey } from './env.mjs';
import { norm, personKey } from './espn.mjs';
import { splitTeam } from '../../src/lib/teams.js';
import { meteredFetch, noteEntities } from './meter.mjs';

// Players who won't play: injured reserve, out, suspended, PUP / NFI lists. Questionable and
// doubtful players keep their lines with a tag.
const OUT = /^(ir|out|inactive|suspended|suspension|pup|nfi|reserve|injured)/i;
function availability(pl) {
  const s = String(pl?.status || '');
  if (OUT.test(s)) return { out: true };
  if (/^questionable/i.test(s)) return { tag: 'Q' };
  if (/^doubtful/i.test(s)) return { tag: 'D' };
  return {};
}

// Apply ESPN's game-day injury report on top: drop anyone listed Out / IR / suspended,
// tag Questionable (Q) and Doubtful (D).
export function vetProps(props, report = {}) {
  if (!report || !Object.keys(report).length) return props;
  const keep = (p) => {
    const st = report[personKey(p.name)];
    if (!st) return p;
    if (OUT.test(st) || /injured reserve|out\b/i.test(st)) return null;
    if (/^questionable/i.test(st)) return { ...p, injury: 'Q' };
    if (/^doubtful/i.test(st)) return { ...p, injury: 'D' };
    return p;
  };
  const clean = (list) => (list || []).map(keep).filter(Boolean);
  return {
    ...props,
    anytime: clean(props.anytime),
    first: clean(props.first),
    ...(props.ou ? { ou: Object.fromEntries(Object.entries(props.ou).map(([k, l]) => [k, clean(l)])) } : {}),
  };
}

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

// SGO bills per event returned ("entities"). Every request goes through the usage guards with
// an estimate (1 for one event, the page limit for a window) and is trued up after.
async function sgo(path, priority, estimate) {
  const key = sgoKey();
  if (!key) return null;
  const res = await meteredFetch('sgo', priority, estimate, `${BASE}${path}`, { headers: { 'x-api-key': key } });
  if (!res.ok) throw new Error(`Sports Game Odds ${res.status}: ${(await res.text()).slice(0, 160)}`);
  const j = await res.json();
  const data = j?.data || [];
  await noteEntities(priority, estimate, data.length).catch(() => {});
  return data;
}

// priority: 'settle' (grading), 'live' (live windows) or 'props' (pregame player picks)
export async function fetchEventById(eventId, priority = 'props') {
  const data = await sgo(`/events?eventIDs=${encodeURIComponent(eventId)}`, priority, 1);
  return data?.[0] || null;
}

// Every match in a time window (one request maps a whole kickoff slot).
const WINDOW_LIMIT = 20;
export async function fetchEventsInWindow(sportKey, fromIso, toIso, priority = 'props') {
  const league = SGO_LEAGUES[sportKey];
  if (!league) return [];
  return (
    (await sgo(
      `/events?leagueID=${league}&type=match&startsAfter=${encodeURIComponent(fromIso)}&startsBefore=${encodeURIComponent(toIso)}&limit=${WINDOW_LIMIT}`,
      priority,
      WINDOW_LIMIT,
    )) || []
  );
}

const longName = (t) => t?.names?.long || t?.name || '';

// One of our teams ("Miami Hurricanes", from the odds API) vs a Sports Game Odds team. Pro
// teams use the same full name in both feeds; colleges often come as just the school ("Miami",
// "North Texas") or with the mascot ("Buffalo Bulls"), so compare the school too.
export function sameTeam(ours, sgoTeam, sportKey = '') {
  const names = [sgoTeam?.names?.long, sgoTeam?.names?.medium, sgoTeam?.name].filter(Boolean).map(norm);
  const full = norm(ours);
  if (names.includes(full)) return true;
  if (!String(sportKey).includes('ncaa')) return false;
  const school = norm(splitTeam(ours, sportKey).main);
  return !!school && names.includes(school);
}
// Is the feed's home team our home team? (It sometimes lists the two the other way round.)
const sgoHomeIsOursFor = (event, game) =>
  sameTeam(game.home_team, event.teams?.home, game.sport_key) ? true : !sameTeam(game.away_team, event.teams?.home, game.sport_key);

export function matchSgoEvent(events, game) {
  const t = new Date(game.commence_time).getTime();
  for (const e of events) {
    const H = e.teams?.home;
    const A = e.teams?.away;
    const start = new Date(e.status?.startsAt || 0).getTime();
    if (Math.abs(start - t) > 6 * 3600_000) continue;
    if (sameTeam(game.home_team, H, game.sport_key) && sameTeam(game.away_team, A, game.sport_key)) return { event: e, swapped: false };
    if (sameTeam(game.away_team, H, game.sport_key) && sameTeam(game.home_team, A, game.sport_key)) return { event: e, swapped: true };
  }
  return null;
}

// Consensus odds come back as averages (+1074, +5739) that no book would hang. Snap them to a
// real sportsbook ladder, always toward the house: plus prices round down (pay a bit less),
// minus prices round further from even (cost a bit more), never in the bettor's favor.
const LONG = [2000, 2200, 2500, 2800, 3000, 3500, 4000, 4500, 5000, 5500, 6000, 6500, 7000, 7500, 8000, 9000, 10000, 12500, 15000, 20000, 25000, 30000, 35000, 40000, 50000];
export const LADDER_VERSION = 3; // bump when cached props need a refresh (2: ladder + positions + matchup; 3: no-hold pairs dropped, NBA positions)
const stepFor = (a) => (a < 300 ? 5 : a < 500 ? 10 : a < 1000 ? 25 : 100);
export function ladder(n) {
  const a = Math.abs(n);
  if (n > 0) {
    if (a >= 2000) return [...LONG].reverse().find((x) => x <= a) ?? 2000;
    const st = stepFor(a);
    return Math.max(100, Math.floor(a / st) * st);
  }
  if (a >= 2000) return -(LONG.find((x) => x >= a) ?? 50000);
  const st = stepFor(a);
  return -Math.ceil(a / st) * st;
}
// Implied probability of an American price; a real two-way line adds up to more than 100%.
const implied = (a) => (a > 0 ? 100 / (a + 100) : -a / (-a + 100));
export const hasHold = (over, under, min = 1.02) => implied(over) + implied(under) >= min;

const price = (s) => {
  const n = parseInt(String(s || '').replace('+', ''), 10);
  return Number.isFinite(n) && Math.abs(n) >= 100 ? ladder(n) : null;
};

// Anytime TD and First TD "yes" markets, consensus book odds.
export function parseTdProps(event, game) {
  const players = event.players || {};
  const sgoHomeID = event.teams?.home?.teamID;
  const sgoHomeIsOurs = sgoHomeIsOursFor(event, game);
  const out = { anytime: [], first: [] };
  for (const o of Object.values(event.odds || {})) {
    if (o.periodID !== 'game' || o.sideID !== 'yes' || !o.playerID || !o.bookOddsAvailable) continue;
    const bucket = o.statID === 'touchdowns' && o.betTypeID === 'yn' ? 'anytime' : o.statID === 'firstTouchdown' ? 'first' : null;
    if (!bucket) continue;
    const p = price(o.bookOdds);
    if (!p) continue;
    const pl = players[o.playerID] || {};
    const av = availability(pl);
    if (av.out) continue;
    const onSgoHome = pl.teamID && pl.teamID === sgoHomeID;
    out[bucket].push({
      id: o.playerID,
      name: pl.name || o.playerID.replace(/_\d+_[A-Z]+$/, '').replace(/_/g, ' '),
      team: pl.teamID ? (onSgoHome === sgoHomeIsOurs ? 'home' : 'away') : null,
      price: p,
      ...(av.tag ? { injury: av.tag } : {}),
    });
  }
  for (const k of ['anytime', 'first']) out[k].sort((x, y) => x.price - y.price);
  return out;
}

// Final score plus per-player touchdowns (passing TDs excluded) from `results`.
export function parseResult(event, game) {
  const done = !!(event.status?.completed || event.status?.finalized);
  const g = event.results?.game || {};
  const swapped = !sgoHomeIsOursFor(event, game);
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

// The SGO event for one of our games. Uses the cached event ID when we have it; otherwise one
// request maps the whole kickoff slot and remembers every match so later lookups cost 1.
export async function findSgoEvent(sb, game, priority = 'props') {
  if (!hasSgo()) return null;
  let event = game.sgo_event_id ? await fetchEventById(game.sgo_event_id, priority) : null;
  if (event) return event;
  const t = new Date(game.commence_time).getTime();
  const from = new Date(t - 45 * 60_000).toISOString();
  const to = new Date(t + 45 * 60_000).toISOString();
  const events = await fetchEventsInWindow(game.sport_key, from, to, priority);
  const { data: slot } = await sb
    .from('bbc_games')
    .select('id, sport_key, home_team, away_team, commence_time')
    .eq('sport_key', game.sport_key)
    .gte('commence_time', from)
    .lte('commence_time', to);
  for (const g of slot || []) {
    const m = matchSgoEvent(events, g);
    if (m) await sb.from('bbc_games').update({ sgo_event_id: m.event.eventID }).eq('id', g.id);
    if (g.id === game.id) event = m?.event || null;
  }
  return event;
}

// Player over/under lines the host can offer: SGO stat → our prop key.
export const OU_STATS = {
  passing_touchdowns: 'pass_tds',
  passing_yards: 'pass_yds',
  rushing_yards: 'rush_yds',
  receiving_yards: 'rec_yds',
  receiving_receptions: 'receptions',
  // NBA
  points: 'points',
  rebounds: 'rebounds',
  assists: 'assists',
  threePointersMade: 'threes',
};

// { pass_tds: [{ id, name, team, line, over, under }], pass_yds: [...], rush_yds: [...], rec_yds: [...] }
// Only lines where the books offer both sides at the same number.
export function parseOuProps(event, game) {
  const players = event.players || {};
  const sgoHomeID = event.teams?.home?.teamID;
  const sgoHomeIsOurs = sgoHomeIsOursFor(event, game);
  const odds = event.odds || {};
  const out = Object.fromEntries(Object.values(OU_STATS).map((k) => [k, []]));
  for (const o of Object.values(odds)) {
    const key = OU_STATS[o.statID];
    if (!key || o.periodID !== 'game' || o.betTypeID !== 'ou' || o.sideID !== 'over' || !o.playerID || !o.bookOddsAvailable) continue;
    const u = odds[o.opposingOddID];
    if (!u || !u.bookOddsAvailable || u.bookOverUnder !== o.bookOverUnder) continue;
    const over = price(o.bookOdds), under = price(u.bookOdds), line = parseFloat(o.bookOverUnder);
    if (!over || !under || !Number.isFinite(line)) continue;
    if (!hasHold(over, under)) continue; // +100/+100 placeholders (a side not really offered) are free money
    const pl = players[o.playerID] || {};
    const av = availability(pl);
    if (av.out) continue;
    const onSgoHome = pl.teamID && pl.teamID === sgoHomeID;
    out[key].push({
      ...(av.tag ? { injury: av.tag } : {}),
      id: o.playerID,
      name: pl.name || o.playerID.replace(/_\d+_[A-Z]+$/, '').replace(/_/g, ' '),
      team: pl.teamID ? (onSgoHome === sgoHomeIsOurs ? 'home' : 'away') : null,
      line,
      over,
      under,
    });
  }
  for (const k of Object.keys(out)) out[k].sort((a, b) => b.line - a.line);
  return out;
}
