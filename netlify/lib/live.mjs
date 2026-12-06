// Live betting: player-triggered 90-second windows on NFL / college football games,
// and the after-the-fact check that voids live legs priced before a score or turnover.
import { fetchEventOdds, mapOddsEvent, oddsApiId } from './server.mjs';
import { sameTeam } from './espn-odds.mjs';
import { ensureEspnId, readLive } from './calls.mjs';
import { fetchSummaryJson, norm, scorerFromText } from './espn.mjs';
import { LADDER_VERSION, findSgoEvent, hasSgo, parseOuProps, parseTdProps, vetProps } from './sgo.mjs';

export const WINDOW_SECONDS = 90;
export const NBA_WINDOW_SECONDS = 60; // basketball moves faster
const REUSE_MS = 20_000; // another window refreshed this game this recently: reuse, no credits
// Possession changes and kicking swings move a live line like a score does.
const TURNOVER = /interception|fumble recovery \(opponent\)|muffed punt recovery \(opponent\)|blocked|safety|field goal missed|missed field goal|turnover on downs/i;

const article = (s) => (/^[aeiou]/i.test(s) ? 'an' : 'a');

// The play that should have moved the line, if any, between when a leg's price was set and
// when the bet went in. A 3-second cushion on each side absorbs clock differences.
// Basketball scores all the time, so it isn't "any score": a live NBA leg is voided when the
// margin swings 4+ points or 6+ points go up between its price and the bet.
export const NBA_SWING = { margin: 4, total: 6 };
// Late and close, a single basket moves the line a lot: in the last 5 minutes of the 4th
// quarter and in overtime, any score between the price and the bet voids it.
function crunchTime(p) {
  const period = Number(p?.period?.number ?? p?.period ?? 0);
  const [m, s] = String(p?.clock?.displayValue ?? p?.clock ?? '12:00').split(':').map((x) => parseFloat(x) || 0);
  return period > 4 || (period === 4 && m * 60 + s <= 300);
}
function scoreAt(plays, t) {
  let last = null;
  for (const p of plays) {
    if (!p.wallclock || p.awayScore === undefined) continue;
    if (new Date(p.wallclock).getTime() <= t) last = p;
    else break;
  }
  return last ? { away: Number(last.awayScore), home: Number(last.homeScore) } : null;
}
export function basketballSwing(plays, oddsAt, placedAt) {
  const from = new Date(oddsAt).getTime() + 3000;
  const to = new Date(placedAt).getTime() + 3000;
  const sorted = plays.filter((p) => p.wallclock).sort((a, b) => new Date(a.wallclock) - new Date(b.wallclock));
  const a = scoreAt(sorted, from) || { away: 0, home: 0 };
  const b = scoreAt(sorted, to);
  if (!b) return null;
  const margin = Math.abs((b.home - b.away) - (a.home - a.away));
  const total = b.home + b.away - (a.home + a.away);
  const last = [...sorted].reverse().find((p) => new Date(p.wallclock).getTime() <= to);
  const late = crunchTime(last);
  if (late ? total === 0 : margin < NBA_SWING.margin && total < NBA_SWING.total) return null;
  return { ...last, swing: { margin, total, from: a, to: b }, type: { text: `${total}-point burst` } };
}

export function lineMover(plays, oddsAt, placedAt, sportKey = 'americanfootball_nfl') {
  if (String(sportKey).startsWith('basketball')) return basketballSwing(plays, oddsAt, placedAt);
  const from = new Date(oddsAt).getTime() + 3000;
  const to = new Date(placedAt).getTime() + 3000;
  return (
    plays.find((p) => {
      if (!p.wallclock) return false;
      const t = new Date(p.wallclock).getTime();
      return t > from && t <= to && (p.scoringPlay || p.isTurnover || TURNOVER.test(p.type?.text || '') || bigPlay(p));
    }) || null
  );
}

// A 20+ yard gain from scrimmage, or a 20+ yard penalty, moves a live line as much as a score
// does. Kickoffs and punts don't count (their yardage is the kick, not a swing).
const KICKS = /kickoff|punt|field goal good|extra point|timeout|end of/i;
// Kick returns: "… D.Meyers to CIN 28 for 26 yards" → 26. A routine kickoff runback is ~25,
// so only a 40+ yard kickoff return or a 20+ yard punt return counts as a swing.
export function returnYards(p) {
  const m = [...String(p.text || '').matchAll(/ for (-?\d+) yards?/g)];
  return m.length ? Number(m[m.length - 1][1]) : 0;
}
export const bigReturn = (p) => {
  const t = p.type?.text || '';
  if (/kickoff/i.test(t)) return returnYards(p) >= 40;
  if (/punt/i.test(t)) return returnYards(p) >= 20;
  return false;
};
export const bigPlay = (p) => (Number(p.statYardage) >= 20 && !KICKS.test(p.type?.text || '')) || bigReturn(p);

