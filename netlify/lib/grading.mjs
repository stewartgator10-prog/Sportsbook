// The grading pipeline. Runs every 2 minutes (scheduled) and whenever a phone pings.
//
//   1. ESPN (free): live scores and finals for every game with something riding on it.
//   2. Sports Game Odds (backup): finals for games ESPN couldn't settle, near their end.
//   3. The Odds API (paid credits): last resort, near the end only. A 1-credit live check;
//      if the game has dropped off the live list, one 2-credit call for the final.
//   4. Math grades moneylines, spreads and totals on the final score.
//   5. Haiku grades player TD props and game props from the play-by-play, auto-settling
//      only when it's confident and an independent source agrees; otherwise the host decides.
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { anthropicKey, oddsKey } from './env.mjs';
import { ESPN_PATHS, etDate, fetchScoreboard, fetchSummary, fetchSummaryJson, firstTouchdownScorer, matchEvent, norm, personKey, lastInitial } from './espn.mjs';
import { ensureEspnId, readLive } from './calls.mjs';
import { oddsApiId, ourNames } from './espn-odds.mjs';
import { BudgetError, meteredFetch } from './meter.mjs';
import { fetchEventById, fetchEventsInWindow, hasSgo, matchSgoEvent, parseResult } from './sgo.mjs';

// Typical game length (minutes) before it's worth checking the paid sources for a final.
export const EXPECTED_MINUTES = {
  americanfootball_nfl: 175,
  americanfootball_ncaaf: 190,
  basketball_nba: 140,
  basketball_ncaab: 120,
  icehockey_nhl: 145,
  baseball_mlb: 165,
  soccer_epl: 112,
  soccer_usa_mls: 112,
  mma_mixed_martial_arts: 25,
};
const MIN = 60_000;
const nearEnd = (g, now = Date.now()) =>
  now - new Date(g.commence_time).getTime() >= (EXPECTED_MINUTES[g.sport_key] || 150) * MIN;

// Paid settle attempts back off per game (5, 15, 60 minutes, then 2, 4, 8 hours) and stop after
// that, or once a game is 3 days old: a postponed game or one no feed can match mustn't keep
// spending credits. ESPN (free) keeps trying, and the host can enter the final score.
const SETTLE_BACKOFF_MIN = [5, 15, 60, 120, 240, 480];
export const paidSettleDue = (g, now = Date.now()) =>
  (g.settle_attempts || 0) < SETTLE_BACKOFF_MIN.length &&
  (!g.settle_next_at || new Date(g.settle_next_at).getTime() <= now) &&
  now - new Date(g.commence_time).getTime() < 3 * 86_400_000;
// A feed saying "still going" isn't a failed try: check again in 10 minutes without spending one of
// the game's tries, until 4 hours past its expected end (then it counts like any other try).
const IN_PROGRESS_RECHECK_MIN = 10;
export const stillGoingFree = (g, now = Date.now()) =>
  now - new Date(g.commence_time).getTime() < ((EXPECTED_MINUTES[g.sport_key] || 150) + 240) * MIN;
async function notePaidAttempt(sb, list, now = Date.now(), { inProgress = false } = {}) {
  for (const g of list) {
    if (inProgress && stillGoingFree(g, now)) {
      g.settle_next_at = new Date(now + IN_PROGRESS_RECHECK_MIN * MIN).toISOString();
      await sb.from('bbc_games').update({ settle_next_at: g.settle_next_at }).eq('id', g.id);
      continue;
    }
    const n = (g.settle_attempts || 0) + 1;
    g.settle_attempts = n;
    g.settle_next_at = new Date(now + (SETTLE_BACKOFF_MIN[n - 1] || SETTLE_BACKOFF_MIN.at(-1)) * MIN).toISOString();
    await sb.from('bbc_games').update({ settle_attempts: n, settle_next_at: g.settle_next_at }).eq('id', g.id);
  }
}

async function claimSport(sb, sport, column, minutes) {
  await sb.from('bbc_sport_sync').upsert({ sport_key: sport }, { onConflict: 'sport_key', ignoreDuplicates: true });
  const cutoff = new Date(Date.now() - minutes * MIN).toISOString();
  const { data } = await sb
    .from('bbc_sport_sync')
    .update({ [column]: new Date().toISOString() })
    .eq('sport_key', sport)
    .or(`${column}.is.null,${column}.lt.${cutoff}`)
    .select('sport_key');
  return (data || []).length > 0;
}

