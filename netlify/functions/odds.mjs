// POST /api/odds  { sports: ["americanfootball_nfl", …] }
// Refreshes the shared odds cache for those sports if it is stale.
import { adminClient, json, syncOdds, validSports } from '../lib/server.mjs';
import { canSpend, nextReset } from '../lib/meter.mjs';
import { ESPN_PATHS } from '../lib/espn.mjs';
import { env, oddsKey, sgoKey } from '../lib/env.mjs';

// What the board can offer right now, from the usage guards. Reads our own table only (no paid calls).
async function boardStatus(sb, sports) {
  const fmt = (provider) => nextReset(Date.now(), Number(env(provider === 'sgo' ? 'SGO_RESET_DAY' : 'ODDS_API_RESET_DAY') || 1));
  // Live windows need paid lines. When there's no room for them (out of credits, or holding the
  // reserve for settling bets), the board hides "Go live".
  const liveOk = await canSpend('odds_api', 'live', 3, { sb }).catch(() => false);
  // Sports with no line source right now (ESPN doesn't cover them and the paid feed can't be
  // used): their games say "no picks today" instead of "updating".
  const linesOk = await canSpend('odds_api', 'lines', 3, { sb }).catch(() => false);
  const frozen = linesOk ? [] : sports.filter((k) => !ESPN_PATHS[k]);
  // Player picks: when neither feed can be used, the date they're back (the earlier reset)
  const backOn = [];
  if (sgoKey() && !(await canSpend('sgo', 'props', 1, { sb }).catch(() => false))) backOn.push(fmt('sgo'));
  if (oddsKey() && !(await canSpend('odds_api', 'props', 2, { sb }).catch(() => false))) backOn.push(fmt('odds_api'));
  const feeds = [sgoKey(), oddsKey()].filter(Boolean).length;
  return {
    backup: liveOk ? [] : sports,
    frozen,
    lines_back: frozen.length && oddsKey() ? fmt('odds_api') : null,
    props_back: feeds && backOn.length === feeds ? backOn.sort()[0] : null,
  };
}

export default async (req) => {
  const sb = adminClient();
  if (!sb) return json({ error: 'SUPABASE_SERVICE_ROLE_KEY is not set on this site.' }, 500);
  // GET /api/odds?sports=a,b: status only (for the host form), no refresh
  if (req.method === 'GET') {
    const sports = validSports(String(new URL(req.url).searchParams.get('sports') || '').split(','));
    try {
      return json({ ok: true, ...(await boardStatus(sb, sports)) });
    } catch {
      return json({ ok: false }, 500);
    }
  }
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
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
    return json({ ok: true, demo: !process.env.ODDS_API_KEY, ...(await boardStatus(sb, sports)), result });
  } catch (err) {
    console.error(err);
    return json({ error: 'Could not refresh the board.' }, 500);
  }
};

export const config = { path: '/api/odds' };