export function moverReason(p) {
  if (p.swing) return `a ${p.swing.total}-point burst (${p.swing.from.away}-${p.swing.from.home} → ${p.swing.to.away}-${p.swing.to.home})`;
  if (!p.scoringPlay && !p.isTurnover && !TURNOVER.test(p.type?.text || '') && bigPlay(p)) {
    if (bigReturn(p)) return `a ${returnYards(p)}-yard ${/punt/i.test(p.type?.text || '') ? 'punt' : 'kick'} return`;
    return p.isPenalty ? `a ${p.statYardage}-yard penalty` : `a ${p.statYardage}-yard gain`;
  }
  const what = (p.type?.text || 'big play').toLowerCase();
  return `${article(what)} ${what}`;
}

// Live TD scorer odds: only what the books still offer, minus anyone who already scored.
// First TD closes as soon as anyone has scored a touchdown.
export function liveTdProps(event, game, L) {
  const props = parseTdProps(event, game);
  const scored = new Set(
    (L?.scoring || [])
      .filter((s) => /touchdown/i.test(s.type))
      .map((s) => scorerFromText(s.text))
      .filter(Boolean)
      .map(norm),
  );
  const anyTd = (L?.scoring || []).some((s) => /touchdown/i.test(s.type));
  return vetProps(
    {
      anytime: props.anytime.filter((p) => !scored.has(norm(p.name))),
      first: anyTd ? [] : props.first,
      ou: parseOuProps(event, game), // live over/under lines, as the books post them
    },
    L?.injuries,
  );
}

export async function openLiveWindow(sb, { playerId, secret, gameId }) {
  const { data: opened, error } = await sb.rpc('bbc_open_live_window', { p_player: playerId, p_secret: secret, p_game: gameId });
  if (error) return { ok: false, status: 400, error: error.message };
  const windowId = opened.window_id;
  const fail = async (msg) => {
    await sb.rpc('bbc_fail_live_window', { p_window: windowId });
    return { ok: false, status: 409, error: msg, refunded: true };
  };

  try {
    const { data: game } = await sb.from('bbc_games').select('*').eq('id', gameId).single();
    const [oddsRes, L] = await Promise.all([
      game.odds_updated_at && Date.now() - new Date(game.odds_updated_at).getTime() < REUSE_MS
        ? Promise.resolve({ reused: true })
        : oddsApiId(game)
          ? fetchEventOdds(game.sport_key, oddsApiId(game)).catch((e) => ({ error: e.message }))
          : Promise.resolve({ error: 'No live lines for this game right now.' }),
      ensureEspnId(sb, game)
        .then((id) => (id ? fetchSummaryJson(game.sport_key, id) : null))
        .then((j) => (j ? readLive(j) : null))
        .catch(() => null),
    ]);

    if (L?.state === 'post' || L?.completed) {
      await sb.from('bbc_games').update({ live_state: 'post', live_detail: L.detail }).eq('id', game.id);
      return fail('That game just ended.');
    }
    if (oddsRes.error) return fail('Couldn’t reach the odds feed. Your reset wasn’t used. Try again.');
    if (!oddsRes.reused) {
      const row = mapOddsEvent(oddsRes.event);
      // an ESPN-made game keeps ESPN's team names: put The Odds API's prices under them
      if (row.home_team !== game.home_team || row.away_team !== game.away_team) {
        const to = (n) => (n === 'Over' || n === 'Under' || n === 'Draw' ? n : sameTeam(n, game.home_team) ? game.home_team : sameTeam(n, game.away_team) ? game.away_team : n);
        row.odds = Object.fromEntries(Object.entries(row.odds).map(([k, list]) => [k, list.map((o) => ({ ...o, name: to(o.name) }))]));
      }
      if (!row.odds.h2h && !row.odds.spreads && !row.odds.totals) {
        return fail('The books have this game paused right now (probably a big play). Your reset wasn’t used. Try again in a few seconds.');
      }
      const { error: upErr } = await sb
        .from('bbc_games')
        .update({ odds: row.odds, odds_times: row.odds_times, bookmaker: row.bookmaker, odds_updated_at: row.odds_updated_at })
        .eq('id', game.id);
      if (upErr) throw upErr;
    }

    // NFL: live TD scorer odds from Sports Game Odds, when the books are offering them.
    let propsLive = false;
    if (game.sport_key === 'americanfootball_nfl' && hasSgo()) {
      try {
        const reuseProps = game.props?.live_at && Date.now() - new Date(game.props.live_at).getTime() < REUSE_MS;
        if (reuseProps) propsLive = (game.props.anytime?.length || 0) + (game.props.first?.length || 0) > 0;
        else {
          const ev = await findSgoEvent(sb, game);
          if (ev?.status?.live || ev?.status?.started) {
            let p = liveTdProps(ev, game, L);
            // keep the positions and matchup line from the pregame load
            const pos = {};
            for (const x of [...(game.props?.anytime || []), ...(game.props?.first || []), ...Object.values(game.props?.ou || {}).flat()]) if (x.pos) pos[x.id] = x.pos;
            const tag = (x) => (pos[x.id] ? { ...x, pos: pos[x.id] } : x);
            p = { ...p, anytime: p.anytime.map(tag), first: p.first.map(tag), ou: Object.fromEntries(Object.entries(p.ou || {}).map(([k, l]) => [k, l.map(tag)])), matchup: game.props?.matchup };
            if (p.anytime.length || p.first.length || Object.values(p.ou).some((l) => l.length)) {
              const now = new Date().toISOString();
              await sb
                .from('bbc_games')
                .update({ props: { ...p, source: 'sports_game_odds', ladder: LADDER_VERSION, updated_at: now, live_at: now, odds_at: now } })
                .eq('id', game.id);
              propsLive = true;
            }
          }
        }
      } catch (e) {
        console.error('live props', game.id, e.message);
      }
    }

    const { data: act, error: actErr } = await sb.rpc('bbc_activate_live_window', {
      p_window: windowId,
      p_seconds: String(game.sport_key).startsWith('basketball') ? NBA_WINDOW_SECONDS : WINDOW_SECONDS,
      p_away: L?.awayScore ?? null,
      p_home: L?.homeScore ?? null,
      p_detail: L?.detail || null,
      p_props_live: propsLive,
    });
    if (actErr) throw actErr;
    if (L) await sb.from('bbc_games').update({ live_state: L.state, live_detail: L.detail, away_score: L.awayScore, home_score: L.homeScore }).eq('id', game.id);
    return { ok: true, ...act, props_live: propsLive, reused: !!oddsRes.reused, credits_left: oddsRes.remaining ?? null };
  } catch (e) {
    console.error('live window', gameId, e);
    return fail('Something went wrong pulling live odds. Your reset wasn’t used.');
  }
}

