// POST /api/props { gameId } → player TD props (Anytime TD, First TD) for one NFL game.
// Loaded the first time someone opens the game, then cached on the game for 2 hours.
// Source: Sports Game Odds (1 game per request), falling back to The Odds API (~2 credits).
import { adminClient, json } from '../lib/server.mjs';
import { oddsKey } from '../lib/env.mjs';
import { norm } from '../lib/espn.mjs';
import { fetchEventById, fetchEventsInWindow, hasSgo, matchSgoEvent, parseTdProps } from '../lib/sgo.mjs';

const TTL_MS = 2 * 3600_000;
const SPORTS = new Set(['americanfootball_nfl']);

async function fromSgo(sb, game) {
  if (!hasSgo()) return null;
  let event = game.sgo_event_id ? await fetchEventById(game.sgo_event_id) : null;
  if (!event) {
    // One request maps the whole kickoff slot; remember every match so later lookups cost 1.
    const t = new Date(game.commence_time).getTime();
    const events = await fetchEventsInWindow(game.sport_key, new Date(t - 45 * 60_000).toISOString(), new Date(t + 45 * 60_000).toISOString());
    const { data: slot } = await sb
      .from('bbc_games')
      .select('id, home_team, away_team, commence_time')
      .eq('sport_key', game.sport_key)
      .gte('commence_time', new Date(t - 45 * 60_000).toISOString())
      .lte('commence_time', new Date(t + 45 * 60_000).toISOString());
    for (const g of slot || []) {
      const m = matchSgoEvent(events, g);
      if (m) await sb.from('bbc_games').update({ sgo_event_id: m.event.eventID }).eq('id', g.id);
      if (g.id === game.id) event = m?.event || null;
    }
  }
  if (!event) return null;
  const props = parseTdProps(event, game);
  return props.anytime.length || props.first.length ? { ...props, source: 'sports_game_odds' } : null;
}

async function fromOddsApi(game) {
  const key = oddsKey();
  if (!key || game.is_demo) return null;
  const url = `https://api.the-odds-api.com/v4/sports/${game.sport_key}/events/${game.id}/odds?apiKey=${key}&regions=us&markets=player_anytime_td,player_1st_td&oddsFormat=american`;
  const res = await fetch(url);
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
  if (!SPORTS.has(game.sport_key)) return json({ error: 'Player props are NFL only for now.' }, 400);

  const fresh = game.props?.updated_at && Date.now() - new Date(game.props.updated_at).getTime() < TTL_MS;
  if (fresh || new Date(game.commence_time).getTime() <= Date.now()) return json({ ok: true, cached: true, props: game.props });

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
      props = await fromOddsApi(game);
    } catch (e) {
      errors.push(e.message);
    }
  }
  if (!props) return json({ ok: false, props: game.props, error: 'No player props are posted for this game yet.', detail: errors });
  props.updated_at = new Date().toISOString();
  await sb.from('bbc_games').update({ props }).eq('id', game.id);
  return json({ ok: true, props });
};

export const config = { path: '/api/props' };
