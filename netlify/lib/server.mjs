// Shared server-side helpers for Netlify Functions.
import { createClient } from '@supabase/supabase-js';
import { SPORT_KEYS, sportByKey } from '../../src/lib/sports.js';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from '../../src/config.js';
import { env, oddsKey } from './env.mjs';
import { matchOddsEvent, oddsApiId, reconcileEspnGames, syncEspnOdds } from './espn-odds.mjs';
import { ESPN_PATHS } from './espn.mjs';
import { BudgetError, meteredFetch } from './meter.mjs';
export { oddsApiId } from './espn-odds.mjs';

const ODDS_API = 'https://api.the-odds-api.com/v4';
const PREFERRED_BOOKS = ['draftkings', 'fanduel', 'betmgm', 'williamhill_us', 'betrivers', 'espnbet'];

export function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

export function supabaseUrl() {
  return env('SUPABASE_URL') || SUPABASE_URL;
}

// Publishable-key client: same rights as a browser (RPCs check secrets themselves).
export function publicClient() {
  return createClient(supabaseUrl(), SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
}

// Service-role client: needed to write the shared odds/scores cache.
export function adminClient() {
  const key = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!key) return null;
  return createClient(supabaseUrl(), key, { auth: { persistSession: false } });
}

export function validSports(list) {
  return [...new Set((list || []).filter((k) => SPORT_KEYS.includes(k)))];
}

// Claim a sync slot for one sport so many browsers refreshing at once cost one API call.
async function claim(sb, sport, column, minutes) {
  await sb.from('bbc_sport_sync').upsert({ sport_key: sport }, { onConflict: 'sport_key', ignoreDuplicates: true });
  const cutoff = new Date(Date.now() - minutes * 60_000).toISOString();
  const { data, error } = await sb
    .from('bbc_sport_sync')
    .update({ [column]: new Date().toISOString() })
    .eq('sport_key', sport)
    .or(`${column}.is.null,${column}.lt.${cutoff}`)
    .select('sport_key');
  if (error) throw error;
  return data.length > 0;
}

function pickMarket(bookmakers, marketKey) {
  const ordered = [...bookmakers].sort((a, b) => {
    const ia = PREFERRED_BOOKS.indexOf(a.key);
    const ib = PREFERRED_BOOKS.indexOf(b.key);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });
  for (const book of ordered) {
    const market = book.markets?.find((m) => m.key === marketKey);
    if (market?.outcomes?.length) {
      return {
        book: book.title,
        updated: market.last_update || book.last_update || null,
        outcomes: market.outcomes.map((o) => {
          const out = { name: o.name, price: Math.round(o.price) };
          if (o.point !== undefined && o.point !== null) out.point = o.point;
          return out;
        }),
      };
    }
  }
  return null;
}

export function mapOddsEvent(ev) {
  const odds = {};
  const odds_times = {}; // when the book last moved each market (live bets are checked against it)
  let bookmaker = null;
  for (const key of ['h2h', 'spreads', 'totals']) {
    const m = pickMarket(ev.bookmakers || [], key);
    if (m) {
      odds[key] = m.outcomes;
      if (m.updated) odds_times[key] = m.updated;
      bookmaker ??= m.book;
    }
  }
  return {
    id: ev.id,
    sport_key: ev.sport_key,
    sport_title: sportByKey[ev.sport_key]?.short || ev.sport_title,
    commence_time: ev.commence_time,
    home_team: ev.home_team,
    away_team: ev.away_team,
    odds,
    odds_times,
    bookmaker,
    is_demo: false,
    odds_updated_at: new Date().toISOString(),
  };
}