async function trackedGames(sb) {
  const [{ data: legs }, { data: markets }] = await Promise.all([
    sb.from('bbc_bet_legs').select('game_id').eq('status', 'pending').not('game_id', 'is', null).limit(5000),
    sb.from('bbc_markets').select('game_id').in('status', ['open', 'locked']).not('game_id', 'is', null).limit(5000),
  ]);
  const ids = [...new Set([...(legs || []), ...(markets || [])].map((r) => r.game_id))];
  if (!ids.length) return [];
  const { data: games } = await sb.from('bbc_games').select('*').in('id', ids).lte('commence_time', new Date().toISOString());
  return games || [];
}

async function saveScore(sb, game, { home, away, completed, state, detail, source, extra = {} }) {
  const patch = { scores_updated_at: new Date().toISOString(), ...extra };
  if (Number.isFinite(home) && Number.isFinite(away)) {
    patch.home_score = home;
    patch.away_score = away;
  }
  if (state) patch.live_state = state;
  if (detail) patch.live_detail = detail;
  if (completed && Number.isFinite(home) && Number.isFinite(away)) {
    patch.completed = true;
    patch.final_source = source;
    patch.live_state = 'post';
  }
  await sb.from('bbc_games').update(patch).eq('id', game.id).eq('completed', false);
  Object.assign(game, patch);
}

// 1 ─ ESPN
async function espnPass(sb, games, result) {
  const bySport = {};
  for (const g of games) if (!g.completed && ESPN_PATHS[g.sport_key]) (bySport[g.sport_key] ||= []).push(g);
  for (const [sport, list] of Object.entries(bySport)) {
    if (!(await claimSport(sb, sport, 'espn_synced_at', 1.25))) continue;
    try {
      const dates = [...new Set(list.map((g) => etDate(g.commence_time)))];
      const events = (await Promise.all(dates.map((d) => fetchScoreboard(sport, d)))).flat();
      for (const g of list) {
        const ev = matchEvent(events, g);
        if (!ev) continue;
        await saveScore(sb, g, {
          home: ev.homeScore,
          away: ev.awayScore,
          completed: ev.completed,
          state: ev.state,
          detail: ev.detail,
          source: 'espn',
          extra: { espn_event_id: ev.id },
        });
        if (ev.completed) result.finals.push(`${g.away_team} @ ${g.home_team} (espn)`);
      }
    } catch (e) {
      result.errors.push(`espn ${sport}: ${e.message}`);
    }
  }
}

// 2 ─ Sports Game Odds backup
async function sgoPass(sb, games, result) {
  if (!hasSgo()) return;
  // A game SGO can't match gets 2 SGO tries; the rest are left for The Odds API.
  const due = games.filter((g) => !g.completed && !g.is_demo && nearEnd(g) && paidSettleDue(g) && (g.sgo_event_id || (g.settle_attempts || 0) < 2));
  for (const g of due.slice(0, 5)) {
    try {
      await sb.from('bbc_games').update({ sgo_checked_at: new Date().toISOString() }).eq('id', g.id);
      let event = null;
      let called = true; // count the try only if a call went out (the guard saying no costs nothing)
      let going = false; // the feed found the game and says it's still on
      try {
        event = g.sgo_event_id ? await fetchEventById(g.sgo_event_id, 'settle') : null;
        if (!event) {
          const t = new Date(g.commence_time).getTime();
          const events = await fetchEventsInWindow(g.sport_key, new Date(t - 30 * MIN).toISOString(), new Date(t + 30 * MIN).toISOString(), 'settle');
          event = matchSgoEvent(events, g)?.event || null;
        }
        going = !!event && !parseResult(event, g).completed;
      } catch (e) {
        if (e instanceof BudgetError) called = false;
        throw e;
      } finally {
        if (called) await notePaidAttempt(sb, [g], Date.now(), { inProgress: going });
      }
      if (!event) continue;
      const r = parseResult(event, g);
      await saveScore(sb, g, { home: r.home, away: r.away, completed: r.completed, source: 'sgo', extra: { sgo_event_id: event.eventID } });
      if (r.completed) result.finals.push(`${g.away_team} @ ${g.home_team} (sgo)`);
    } catch (e) {
      result.errors.push(`sgo ${g.id}: ${e.message}`);
      if (e instanceof BudgetError) break;
    }
  }
}

