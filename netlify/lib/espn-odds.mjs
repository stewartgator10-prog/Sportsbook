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
export function oddsFromCompetition(c, homeName, awayName) {
  const o = (c?.odds || []).find((x) => /draftkings/i.test(x.provider?.name || '')) || (c?.odds || [])[0];
  if (!o) return null;
  const cur = (side) => side?.close || side?.current || side?.open || null;
  const odds = {};
  const mlH = amOdds(cur(o.moneyline?.home)?.odds);
  const mlA = amOdds(cur(o.moneyline?.away)?.odds);
  if (mlH !== null && mlA !== null) odds.h2h = [{ name: awayName, price: mlA }, { name: homeName, price: mlH }];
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

// ESPN scoreboard events (raw) → { espnId, date, home, away, state, competition }
export function scoreboardGames(json) {
  return (json?.events || []).map((e) => {
    const c = e.competitions?.[0] || {};
    const side = (ha) => c.competitors?.find((x) => x.homeAway === ha)?.team?.displayName;
    return { espnId: e.id, date: e.date, home: side('home'), away: side('away'), state: e.status?.type?.state || c.status?.type?.state, competition: c };
  });
}

// Our game ↔ an ESPN event: both teams, kickoff within 3 hours, and only one candidate.
export function findEspnGame(events, game) {
  const t = new Date(game.commence_time).getTime();
  const hits = events.filter(
    (e) => Math.abs(new Date(e.date).getTime() - t) < 3 * 3600_000 && sameTeam(e.home, game.home_team) && sameTeam(e.away, game.away_team),
  );
  if (hits.length <= 1) return hits[0] || null;
  // two "Tigers vs Bulldogs" in one window: only a full-name match will do
  const strict = hits.filter((e) => norm(e.home) === norm(game.home_team) || norm(e.away) === norm(game.away_team));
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
  const updates = [];
  const inserts = [];
  const used = new Set();
  for (const g of ours || []) {
    const e = (g.espn_event_id && upcoming.find((x) => x.espnId === String(g.espn_event_id))) || findEspnGame(upcoming, g);
    if (!e) continue;
    used.add(e.espnId);
    const lines = oddsFromCompetition(e.competition, g.home_team, g.away_team);
    if (!lines) continue;
    const times = Object.fromEntries(Object.keys(lines.odds).map((k) => [k, at]));
    updates.push({ id: g.id, odds: lines.odds, odds_times: times, bookmaker: lines.bookmaker, odds_updated_at: at, espn_event_id: e.espnId });
  }
  for (const e of upcoming) {
    if (used.has(e.espnId) || !e.home || !e.away) continue;
    const lines = oddsFromCompetition(e.competition, e.home, e.away);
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

// When The Odds API is back: a game it returns that we first created from ESPN keeps the ESPN
// row if anyone has used it (bets, calls, props, a room ending on it); otherwise the ESPN row
// is dropped so the game carries The Odds API id again.
export async function reconcileEspnGames(sb, sport, rows) {
  const { data: standIns } = await sb
    .from('bbc_games')
    .select('id, home_team, away_team, commence_time')
    .eq('sport_key', sport)
    .like('id', 'espn-%')
    .gte('commence_time', new Date(Date.now() - 12 * 3600_000).toISOString());
  if (!standIns?.length) return rows;
  const out = [];
  for (const r of rows) {
    const s = standIns.find(
      (g) => Math.abs(new Date(g.commence_time).getTime() - new Date(r.commence_time).getTime()) < 3 * 3600_000 && sameTeam(g.home_team, r.home_team) && sameTeam(g.away_team, r.away_team),
    );
    if (!s) {
      out.push(r);
      continue;
    }
    const refs = await Promise.all([
      sb.from('bbc_bet_legs').select('id', { count: 'exact', head: true }).eq('game_id', s.id),
      sb.from('bbc_calls').select('id', { count: 'exact', head: true }).eq('game_id', s.id),
      sb.from('bbc_markets').select('id', { count: 'exact', head: true }).eq('game_id', s.id),
      sb.from('bbc_live_windows').select('id', { count: 'exact', head: true }).eq('game_id', s.id),
      sb.from('bbc_rooms').select('id', { count: 'exact', head: true }).eq('end_game_id', s.id),
    ]);
    if (refs.some((x) => x.error)) {
      out.push({ ...r, id: s.id, home_team: s.home_team, away_team: s.away_team }); // can't tell: keep the ESPN row
    } else if (refs.some((x) => x.count > 0)) {
      // keep the row people bet on; take The Odds API lines, under the row's own team names
      const rename = (o) => (o.name === r.home_team ? { ...o, name: s.home_team } : o.name === r.away_team ? { ...o, name: s.away_team } : o);
      const odds = Object.fromEntries(Object.entries(r.odds).map(([k, list]) => [k, list.map(rename)]));
      out.push({ ...r, id: s.id, home_team: s.home_team, away_team: s.away_team, odds });
    } else {
      await sb.from('bbc_games').delete().eq('id', s.id);
      out.push(r);
    }
  }
  return out;
}