// Pregame lines. ESPN's DraftKings lines are free, so they're the main source: refreshed every
// 5 minutes for every sport ESPN covers. The Odds API (paid) runs far less often: every 6 hours
// for every sport (games ESPN doesn't price yet, like next week's slate; MMA, which ESPN doesn't
// cover; and the ids live windows and props need). It runs first so
// ESPN's numbers win wherever ESPN has them. Both go through the usage guards (meter.mjs).
export async function syncOdds(sb, sports) {
  const apiKey = oddsKey();
  const paidCovered = Number(env('ODDS_API_LINES_MINUTES') || 360);
  const paidOther = Number(env('ODDS_TTL_MINUTES') || 360);
  const result = {};
  for (const sport of validSports(sports)) {
    const espn = !!ESPN_PATHS[sport];
    if (!apiKey && !espn) {
      result[sport] = (await claim(sb, sport, 'odds_synced_at', 60)) ? await seedDemoGames(sb, sport) : 'cached';
      continue;
    }
    const r = {};
    let paidRan = false;
    if (apiKey && (await claim(sb, sport, 'odds_synced_at', espn ? paidCovered : paidOther))) {
      paidRan = true;
      try {
        const url = `${ODDS_API}/sports/${sport}/odds?apiKey=${apiKey}&regions=us&markets=h2h,spreads,totals&oddsFormat=american&dateFormat=iso`;
        const res = await meteredFetch('odds_api', 'lines', 3, url);
        if (!res.ok) throw new Error(`Odds API ${res.status}: ${(await res.text()).slice(0, 200)}`);
        const events = await res.json();
        let rows = events.map(mapOddsEvent).filter((x) => x.odds.h2h || x.odds.spreads || x.odds.totals);
        rows = await reconcileEspnGames(sb, sport, rows);
        // games ESPN prices stay ESPN's (a game DraftKings pulled stays locked): from those rows
        // keep only The Odds API's id
        const { data: ours } = await sb
          .from('bbc_games')
          .select('id, odds_api_id, odds_source, odds_updated_at')
          .eq('sport_key', sport)
          .gt('commence_time', new Date().toISOString());
        const espnOwned = new Set((ours || []).filter((g) => g.odds_source === 'espn').map((g) => g.id));
        const paid = rows.filter((x) => !espnOwned.has(x.id)).map((x) => ({ ...x, odds_source: 'odds_api' }));
        if (paid.length) {
          const { error } = await sb.from('bbc_games').upsert(paid, { onConflict: 'id' });
          if (error) throw error;
        }
        for (const x of rows) if (espnOwned.has(x.id) && x.odds_api_id) await sb.from('bbc_games').update({ odds_api_id: x.odds_api_id }).eq('id', x.id);
        // a game priced by The Odds API that it no longer lists (pulled, or moved): lock it now
        // (listed = still carries a price; an event kept with no bookmakers counts as pulled)
        const priced = (e) => { const x = mapOddsEvent(e); return x.odds.h2h || x.odds.spreads || x.odds.totals; };
        const listed = new Set(events.filter(priced).map((e) => e.id));
        const pulled = (ours || []).filter((g) => g.odds_source !== 'espn' && g.odds_updated_at && oddsApiId(g) && !listed.has(oddsApiId(g)));
        if (pulled.length) await sb.from('bbc_games').update({ odds_updated_at: null }).in('id', pulled.map((g) => g.id));
        await sb.from('bbc_sport_sync').update({ last_error: null }).eq('sport_key', sport);
        r.odds_api = { games: rows.length, quota_remaining: res.headers.get('x-requests-remaining') };
      } catch (err) {
        if (!(err instanceof BudgetError)) console.error('odds sync failed', sport, err);
        // the guard said no (nothing was spent): try again in 30 minutes, not after the full interval
        else await sb.from('bbc_sport_sync').update({ odds_synced_at: new Date(Date.now() - ((espn ? paidCovered : paidOther) - 30) * 60_000).toISOString() }).eq('sport_key', sport);
        await sb.from('bbc_sport_sync').update({ last_error: String(err.message || err) }).eq('sport_key', sport);
        r.odds_api_error = String(err.message || err);
      }
    }
    // ESPN right after a paid sync (so its numbers win), otherwise every 5 minutes
    if (espn && (paidRan || (await claim(sb, sport, 'espn_synced_at', 5)))) {
      if (paidRan) await sb.from('bbc_sport_sync').update({ espn_synced_at: new Date().toISOString() }).eq('sport_key', sport);
      try {
        r.espn = await syncEspnOdds(sb, sport);
      } catch (e) {
        console.error('espn odds failed', sport, e);
        r.espn_error = String(e.message || e);
      }
    }
    result[sport] = Object.keys(r).length ? r : 'cached';
  }
  return result;
}