// 3 ─ The Odds API, smart: cheap live check, then one final call only when needed.
async function oddsApiPass(sb, games, result) {
  const key = oddsKey();
  if (!key) return;
  const bySport = {};
  for (const g of games) {
    if (g.completed || g.is_demo || !oddsApiId(g) || !nearEnd(g) || !paidSettleDue(g)) continue;
    if (Date.now() - new Date(g.commence_time).getTime() > (EXPECTED_MINUTES[g.sport_key] + 15) * MIN) (bySport[g.sport_key] ||= []).push(g);
  }
  for (const [sport, list] of Object.entries(bySport)) {
    try {
      let finished = list;
      if (await claimSport(sb, sport, 'odds_live_checked_at', 5)) {
        const res = await meteredFetch('odds_api', 'settle', 1, `https://api.the-odds-api.com/v4/sports/${sport}/scores?apiKey=${key}&dateFormat=iso`);
        if (!res.ok) {
          await notePaidAttempt(sb, list);
          throw new Error(`Odds API live ${res.status}`);
        }
        const live = await res.json();
        result.credits += 1;
        const liveIds = new Set(live.filter((e) => !e.completed).map((e) => e.id));
        finished = list.filter((g) => !liveIds.has(oddsApiId(g)));
        // still going: re-check soon without using a try; the rest count as a try
        await notePaidAttempt(sb, list.filter((g) => liveIds.has(oddsApiId(g))), Date.now(), { inProgress: true });
        await notePaidAttempt(sb, finished);
      } else continue;
      if (!finished.length || !(await claimSport(sb, sport, 'odds_final_checked_at', 10))) continue;
      // daysFrom reaches back far enough for the oldest game (up to The Odds API's limit of 3)
      const oldest = Math.max(...finished.map((g) => Date.now() - new Date(g.commence_time).getTime()));
      const daysFrom = Math.min(3, Math.max(1, Math.ceil(oldest / 86_400_000)));
      const res = await meteredFetch('odds_api', 'settle', 2, `https://api.the-odds-api.com/v4/sports/${sport}/scores?apiKey=${key}&daysFrom=${daysFrom}&dateFormat=iso`);
      if (!res.ok) throw new Error(`Odds API final ${res.status}`);
      const done = await res.json();
      result.credits += 2;
      for (const g of finished) {
        const ev = done.find((e) => e.id === oddsApiId(g));
        if (!ev?.completed || !ev.scores) continue;
        // an ESPN-made game keeps ESPN's names ("LA Clippers"): match The Odds API's to ours
        const to = ourNames(ev.home_team, ev.away_team, g.home_team, g.away_team);
        const score = (team) => parseInt(ev.scores.find((s) => to(s.name) === team)?.score, 10);
        await saveScore(sb, g, { home: score(g.home_team), away: score(g.away_team), completed: true, source: 'odds_api' });
        result.finals.push(`${g.away_team} @ ${g.home_team} (odds api)`);
      }
    } catch (e) {
      result.errors.push(`odds api ${sport}: ${e.message}`);
    }
  }
}

// Demo games (no odds key) finish 45 minutes after they start.
async function demoPass(sb, games) {
  const shapes = { soccer: [0, 3], americanfootball: [10, 35], basketball: [95, 128], icehockey: [0, 5], baseball: [0, 8], mma: [0, 1] };
  for (const g of games.filter((x) => x.is_demo && !x.completed && Date.now() - new Date(x.commence_time).getTime() > 45 * MIN)) {
    const [lo, hi] = shapes[g.sport_key.split('_')[0]] || [0, 30];
    const r = () => lo + Math.round(Math.random() * (hi - lo));
    let home = r();
    let away = r();
    if (!g.sport_key.startsWith('soccer')) while (home === away) away = r();
    await saveScore(sb, g, { home, away, completed: true, source: 'demo' });
  }
}

// 5 ─ Haiku
const GradeSchema = z.object({
  grades: z.array(
    z.object({
      id: z.string(),
      outcome: z.string().describe('won, lost or void for player bets; an option key or void for props'),
      confidence: z.enum(['high', 'medium', 'low']),
      reason: z.string().describe('Under 15 words, citing the play or stat'),
    }),
  ),
});

