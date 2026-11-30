// Mid-game settlement from ESPN's play-by-play. Only what can't change any more settles
// early; everything else (yardage props, moneylines, spreads) waits for the final.
//   Anytime TD      → won once the player scores
//   First TD        → won / lost once the game's first touchdown is in
//   Passing TDs O/U → Over won / Under lost once the QB passes the line
//   Game total O/U  → Over won / Under lost once the combined score passes the line
// A score only counts once ESPN has logged a later play (the try or the kickoff), so a
// touchdown taken away on replay review never pays.
import { ensureEspnId, readLive } from './calls.mjs';
import { fetchSummaryJson, personKey, scorerFromText } from './espn.mjs';

export const LIVE_MARKETS = ['player_td', 'player_first_td', 'player_pass_tds', 'totals'];
export const LIVE_SPORTS = ['americanfootball_nfl', 'americanfootball_ncaaf'];

export const tdName = (label) => String(label || '').replace(/ (anytime|first) TD$/i, '');
export const ouName = (label) => String(label || '').split(/ (?:Over|Under) /)[0];
export const quarter = (s) => (s?.period ? `${s.period > 4 ? 'OT' : `Q${s.period}`}${s.clock ? ` ${s.clock}` : ''}` : '');

export function samePerson(a, b) {
  const x = personKey(a);
  const y = personKey(b);
  return !!x && !!y && (x === y || (x.length > 5 && y.length > 5 && (x.endsWith(y) || y.endsWith(x))));
}

// Scoring plays in game order: scorer, passer, score after it, and whether it's confirmed.
export function scoringPlays(L) {
  const wall = {};
  let lastWall = 0;
  for (const p of L?.plays || []) {
    if (!p.wallclock) continue;
    const t = new Date(p.wallclock).getTime();
    if (p.id) wall[String(p.id)] = t;
    lastWall = Math.max(lastWall, t);
  }
  return (L?.scoring || []).map((s) => {
    const at = (s.id && wall[s.id]) || null;
    return {
      td: /touchdown/i.test(s.type),
      scorer: /touchdown/i.test(s.type) ? scorerFromText(s.text) : null,
      passer: String(s.text || '').match(/ pass from (.+?)(?: \(|$)/i)?.[1]?.trim() || null,
      text: s.text,
      period: s.period,
      clock: s.clock,
      total: Number.isFinite(s.away) && Number.isFinite(s.home) ? s.away + s.home : null,
      at,
      confirmed: !!at && lastWall > at,
    };
  });
}

const why = (s) => [s.text, quarter(s)].filter(Boolean).join(', ');

// legs: pending legs on one game { id, market, selection, point, label } → [{ id, status, reason }]
export function liveGrades(legs, L) {
  const plays = scoringPlays(L);
  const sure = plays.filter((p) => p.confirmed);
  const tds = plays.filter((p) => p.td);
  const out = [];
  for (const leg of legs) {
    const point = Number(leg.point);
    if (leg.market === 'player_td') {
      const s = sure.find((p) => p.td && samePerson(p.scorer, tdName(leg.label)));
      if (s) out.push({ id: leg.id, status: 'won', reason: `Scored: ${why(s)}` });
    } else if (leg.market === 'player_first_td') {
      const first = tds[0];
      if (first?.confirmed) {
        const mine = samePerson(first.scorer, tdName(leg.label));
        out.push({ id: leg.id, status: mine ? 'won' : 'lost', reason: `First TD: ${why(first)}` });
      }
    } else if (leg.market === 'player_pass_tds' && Number.isFinite(point)) {
      const name = ouName(leg.label);
      const thrown = sure.filter((p) => p.td && p.passer && samePerson(p.passer, name));
      if (thrown.length > point) {
        const over = leg.selection.split('|')[1] === 'over';
        out.push({ id: leg.id, status: over ? 'won' : 'lost', reason: `${name} has ${thrown.length} TD passes (latest: ${why(thrown[thrown.length - 1])})` });
      }
    } else if (leg.market === 'totals' && Number.isFinite(point)) {
      const s = [...sure].reverse().find((p) => p.total !== null);
      if (s && s.total > point) {
        out.push({ id: leg.id, status: leg.selection === 'Over' ? 'won' : 'lost', reason: `${s.total} points already on the board (${quarter(s) || 'live'})` });
      }
    }
  }
  return out;
}

// Grade what can be graded on football games in progress (optionally one room's).
export async function runLiveSettle(sb, { roomId = null } = {}) {
  const out = { graded: 0, games: 0, errors: [] };
  let q = sb
    .from('bbc_bet_legs')
    .select('id, game_id, market, selection, point, label, live, live_checked_at, bbc_games!inner(id, sport_key, espn_event_id, commence_time, completed, home_team, away_team)')
    .eq('status', 'pending')
    .in('market', LIVE_MARKETS)
    .eq('bbc_games.completed', false)
    .in('bbc_games.sport_key', LIVE_SPORTS)
    .lte('bbc_games.commence_time', new Date().toISOString())
    .limit(1000);
  if (roomId) q = q.eq('room_id', roomId);
  const { data: legs, error } = await q;
  if (error) {
    out.errors.push(error.message);
    return out;
  }
  const byGame = {};
  for (const l of legs || []) if (!l.live || l.live_checked_at) (byGame[l.game_id] ||= []).push(l);
  for (const list of Object.values(byGame)) {
    const g = list[0].bbc_games;
    try {
      const id = await ensureEspnId(sb, g);
      if (!id) continue;
      const L = readLive(await fetchSummaryJson(g.sport_key, id));
      out.games += 1;
      if (L.completed) continue; // the final-score grading takes it from here
      const groups = {};
      for (const r of liveGrades(list, L)) (groups[`${r.status}\n${r.reason}`] ||= []).push(r.id);
      for (const [k, ids] of Object.entries(groups)) {
        const [status, reason] = k.split('\n');
        const { data: n, error: e } = await sb.rpc('bbc_grade_legs_live', { p_legs: ids, p_status: status, p_reason: reason });
        if (e) throw e;
        out.graded += n || 0;
      }
    } catch (e) {
      out.errors.push(`${g.id}: ${e.message}`);
    }
  }
  return out;
}