// One game's current lines (3 credits: h2h + spreads + totals, US books). Used by live windows.
export async function fetchEventOdds(sportKey, eventId) {
  const apiKey = oddsKey();
  if (!apiKey) throw new Error('ODDS_API_KEY is not set.');
  const url = `${ODDS_API}/sports/${sportKey}/events/${encodeURIComponent(eventId)}/odds?apiKey=${apiKey}&regions=us&markets=h2h,spreads,totals&oddsFormat=american&dateFormat=iso`;
  const res = await meteredFetch('odds_api', 'live', 3, url);
  if (!res.ok) throw new Error(`Odds API ${res.status}: ${(await res.text()).slice(0, 160)}`);
  return { event: await res.json(), remaining: res.headers.get('x-requests-remaining') };
}

// The Odds API's id for a game we made from ESPN. Its event list is free (no credits), so live
// windows and props can find the game without waiting for the 6-hourly paid sync.
export async function resolveOddsApiId(sb, game) {
  const known = oddsApiId(game);
  if (known || game.is_demo) return known;
  const apiKey = oddsKey();
  if (!apiKey) return null;
  const res = await fetch(`${ODDS_API}/sports/${game.sport_key}/events?apiKey=${apiKey}&dateFormat=iso`);
  if (!res.ok) return null;
  const m = matchOddsEvent(await res.json(), game);
  if (!m) return null;
  await sb.from('bbc_games').update({ odds_api_id: m.id }).eq('id', game.id);
  return m.id;
}

export { runGrading } from './grading.mjs';

// ───────────── demo mode (no ODDS_API_KEY yet) ─────────────

const DEMO_TEAMS = {
  americanfootball_nfl: ['Kansas City Chiefs', 'Buffalo Bills', 'Philadelphia Eagles', 'Dallas Cowboys', 'Detroit Lions', 'Green Bay Packers', 'Miami Dolphins', 'San Francisco 49ers'],
  americanfootball_ncaaf: ['Georgia Bulldogs', 'Alabama Crimson Tide', 'Ohio State Buckeyes', 'Michigan Wolverines', 'Texas Longhorns', 'Florida Gators', 'Oregon Ducks', 'LSU Tigers'],
  basketball_nba: ['Boston Celtics', 'Denver Nuggets', 'Los Angeles Lakers', 'Miami Heat', 'Golden State Warriors', 'Milwaukee Bucks', 'New York Knicks', 'Oklahoma City Thunder'],
  basketball_ncaab: ['Duke Blue Devils', 'Kansas Jayhawks', 'Kentucky Wildcats', 'UConn Huskies', 'Gonzaga Bulldogs', 'Houston Cougars'],
  icehockey_nhl: ['Florida Panthers', 'Tampa Bay Lightning', 'Edmonton Oilers', 'New York Rangers', 'Colorado Avalanche', 'Dallas Stars'],
  baseball_mlb: ['New York Yankees', 'Los Angeles Dodgers', 'Atlanta Braves', 'Houston Astros', 'Chicago Cubs', 'Boston Red Sox'],
  soccer_epl: ['Arsenal', 'Manchester City', 'Liverpool', 'Chelsea', 'Tottenham Hotspur', 'Newcastle United'],
  soccer_usa_mls: ['Inter Miami CF', 'LA Galaxy', 'Columbus Crew', 'Seattle Sounders FC', 'Orlando City SC', 'Atlanta United FC'],
  mma_mixed_martial_arts: ['Fighter Red Corner', 'Fighter Blue Corner', 'Contender A', 'Contender B'],
};
// [typical total, spread step, score generator]
const DEMO_SHAPE = {
  americanfootball_nfl: { total: 45.5, spreadMax: 9, score: () => 10 + Math.round(Math.random() * 24) },
  americanfootball_ncaaf: { total: 52.5, spreadMax: 17, score: () => 10 + Math.round(Math.random() * 35) },
  basketball_nba: { total: 226.5, spreadMax: 11, score: () => 98 + Math.round(Math.random() * 30) },
  basketball_ncaab: { total: 144.5, spreadMax: 12, score: () => 60 + Math.round(Math.random() * 25) },
  icehockey_nhl: { total: 6.5, spreadMax: 0, score: () => Math.round(Math.random() * 5) },
  baseball_mlb: { total: 8.5, spreadMax: 0, score: () => Math.round(Math.random() * 8) },
  soccer_epl: { total: 2.5, spreadMax: 0, score: () => Math.round(Math.random() * 3), draw: true },
  soccer_usa_mls: { total: 2.5, spreadMax: 0, score: () => Math.round(Math.random() * 3), draw: true },
  mma_mixed_martial_arts: { total: null, spreadMax: 0, score: () => 0, fight: true },
};

