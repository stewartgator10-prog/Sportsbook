// POST /api/props { gameId } → player TD props (Anytime TD, First TD) for one NFL game.
// Loaded the first time someone opens the game, then cached on the game for 2 hours.
// Source: Sports Game Odds (1 game per request), falling back to The Odds API (~2 credits).
import { adminClient, json, resolveOddsApiId } from '../lib/server.mjs';
import { meteredFetch } from '../lib/meter.mjs';
import { oddsKey } from '../lib/env.mjs';
import { norm } from '../lib/espn.mjs';
import { LADDER_VERSION, findSgoEvent, hasSgo, parseOuProps, parseTdProps, vetProps } from '../lib/sgo.mjs';
import { ensureEspnId } from '../lib/calls.mjs';
import { fetchRoster, fetchSummaryJson, injuryReport, summaryTeams, withMatchup } from '../lib/espn.mjs';

const TTL_MS = 2 * 3600_000;
// When both feeds fail, don't ask again on every board load: a feed that's out of quota is
// left alone for 30 minutes, "nothing posted yet" for 10.
const PAUSE_MS = { quota: 30 * 60_000, none: 10 * 60_000 };
const QUOTA = /\b(429|401|402)\b|rate limit|quota|OUT_OF_USAGE/i;
export const OFF_MESSAGE = {
  quota: 'Player picks are taking the day off. Pick who wins, by how much, or the total instead.',
  none: 'No player picks posted for this game yet. Check back closer to kickoff.',
};
export function propsPaused(props, now = Date.now()) {
  const off = props?.unavailable;
  return !!off && now - new Date(off.at).getTime() < (PAUSE_MS[off.kind] || 0);
}
const SPORTS = new Set(['americanfootball_nfl', 'americanfootball_ncaaf', 'basketball_nba']);

async function fromSgo(sb, game) {
  if (!hasSgo()) return null;
  const event = await findSgoEvent(sb, game);
  if (!event) return null;
  const props = { ...parseTdProps(event, game), ou: parseOuProps(event, game) };
  const any = props.anytime.length || props.first.length || Object.values(props.ou).some((l) => l.length);
  return any ? { ...props, source: 'sports_game_odds', ladder: LADDER_VERSION } : null;
}

async function fromOddsApi(sb, game) {
  const key = oddsKey();
  if (!key || game.is_demo || !game.sport_key.startsWith('americanfootball')) return null;
  const id = await resolveOddsApiId(sb, game);
  if (!id) return null;
  const url = `https://api.the-odds-api.com/v4/sports/${game.sport_key}/events/${id}/odds?apiKey=${key}&regions=us&markets=player_anytime_td,player_1st_td&oddsFormat=american`;
  const res = await meteredFetch('odds_api', 'props', 2, url);
  if (!res.ok) throw new Error(`Odds API props ${res.status}`);
  const ev = await res.json();
  const out = { anytime: new Map(), first: new Map() };
  for (const book of ev.bookmakers || []) {
    for (const m of book.markets || []) {
      const bucket = m.key === 'player_anytime_td' ? 'anytime' : m.key === 'player_1st_td' ? 'first' : null;
      if (!bucket) continue;
      for (const o of m.outcomes || []) {
        if (/^no$/i.test(o.name)) continue;
        const name = /^(yes|over)$/i.test(o.name) ? o.description : o.description || o.name;
        if (!name || !Number.isFinite(o.price) || out[bucket].has(norm(name))) continue;
        out[bucket].set(norm(name), { id: `oa_${norm(name)}`, name, team: null, price: Math.round(o.price) });
      }
    }
  }
  const sort = (m) => [...m.values()].sort((a, b) => a.price - b.price);
  const props = { anytime: sort(out.anytime), first: sort(out.first) };
  return props.anytime.length || props.first.length ? { ...props, source: 'odds_api' } : null;
}

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  const sb = adminClient();
  if (!sb) return json({ error: 'SUPABASE_SERVICE_ROLE_KEY is not set on this site.' }, 500);
  let gameId;
  try {
    ({ gameId } = await req.json());
  } catch {
    return json({ error: 'Send { gameId }.' }, 400);
  }
  const { data: game } = await sb.from('bbc_games').select('*').eq('id', gameId).single();
  if (!game) return json({ error: 'Game not found.' }, 404);
  if (!SPORTS.has(game.sport_key)) return json({ error: 'Player props are NFL, college football and NBA only for now.' }, 400);

  // cached props from before over/unders existed (no `ou`), or priced before the current
  // sportsbook ladder, count as stale
  const fresh =
    game.props?.updated_at && game.props.ou && game.props.ladder === LADDER_VERSION && Date.now() - new Date(game.props.updated_at).getTime() < TTL_MS;
  if (fresh || new Date(game.commence_time).getTime() <= Date.now()) return json({ ok: true, cached: true, props: game.props });
  if (propsPaused(game.props)) {
    const kind = game.props.unavailable.kind;
    return json({ ok: false, unavailable: kind, props: game.props, error: OFF_MESSAGE[kind] });
  }

  // Only one phone fetches at a time; the others get the cached result a moment later.
  const cutoff = new Date(Date.now() - 45_000).toISOString();
  const { data: claimed } = await sb
    .from('bbc_games')
    .update({ props_claimed_at: new Date().toISOString() })
    .eq('id', game.id)
    .or(`props_claimed_at.is.null,props_claimed_at.lt.${cutoff}`)
    .select('id');
  if (!claimed?.length) return json({ ok: true, pending: true, props: game.props });

  const errors = [];
  let props = null;
  try {
    props = await fromSgo(sb, game);
  } catch (e) {
    errors.push(e.message);
  }
  if (!props) {
    try {
      props = await fromOddsApi(sb, game);
    } catch (e) {
      errors.push(e.message);
    }
  }
  if (!props) {
    const kind = errors.some((e) => QUOTA.test(e)) ? 'quota' : 'none';
    const marked = { ...(game.props || {}), unavailable: { kind, at: new Date().toISOString() } };
    await sb.from('bbc_games').update({ props: marked }).eq('id', game.id);
    return json({ ok: false, unavailable: kind, props: marked, error: OFF_MESSAGE[kind], detail: errors });
  }
  delete props.unavailable;
  // Drop players ESPN's game-day injury report has out; tag questionable / doubtful ones.
  try {
    const espnId = await ensureEspnId(sb, game);
    if (espnId) {
      const summary = await fetchSummaryJson(game.sport_key, espnId);
      // real positions (WR vs TE), ESPN's spelling of names, and the matchup line: records + QBs
      const teams = summaryTeams(summary);
      const rosters = await Promise.all([teams.away?.id, teams.home?.id].map((id) => fetchRoster(game.sport_key, id).catch(() => null)));
      props = withMatchup(props, summary, rosters); // [away, home]
      // then ESPN's injury report, which uses ESPN's names too
      props = vetProps(props, injuryReport(summary));
    }
  } catch (e) {
    console.error('injury report', game.id, e.message);
  }
  props.updated_at = new Date().toISOString();
  await sb.from('bbc_games').update({ props }).eq('id', game.id);
  return json({ ok: true, props });
};

export const config = { path: '/api/props' };
