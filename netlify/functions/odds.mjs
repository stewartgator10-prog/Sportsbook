// POST /api/odds  { sports: ["americanfootball_nfl", …] }
// Refreshes the shared odds cache for those sports if it is stale.
import { adminClient, json, syncOdds, validSports } from '../lib/server.mjs';
import { canSpend } from '../lib/meter.mjs';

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
    // Live windows need paid lines. When the usage guards say there's no room for them (out of
    // credits, or holding the reserve for settling bets), the board hides "Go live".
    const liveOk = await canSpend('odds_api', 'live', 3, { sb }).catch(() => false);
    const backup = liveOk ? [] : sports;
    return json({ ok: true, demo: !process.env.ODDS_API_KEY, backup, result });
  } catch (err) {
    console.error(err);
    return json({ error: 'Could not refresh the board.' }, 500);
  }
};

export const config = { path: '/api/odds' };