const priceFromProb = (p) => (p >= 0.5 ? -Math.round((p / (1 - p)) * 100) : Math.round(((1 - p) / p) * 100));

async function seedDemoGames(sb, sport) {
  const { count } = await sb
    .from('bbc_games')
    .select('id', { count: 'exact', head: true })
    .eq('sport_key', sport)
    .eq('completed', false)
    .gt('commence_time', new Date().toISOString());
  if ((count || 0) >= 2) return 'demo-cached';

  const teams = [...DEMO_TEAMS[sport]].sort(() => Math.random() - 0.5);
  const shape = DEMO_SHAPE[sport];
  const rows = [];
  for (let i = 0; i + 1 < teams.length; i += 2) {
    const fav = Math.random() * 0.3 + 0.52; // home win probability 52–82%
    const odds = {};
    if (shape.draw) {
      const draw = 0.26;
      odds.h2h = [
        { name: teams[i + 1], price: priceFromProb(fav * (1 - draw) * 0.95) },
        { name: teams[i], price: priceFromProb((1 - fav) * (1 - draw) * 0.95) },
        { name: 'Draw', price: priceFromProb(draw * 0.95) },
      ];
    } else {
      odds.h2h = [
        { name: teams[i + 1], price: priceFromProb(fav + 0.02) },
        { name: teams[i], price: priceFromProb(1 - fav + 0.02) },
      ];
    }
    if (shape.spreadMax > 0) {
      const pts = Math.max(1, Math.round(((fav - 0.5) / 0.32) * shape.spreadMax)) + 0.5;
      odds.spreads = [
        { name: teams[i + 1], price: -110, point: -pts },
        { name: teams[i], price: -110, point: pts },
      ];
    }
    if (shape.total) {
      const total = shape.total + Math.round((Math.random() - 0.5) * 4);
      odds.totals = [
        { name: 'Over', price: -110, point: total },
        { name: 'Under', price: -110, point: total },
      ];
    }
    const start = new Date(Date.now() + (25 + i * 20) * 60_000);
    start.setMinutes(Math.ceil(start.getMinutes() / 5) * 5, 0, 0);
    rows.push({
      id: `demo_${sport}_${Date.now()}_${i}`,
      sport_key: sport,
      sport_title: sportByKey[sport].short,
      commence_time: start.toISOString(),
      home_team: teams[i + 1],
      away_team: teams[i],
      odds,
      bookmaker: 'Demo lines',
      is_demo: true,
      odds_updated_at: new Date().toISOString(),
    });
  }
  const { error } = await sb.from('bbc_games').upsert(rows, { onConflict: 'id' });
  if (error) throw error;
  return { demo_games: rows.length };
}
