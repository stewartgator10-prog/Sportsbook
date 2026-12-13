// POST /api/odds  { sports: ["americanfootball_nfl", …] }
// Refreshes the shared odds cache for those sports if it is stale.
import { adminClient, json, syncOdds, validSports } from '../lib/server.mjs';
import { canSpend, nextReset } from '../lib/meter.mjs';
import { ESPN_PATHS } from '../lib/espn.mjs';
import { env, oddsKey, sgoKey } from '../lib/env.mjs';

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
    // Sports with no line source right now (ESPN doesn't cover them and the paid feed can't be
    // used): their stale games say "no picks today" instead of "updating".
    const linesOk = await canSpend('odds_api', 'lines', 3, { sb }).catch(() => false);
    const frozen = linesOk ? [] : sports.filter((k) => !ESPN_PATHS[k]);
    // Player picks: when neither feed can be used, the date they're back (the earlier reset)
    const backOn = [];
    if (sgoKey() && !(await canSpend('sgo', 'props', 1, { sb }).catch(() => false))) backOn.push(nextReset(Date.now(), Number(env('SGO_RESET_DAY') || 1)));
    if (oddsKey() && !(await canSpend('odds_api', 'props', 2, { sb }).catch(() => false))) backOn.push(nextReset(Date.now(), Number(env('ODDS_API_RESET_DAY') || 1)));
    const propsBack = backOn.length === [sgoKey(), oddsKey()].filter(Boolean).length && backOn.length ? backOn.sort()[0] : null;
    return json({ ok: true, demo: !process.env.ODDS_API_KEY, backup, frozen, props_back: propsBack, result });
  } catch (err) {
    console.error(err);
    return json({ error: 'Could not refresh the board.' }, 500);
  }
};

export const config = { path: '/api/odds' };
