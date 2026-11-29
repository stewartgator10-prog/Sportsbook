// Shared server-side helpers for Netlify Functions.
import { createClient } from '@supabase/supabase-js';
import { SPORT_KEYS, sportByKey } from '../../src/lib/sports.js';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from '../../src/config.js';

const ODDS_API = 'https://api.the-odds-api.com/v4';
const PREFERRED_BOOKS = ['draftkings', 'fanduel', 'betmgm', 'williamhill_us', 'betrivers', 'espnbet'];

export function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

export function supabaseUrl() {
  return process.env.SUPABASE_URL || SUPABASE_URL;
}

// Publishable-key client: same rights as a browser (RPCs check secrets themselves).
export function publicClient() {
  return createClient(supabaseUrl(), SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
}

// Service-role client: needed to write the shared odds/scores cache.
export function adminClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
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
  let bookmaker = null;
  for (const key of ['h2h', 'spreads', 'totals']) {
    const m = pickMarket(ev.bookmakers || [], key);
    if (m) {
      odds[key] = m.outcomes;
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
    bookmaker,
    is_demo: false,
    odds_updated_at: new Date().toISOString(),
  };
}

export async function syncOdds(sb, sports) {
  const apiKey = process.env.ODDS_API_KEY;
  const ttl = Number(process.env.ODDS_TTL_MINUTES || 60);
  const result = {};
  for (const sport of validSports(sports)) {
    if (!(await claim(sb, sport, 'odds_synced_at', ttl))) {
      result[sport] = 'cached';
      continue;
    }
    if (!apiKey) {
      result[sport] = await seedDemoGames(sb, sport);
      continue;
    }
    try {
      const url = `${ODDS_API}/sports/${sport}/odds?apiKey=${apiKey}&regions=us&markets=h2h,spreads,totals&oddsFormat=american&dateFormat=iso`;
      const res = await fetch(url);
      const remaining = res.headers.get('x-requests-remaining');
      if (!res.ok) throw new Error(`Odds API ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const events = await res.json();
      const rows = events.map(mapOddsEvent).filter((r) => r.odds.h2h || r.odds.spreads || r.odds.totals);
      if (rows.length) {
        const { error } = await sb.from('bbc_games').upsert(rows, { onConflict: 'id' });
        if (error) throw error;
      }
      await sb.from('bbc_sport_sync').update({ last_error: null }).eq('sport_key', sport);
      result[sport] = { games: rows.length, quota_remaining: remaining };
    } catch (err) {
      console.error('odds sync failed', sport, err);
      await sb.from('bbc_sport_sync').update({ last_error: String(err.message || err) }).eq('sport_key', sport);
      result[sport] = { error: String(err.message || err) };
    }
  }
  return result;
}

// Pull final (and live) scores for sports that have bets riding on started games, then grade.
export async function syncScores(sb, { minIntervalMinutes = 10 } = {}) {
  const apiKey = process.env.ODDS_API_KEY;
  const startedBefore = new Date(Date.now() - 45 * 60_000).toISOString();
  const { data: legs, error } = await sb
    .from('bbc_bet_legs')
    .select('game_id, bbc_games!inner(id, sport_key, commence_time, completed, is_demo, home_team, away_team)')
    .eq('status', 'pending')
    .neq('market', 'prop')
    .eq('bbc_games.completed', false)
    .lt('bbc_games.commence_time', startedBefore);
  if (error) throw error;

  const games = new Map();
  for (const l of legs) games.set(l.bbc_games.id, l.bbc_games);
  const demo = [...games.values()].filter((g) => g.is_demo);
  const realSports = [...new Set([...games.values()].filter((g) => !g.is_demo).map((g) => g.sport_key))];
  const result = { demo_finished: 0, sports: {} };

  for (const g of demo) {
    if (await finishDemoGame(sb, g)) result.demo_finished++;
  }

  for (const sport of realSports) {
    if (!apiKey) break;
    if (!(await claim(sb, sport, 'scores_synced_at', minIntervalMinutes))) {
      result.sports[sport] = 'cached';
      continue;
    }
    try {
      const res = await fetch(`${ODDS_API}/sports/${sport}/scores?apiKey=${apiKey}&daysFrom=3&dateFormat=iso`);
      if (!res.ok) throw new Error(`Scores API ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const events = await res.json();
      let updated = 0;
      for (const ev of events) {
        if (!ev.scores?.length) continue;
        const score = (team) => {
          const s = ev.scores.find((x) => x.name === team);
          return s ? parseInt(s.score, 10) : null;
        };
        const home = score(ev.home_team);
        const away = score(ev.away_team);
        if (home === null || away === null || Number.isNaN(home) || Number.isNaN(away)) continue;
        const { error: upErr, count } = await sb
          .from('bbc_games')
          .update({ home_score: home, away_score: away, completed: !!ev.completed, scores_updated_at: new Date().toISOString() }, { count: 'exact' })
          .eq('id', ev.id)
          .eq('completed', false);
        if (upErr) throw upErr;
        updated += count || 0;
      }
      result.sports[sport] = { updated };
    } catch (err) {
      console.error('scores sync failed', sport, err);
      await sb.from('bbc_sport_sync').update({ last_error: String(err.message || err) }).eq('sport_key', sport);
      result.sports[sport] = { error: String(err.message || err) };
    }
  }

  const { data: graded, error: gradeErr } = await sb.rpc('bbc_grade_completed_games');
  if (gradeErr) throw gradeErr;
  result.graded_legs = graded;
  return result;
}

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

// Demo games "finish" 45 minutes after kickoff with a random final.
async function finishDemoGame(sb, g) {
  const shape = DEMO_SHAPE[g.sport_key];
  let home = shape.score();
  let away = shape.score();
  if (shape.fight) {
    home = Math.random() < 0.55 ? 1 : 0;
    away = 1 - home;
  } else if (!shape.draw) {
    while (home === away) away = shape.score();
  }
  const { error } = await sb
    .from('bbc_games')
    .update({ home_score: home, away_score: away, completed: true, scores_updated_at: new Date().toISOString() })
    .eq('id', g.id)
    .eq('completed', false);
  if (error) throw error;
  return true;
}