const GRADER = `You grade wagers for Bad Beat Club, a play-money party game. Decide each wager strictly from the evidence given (the official play-by-play, box score and stat feed). Do not rely on outside knowledge of the game.

Rules:
- Anytime touchdown: "won" if the player scored at least one touchdown (rushing, receiving, kick or punt return, fumble or interception return). Throwing a touchdown pass does not count for the passer. "lost" if the player played and did not score. "void" only with clear evidence the player did not play.
- First touchdown: "won" only if the player scored the game's first touchdown (the first scoring play that is a touchdown; field goals and safeties don't count). "lost" if someone else scored it, or if no touchdown was scored. "void" only with clear evidence the player did not play.
- Prop questions: answer with the option key that matches what happened, or "void" if the evidence cannot settle it.

Confidence: "high" only when the evidence states the answer directly. A player missing from the box score is not proof they did not play, so use "medium" there. Keep each reason under 15 words and cite the play or stat (for example "3 rushing TDs" or "First TD: Gibbs 1-yd run, Q2").`;

function evidenceText(game, summary, sgoTds) {
  const lines = [`${game.sport_title}: ${game.away_team} at ${game.home_team}. Final: ${game.away_team} ${game.away_score}, ${game.home_team} ${game.home_score}.`];
  if (summary?.linescores?.length) {
    lines.push('Scores by period:');
    for (const l of summary.linescores) lines.push(`- ${l.team} (${l.homeAway}): ${l.periods.join(', ')} = ${l.score}`);
  }
  if (summary?.plays?.length) {
    lines.push('Scoring plays, in order:');
    summary.plays.forEach((p, i) => lines.push(`${i + 1}. Q${p.period} ${p.clock} ${p.team} ${p.type}: ${p.text}`));
  }
  if (summary?.appeared && Object.keys(summary.appeared).length) {
    lines.push('Players who recorded a stat:');
    for (const [team, names] of Object.entries(summary.appeared)) lines.push(`- ${team}: ${names.join(', ')}`);
  }
  if (sgoTds && Object.keys(sgoTds).length) {
    const scorers = Object.values(sgoTds).filter((p) => p.tds > 0).map((p) => `${p.name} ${p.tds}`);
    lines.push(`Stat feed, non-passing touchdowns by player: ${scorers.join(', ') || 'none'}`);
  }
  return lines.join('\n');
}

const sameName = (a, b) => {
  const x = norm(a).replace(/(jr|sr|ii|iii|iv)$/, '');
  const y = norm(b).replace(/(jr|sr|ii|iii|iv)$/, '');
  return !!x && !!y && (x === y || x.endsWith(y) || y.endsWith(x));
};

