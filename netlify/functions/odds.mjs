// POST /api/odds  { sports: ["americanfootball_nfl", …] }
// Refreshes the shared odds cache for those sports if it is stale.
import { adminClient, json, syncOdds, validSports } from '../lib/server.mjs';

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  const sb = adminClient();
  if (!sb) return json({ error: 'SUPABASE_SERVICE_ROLE_KEY is not set on this site.' }, 500);
  let body = {};
  try {
    body = await req.json();
  } catch {
    /* empty body */
  }
  const sports = validSports(body.sports).slice(0, 9);
  if (!sports.length) return json({ error: 'Pick at least one sport.' }, 400);
  try {
    const result = await syncOdds(sb, sports);
    // sports whose lines come from the ESPN backup right now: pregame only, no live betting
    const { data: rows } = await sb.from('bbc_sport_sync').select('sport_key, last_error').in('sport_key', sports);
    const backup = (rows || []).filter((r) => r.last_error).map((r) => r.sport_key);
    return json({ ok: true, demo: !process.env.ODDS_API_KEY, backup, result });
  } catch (err) {
    console.error(err);
    return json({ error: 'Could not refresh the board.' }, 500);
  }
};

export const config = { path: '/api/odds' };
