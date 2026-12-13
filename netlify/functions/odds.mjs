// POST /api/odds  { sports: ["americanfootball_nfl", …] }
// Refreshes the shared odds cache for those sports if it is stale.
import { adminClient, json, syncOdds, validSports } from '../lib/server.mjs';
import { canSpend, whenBack } from '../lib/meter.mjs';
import { ESPN_PATHS } from '../lib/espn.mjs';
import { oddsKey, sgoKey } from '../lib/env.mjs';

// What the board can offer right now, from the usage guards. Reads our own table only (no paid calls).
async function boardStatus(sb, sports) {
  // Live windows need paid lines. When there's no room for them (out of credits, or holding the
  // reserve for settling bets), the board hides "Go live".
  const liveOk = await canSpend('odds_api', 'live', 3, { sb }).catch(() => false);
  // Sports with no line source right now (ESPN doesn't cover them and the paid feed can't be
  // used): their games say "no picks today" instead of "updating", with the date they're back.
  const linesBack = oddsKey() ? await whenBack('odds_api', 'lines', 3, { sb }).catch(() => null) : null;
  const linesOk = !!oddsKey() && !linesBack;
  const frozen = linesOk ? [] : sports.filter((k) => !ESPN_PATHS[k]);
  // Player picks: off only when every feed can't be used; back on the earliest date one returns
  const feeds = [sgoKey() && ['sgo', 1], oddsKey() && ['odds_api', 2]].filter(Boolean);
  const backs = await Promise.all(feeds.map(([p, cost]) => whenBack(p, 'props', cost, { sb }).catch(() => null)));
  const propsBack = feeds.length && backs.every(Boolean) ? backs.sort()[0] : null;
  return { backup: liveOk ? [] : sports, frozen, lines_back: frozen.length ? linesBack : null, props_back: propsBack };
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