async function aiPass(sb, games, result) {
  if (!anthropicKey()) return;
  const due = games.filter(
    (g) => g.completed && g.ai_attempts < 4 && (!g.ai_checked_at || Date.now() - new Date(g.ai_checked_at).getTime() > 8 * MIN),
  );
  for (const g of due.slice(0, 4)) {
    const [{ data: legs }, { data: markets }] = await Promise.all([
      sb.from('bbc_bet_legs').select('market, selection, label').eq('game_id', g.id).eq('status', 'pending').in('market', ['player_td', 'player_first_td']).is('ai_suggestion', null),
      sb.from('bbc_markets').select('id, title, options').eq('game_id', g.id).in('status', ['open', 'locked']).is('ai_suggestion', null),
    ]);
    const players = [];
    const seen = new Set();
    for (const l of legs || []) {
      const k = `${l.market}|${l.selection}`;
      if (seen.has(k)) continue;
      seen.add(k);
      const list = g.props?.[l.market === 'player_td' ? 'anytime' : 'first'] || [];
      const name = list.find((p) => p.id === l.selection)?.name || l.label.replace(/ (anytime|first) TD$/, '');
      players.push({ id: `p${players.length}`, market: l.market, selection: l.selection, name });
    }
    const props = (markets || []).map((m, i) => ({ id: `m${i}`, market: m }));
    await sb.from('bbc_games').update({ ai_checked_at: new Date().toISOString(), ai_attempts: (g.ai_attempts || 0) + 1 }).eq('id', g.id);
    if (!players.length && !props.length) continue;

    try {
      const summary = g.espn_event_id ? await fetchSummary(g.sport_key, g.espn_event_id).catch(() => null) : null;
      let sgoTds = null;
      if (players.some((p) => p.market === 'player_td') && g.sgo_event_id && hasSgo()) {
        const ev = await fetchEventById(g.sgo_event_id, 'settle').catch(() => null);
        if (ev) sgoTds = parseResult(ev, g).playerTds;
      }
      if (!summary && !sgoTds) {
        result.errors.push(`ai ${g.id}: no play-by-play yet`);
        continue;
      }
      const questions = [
        ...players.map((p) => `${p.id}: ${p.market === 'player_td' ? 'Anytime touchdown' : 'First touchdown'} for ${p.name}. Answer won, lost or void.`),
        ...props.map((p) => `${p.id}: ${p.market.title} Options: ${p.market.options.map((o) => `${o.key} = ${o.label}`).join('; ')}. Answer with an option key or void.`),
      ];
      const client = new Anthropic({ apiKey: anthropicKey() });
      const response = await client.beta.messages.parse({
        model: 'claude-haiku-5-5',
        max_tokens: 4000,
        system: GRADER,
        messages: [{ role: 'user', content: `Evidence:\n${evidenceText(g, summary, sgoTds)}\n\nWagers to grade:\n${questions.join('\n')}` }],
        output_config: { effort: 'medium', format: betaZodOutputFormat(GradeSchema) },
      });
      if (response.stop_reason === 'refusal') throw new Error('grader declined');
      const grades = Object.fromEntries((response.parsed_output?.grades || []).map((x) => [x.id, x]));
      const firstTd = summary ? firstTouchdownScorer(summary.plays) : null;

      for (const p of players) {
        const gr = grades[p.id];
        if (!gr || !['won', 'lost', 'void'].includes(gr.outcome)) continue;
        // Independent cross-check before anything settles on its own.
        let agrees = null;
        if (p.market === 'player_td' && sgoTds) {
          const hit = Object.entries(sgoTds).find(([pid, s]) => pid === p.selection || sameName(s.name, p.name));
          if (hit) agrees = (hit[1].tds > 0 ? 'won' : 'lost') === gr.outcome;
        }
        if (p.market === 'player_first_td' && summary) {
          const expected = firstTd?.name ? (sameName(firstTd.name, p.name) ? 'won' : 'lost') : summary.plays.length ? 'lost' : null;
          if (expected && gr.outcome !== 'void') agrees = expected === gr.outcome;
        }
        const auto = gr.confidence === 'high' && agrees !== false && gr.outcome !== 'void';
        const suggestion = { outcome: gr.outcome, confidence: gr.confidence, reason: gr.reason, cross_check: agrees, at: new Date().toISOString() };
        await sb.rpc('bbc_ai_grade_player', { p_game: g.id, p_market: p.market, p_selection: p.selection, p_status: gr.outcome, p_suggestion: suggestion, p_auto: auto });
        result.ai.push(`${p.name} ${p.market}: ${gr.outcome} (${gr.confidence}${agrees === false ? ', sources disagree' : ''}) ${auto ? 'auto' : 'to host'}`);
      }
      for (const p of props) {
        const gr = grades[p.id];
        if (!gr) continue;
        const valid = gr.outcome === 'void' || p.market.options.some((o) => o.key === gr.outcome);
        if (!valid) continue;
        const auto = gr.confidence === 'high' && gr.outcome !== 'void';
        const suggestion = { outcome: gr.outcome, confidence: gr.confidence, reason: gr.reason, at: new Date().toISOString() };
        await sb.rpc('bbc_ai_grade_market', { p_market: p.market.id, p_option: gr.outcome === 'void' ? null : gr.outcome, p_suggestion: suggestion, p_auto: auto });
        result.ai.push(`"${p.market.title}": ${gr.outcome} (${gr.confidence}) ${auto ? 'auto' : 'to host'}`);
      }
    } catch (e) {
      result.errors.push(`ai ${g.id}: ${e instanceof Anthropic.APIError ? `Claude API ${e.status}` : e.message}`);
    }
  }
}