// Check unchecked live legs against ESPN's play-by-play. A score or turnover between the
// leg's price time and the bet → void the leg. Otherwise mark it checked once ESPN has
// logged plays past the bet (or after 5 minutes).
export async function runLiveChecks(sb, { roomId = null } = {}) {
  const out = { checked: 0, voided: [], errors: [] };
  let q = sb
    .from('bbc_bet_legs')
    .select('id, game_id, odds_at, label, bet_id, bbc_bets!inner(created_at)')
    .eq('live', true)
    .eq('status', 'pending')
    .is('live_checked_at', null)
    .limit(200);
  if (roomId) q = q.eq('room_id', roomId);
  const { data: legs, error } = await q;
  if (error) {
    out.errors.push(error.message);
    return out;
  }
  if (!legs?.length) return out;

  const byGame = {};
  for (const l of legs) (byGame[l.game_id] ||= []).push(l);
  for (const [gameId, list] of Object.entries(byGame)) {
    try {
      const { data: game } = await sb.from('bbc_games').select('*').eq('id', gameId).single();
      const id = game && (await ensureEspnId(sb, game));
      if (!id) continue;
      const L = readLive(await fetchSummaryJson(game.sport_key, id));
      const lastWall = Math.max(0, ...L.plays.map((p) => (p.wallclock ? new Date(p.wallclock).getTime() : 0)));
      const done = [];
      for (const leg of list) {
        const placedAt = leg.bbc_bets.created_at;
        const oddsAt = leg.odds_at || new Date(new Date(placedAt).getTime() - 60_000).toISOString();
        const mover = lineMover(L.plays, oddsAt, placedAt, game.sport_key);
        if (mover) {
          const { error: vErr } = await sb.rpc('bbc_void_live_leg', { p_leg: leg.id, p_reason: moverReason(mover) });
          if (vErr) throw vErr;
          out.voided.push(`${leg.label}: ${moverReason(mover)}`);
        } else if (lastWall >= new Date(placedAt).getTime() + 15_000 || Date.now() - new Date(placedAt).getTime() > 5 * 60_000 || L.completed) {
          done.push(leg.id);
        }
      }
      if (done.length) {
        const { error: mErr } = await sb.rpc('bbc_mark_live_checked', { p_legs: done });
        if (mErr) throw mErr;
        out.checked += done.length;
      }
    } catch (e) {
      out.errors.push(`${gameId}: ${e.message}`);
    }
  }
  return out;
}