export async function runGrading(sb) {
  const result = { tracked: 0, finals: [], credits: 0, ai: [], errors: [] };
  const games = await trackedGames(sb);
  result.tracked = games.length;
  if (games.length) {
    await demoPass(sb, games);
    await espnPass(sb, games, result);
    await sgoPass(sb, games, result);
    await oddsApiPass(sb, games, result);
  }
  const { data: graded, error } = await sb.rpc('bbc_grade_completed_games');
  if (error) result.errors.push(`grade: ${error.message}`);
  result.graded_legs = graded ?? 0;
  await statPass(sb, result);
  if (games.length) await aiPass(sb, games, result);
  return result;
}

// ───────────── player over/unders, from ESPN's final box score ─────────────
export const OU_MARKETS = {
  player_pass_tds: { cat: 'passing', label: 'TD', what: 'passing TDs' },
  player_pass_yds: { cat: 'passing', label: 'YDS', what: 'passing yards' },
  player_rush_yds: { cat: 'rushing', label: 'YDS', what: 'rushing yards' },
  player_rec_yds: { cat: 'receiving', label: 'YDS', what: 'receiving yards' },
  player_receptions: { cat: 'receiving', label: 'REC', what: 'receptions' },
  player_points: { label: 'PTS', what: 'points' },
  player_rebounds: { label: 'REB', what: 'rebounds' },
  player_assists: { label: 'AST', what: 'assists' },
  player_threes: { label: '3PT', what: 'threes made', made: true },
};
const playerKey = personKey;
// Exact name first; otherwise last name + first initial, but only if exactly one player fits
// ("Archibald Manning" on an older bet vs "Arch Manning" in ESPN's box score). The loose match
// skips defense and special teams, so a missing "Jordan Williams" can't land on LB Justin Williams.
const NOT_OFFENSE = new Set(['defensive', 'interceptions', 'kicking', 'punting', 'kickReturns', 'puntReturns', 'fumbles']);
function matchRows(players, name) {
  const key = playerKey(name);
  const exact = players.filter((p) => playerKey(p.name) === key);
  if (exact.length) return { rows: exact };
  const li = lastInitial(name);
  const loose = li ? players.filter((p) => !NOT_OFFENSE.has(p.cat) && lastInitial(p.name) === li) : [];
  const names = new Set(loose.map((p) => playerKey(p.name))).size;
  return names === 1 ? { rows: loose } : { rows: [], ambiguous: names > 1 };
}
const rowsFor = (players, name) => matchRows(players, name).rows;

// Who the play-by-play names: "#22 J.Haynes rush left", "pass incomplete to A.Brown" → {"haynes:j", "brown:a"}.
// Box scores only list a player under a stat he recorded, so a receiver who played and caught
// nothing is missing there but usually shows up here (ran, threw, targeted).
export function playMentions(plays) {
  const seen = new Set();
  for (const p of plays || []) {
    for (const m of String(p.text || '').replace(/\([^)]*\)/g, ' ').matchAll(/\b([A-Z])\.\s?([A-Z][A-Za-z'’-]+(?: (?:[A-Z][A-Za-z'’-]+))?)/g)) {
      const i = m[1].toLowerCase();
      // "L.Loftin PENALTY" / "V.Van Dyke": try the whole capture, its first word and its last word
      for (const last of [m[2], m[2].split(' ')[0], m[2].split(' ').pop()]) seen.add(`${norm(last)}:${i}`);
    }
  }
  return seen;
}

// "Baker Mayfield Over 203.5 passing yds" → the player's name
export const nameFromLabel = (label) => String(label || '').split(/ (?:Over|Under) /)[0];

// Did this player take part?
//   { out: reason }   listed Out / IR / suspended on ESPN's injury report → refund
//   { played: true }  in the box score, or named in the play-by-play → grade it (no line = 0)
//   { unknown: reason } no trace anywhere: he sat, or played without touching the ball → ask the host
export function participation(L, name) {
  const st = L.injuries?.[playerKey(name)];
  if (st && /^(out|injured reserve|suspen)/i.test(st)) return { out: `${name} was ${/^suspen/i.test(st) ? 'suspended' : st.toLowerCase()}` };
  const { rows, ambiguous } = matchRows(L.players, name);
  if (ambiguous) return { out: `couldn't tell which ${name} it was` };
  if (rows.length && !rows.every((p) => p.dnp)) return { played: true };
  if (rows.length) return { out: `${name} didn't play` };
  // NBA box scores list everyone who dressed (DNPs included), so missing there means inactive.
  if (String(L.sport || '').startsWith('basketball')) return { out: `${name} was inactive` };
  const li = lastInitial(name);
  // "J.Williams" in the plays only counts if no other J. Williams is in the box score.
  const namesake = L.players.some((p) => lastInitial(p.name) === li);
  if (li && !namesake && (L.mentions || playMentions(L.plays)).has(li)) return { played: true };
  return { unknown: `${name} isn't in ESPN's box score or play-by-play` };
}

// Kept for callers that only need a yes/no: a reason when he clearly didn't play, else null.
export function didNotPlay(L, name) {
  return participation(L, name).out || null;
}

export function gradeStat(players, market, name, side, line) {
  const m = OU_MARKETS[market];
  const { rows: mine, ambiguous } = matchRows(players, name);
  if (ambiguous || (mine.length && mine.every((p) => p.dnp))) return { status: 'void', value: null, reason: ambiguous ? `Couldn't tell which ${name}` : `${name} didn't play` };
  // Not in the box score but on the field (see participation): he finished with 0.
  const row = m.cat ? mine.find((p) => p.cat === m.cat) : mine.find((p) => p.stats?.[m.label] !== undefined);
  const raw = String(row?.stats?.[m.label] ?? '0');
  const value = m.made ? parseInt(raw.split('-')[0], 10) || 0 : parseFloat(raw.replace(/[^\d.-]/g, '')) || 0;
  const over = value > line;
  const status = value === line ? 'void' : (side === 'over') === over ? 'won' : 'lost';
  return { status, value, reason: `ESPN box score: ${name} finished with ${value} ${m.what}` };
}

export async function statPass(sb, result) {
  const { data: legs } = await sb
    .from('bbc_bet_legs')
    .select('game_id, market, selection, point, label, ai_suggestion, bbc_games!inner(id, sport_key, espn_event_id, completed, commence_time, home_team, away_team)')
    .in('market', [...Object.keys(OU_MARKETS), 'player_td', 'player_first_td'])
    .eq('status', 'pending')
    .eq('bbc_games.completed', true)
    .limit(500);
  if (!legs?.length) return;
  const byGame = {};
  for (const l of legs) if (!l.ai_suggestion?.ask_host) (byGame[l.game_id] ||= []).push(l);
  for (const [gameId, list] of Object.entries(byGame)) {
    try {
      const g = list[0].bbc_games;
      const espnId = g.espn_event_id || (await ensureEspnId(sb, { ...g, id: gameId }));
      if (!espnId) continue;
      const L = readLive(await fetchSummaryJson(g.sport_key, espnId));
      if (!L.completed || !L.players.length) continue;
      L.mentions = playMentions(L.plays);
      L.sport = g.sport_key;
      const done = new Set();
      for (const l of list) {
        const k = `${l.market}|${l.selection}`;
        if (done.has(k)) continue;
        done.add(k);
        const name = l.market === 'player_td' || l.market === 'player_first_td' ? l.label.replace(/ (anytime|first) TD$/, '') : nameFromLabel(l.label);
        const who = participation(L, name);
        if (!OU_MARKETS[l.market] && who.played) continue; // TD props for players who played: graded from the play-by-play as before
        const side = l.selection.split('|')[1];
        let r;
        if (who.out) r = { status: 'void', reason: `Refunded: ${who.out}` };
        else if (who.played) r = gradeStat(L.players, l.market, name, side, Number(l.point));
        else {
          // No trace of him: the host knows if he suited up. Pre-mark "he finished with 0".
          const zero = OU_MARKETS[l.market] ? gradeStat([], l.market, name, side, Number(l.point)).status : 'lost';
          r = { status: zero, reason: `${who.unknown}. If he played, he had 0 (${zero}); if he sat out, tap Void to refund.`, host: true };
        }
        await sb.rpc('bbc_ai_grade_player', {
          p_game: gameId, p_market: l.market, p_selection: l.selection, p_status: r.status,
          p_suggestion: { outcome: r.status, confidence: r.host ? 'medium' : 'high', reason: r.reason, source: 'espn', ask_host: !!r.host, at: new Date().toISOString() },
          p_auto: !r.host,
        });
        result.stats = (result.stats || 0) + 1;
      }
    } catch (e) {
      result.errors.push(`stats ${gameId}: ${e.message}`);
    }
  }
}
