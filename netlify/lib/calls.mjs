// Auto Quick Calls: written from ESPN's live game data and settled from it, no host needed.
//   snap  — "Next play: run or pass?" 20 s; settled by the first play ESPN timestamps after close
//   drive — "How does this drive end?" 45 s; settled when ESPN logs the drive result
//   recap — trivia about what just happened, 30 s; the answer is known at posting, stored server-side
//   stat  — full-game over/unders and head-to-heads, 2 min; settled from the final box score
import { etDate, fetchScoreboard, fetchSummaryJson, injuryReport, matchEvent, scorerFromText } from './espn.mjs';

export const AUTO_SPORTS = new Set(['americanfootball_nfl', 'americanfootball_ncaaf']);
const WINDOWS = { snap: 20, drive: 45, recap: 30, stat: 120 };
const RUN = /^(rush|rushing touchdown)$/i;
const PASS = /^(pass|pass reception|pass incompletion|passing touchdown|pass interception return|interception return touchdown|sack)$/i;
const ADMIN = /timeout|two-minute|end period|end of half|end of game|coin toss|penalty/i;

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const shuffle = (arr) => arr.map((v) => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
const nick = (team) => String(team || '').split(' ').slice(-1)[0];
const num = (v) => parseFloat(String(v ?? '').replace(/[^\d.-]/g, '')) || 0;

// ───────────── reading a live ESPN summary ─────────────
export function readLive(json) {
  const comp = json?.header?.competitions?.[0] || {};
  const st = comp.status || {};
  const teams = Object.fromEntries((comp.competitors || []).map((c) => [c.homeAway, c.team?.displayName]));
  const scores = Object.fromEntries((comp.competitors || []).map((c) => [c.homeAway, c.score === undefined ? null : Number(c.score)]));
  const drives = json?.drives || {};
  const cur = drives.current;
  // While a drive is under way ESPN lists it in `previous` too (no result yet), so it is
  // only "finished" once it has a result; and its plays appear twice, so dedupe them.
  const openId = cur && !cur.isScore && !cur.result && !cur.displayResult ? String(cur.id) : null;
  const allDrives = [...(drives.previous || []), ...(cur ? [cur] : [])];
  const seenPlays = new Set();
  // Football plays come grouped in drives; basketball has one flat list.
  const plays = (allDrives.length ? allDrives.flatMap((d) => (d.plays || []).map((p) => ({ ...p, driveId: d.id }))) : json?.plays || [])
    .filter((p) => {
      const k = String(p.id ?? p.sequenceNumber);
      if (seenPlays.has(k)) return false;
      seenPlays.add(k);
      return true;
    })
    .sort((a, b) => Number(a.sequenceNumber) - Number(b.sequenceNumber));
  const teamStats = {};
  for (const t of json?.boxscore?.teams || []) {
    teamStats[t.team?.displayName] = Object.fromEntries((t.statistics || []).map((s) => [s.name, s.displayValue]));
  }
  const players = []; // { name, team, cat, stats: {LABEL: value} }
  for (const t of json?.boxscore?.players || []) {
    for (const cat of t.statistics || []) {
      for (const a of cat.athletes || []) {
        const stats = Object.fromEntries((cat.labels || []).map((l, i) => [l, a.stats?.[i]]));
        players.push({ name: a.athlete?.displayName, team: t.team?.displayName, cat: cat.name, stats, dnp: !!a.didNotPlay || !a.stats?.length });
      }
    }
  }
  const period = st.period || 0;
  const clock = st.displayClock || '0:00';
  const [m, s] = clock.split(':').map((x) => parseInt(x, 10) || 0);
  const elapsed = period ? Math.min(60, (period - 1) * 15 + (15 - m - s / 60)) : 0;
  const detail = st.type?.shortDetail || '';
  return {
    state: st.type?.state, // pre | in | post
    completed: !!st.type?.completed,
    detail,
    period,
    elapsed,
    inBreak: /half|end of|end \d|delayed/i.test(detail) || st.type?.name === 'STATUS_HALFTIME',
    home: teams.home,
    away: teams.away,
    homeScore: scores.home ?? null,
    awayScore: scores.away ?? null,
    currentDrive: openId ? cur : null,
    drives: (drives.previous || []).filter((d) => String(d.id) !== openId),
    plays,
    scoring: (json?.scoringPlays || []).map((p) => ({ id: p.id ? String(p.id) : null, type: p.scoringType?.name || '', text: p.text, team: p.team?.displayName, period: p.period?.number ?? null, clock: p.clock?.displayValue ?? null, away: p.awayScore ?? null, home: p.homeScore ?? null })),
    teamStats,
    players,
    injuries: injuryReport(json),
  };
}

// ───────────── writing calls ─────────────
function recapCalls(L) {
  const out = [];
  const tds = L.scoring.filter((p) => /touchdown/i.test(p.type));
  const last = tds[tds.length - 1];
  const scorer = last && scorerFromText(last.text);
  if (scorer) {
    const pool = [...new Set(L.players.filter((p) => ['rushing', 'receiving'].includes(p.cat) && p.name !== scorer).map((p) => p.name))];
    if (pool.length >= 2) {
      const opts = shuffle([scorer, ...shuffle(pool).slice(0, 3)]);
      out.push({ question: 'Who scored the most recent touchdown?', options: opts, answer: opts.indexOf(scorer) });
    }
  }
  const fd = (t) => num(L.teamStats[t]?.firstDowns);
  if (L.home && L.away && L.teamStats[L.home] && L.teamStats[L.away]) {
    const a = fd(L.away);
    const h = fd(L.home);
    const opts = [nick(L.away), nick(L.home), 'Tied'];
    out.push({ question: 'Which team has more first downs so far?', options: opts, answer: a > h ? 0 : h > a ? 1 : 2 });
  }
  if (L.scoring.length) {
    const n = tds.length;
    const buckets = ['0 or 1', '2 or 3', '4 or 5', '6 or more'];
    out.push({ question: 'How many touchdowns have been scored so far?', options: buckets, answer: n <= 1 ? 0 : n <= 3 ? 1 : n <= 5 ? 2 : 3 });
  }
  for (const team of [L.away, L.home]) {
    const rec = L.players.filter((p) => p.cat === 'receiving' && p.team === team).sort((a, b) => num(b.stats.YDS) - num(a.stats.YDS)).slice(0, 3);
    if (rec.length === 3 && num(rec[0].stats.YDS) > num(rec[1].stats.YDS)) {
      const opts = shuffle(rec.map((r) => r.name));
      out.push({ question: `Who leads the ${nick(team)} in receiving yards right now?`, options: opts, answer: opts.indexOf(rec[0].name) });
    }
  }
  const lastDrive = L.drives[L.drives.length - 1];
  if (lastDrive?.team?.displayName && (lastDrive.displayResult || lastDrive.result)) {
    const opts = ['Touchdown', 'Field goal', 'Punt', 'Something else'];
    out.push({ question: `How did the ${nick(lastDrive.team.displayName)}' last drive end?`, options: opts, answer: opts.indexOf(driveOutcome(lastDrive)) });
  }
  return out.filter((c) => c.answer >= 0);
}

// Typical full-game numbers, so early lines don't just multiply a hot start by four.
const TYPICAL = {
  americanfootball_nfl: { firstDowns: 20, totalYards: 330, rushLeader: 70 },
  americanfootball_ncaaf: { firstDowns: 22, totalYards: 400, rushLeader: 90 },
};

// Projected final: what they have now, plus the rest of the game at a rate that
// starts at the typical rate and leans on their actual pace as the game goes on.
export function projectLine(cur, elapsed, typical) {
  const e = Math.min(Math.max(elapsed, 1), 59);
  const w = e / 60;
  const rate = w * (cur / e) + (1 - w) * (typical / 60);
  return Math.floor(cur + rate * (60 - e)) + 0.5;
}

function statCalls(L, sport = 'americanfootball_nfl') {
  if (L.period > 3 || L.elapsed < 8) return [];
  const out = [];
  const T = TYPICAL[sport] || TYPICAL.americanfootball_nfl;
  for (const team of [L.away, L.home]) {
    const s = L.teamStats[team];
    if (!s) continue;
    const fd = projectLine(num(s.firstDowns), L.elapsed, T.firstDowns);
    const yds = projectLine(num(s.totalYards), L.elapsed, T.totalYards);
    out.push({ question: `${nick(team)} first downs at the final: over or under ${fd}?`, options: ['Over', 'Under'], resolver: { type: 'team_stat', team, stat: 'firstDowns', line: fd } });
    out.push({ question: `${nick(team)} total yards at the final: over or under ${yds}?`, options: ['Over', 'Under'], resolver: { type: 'team_stat', team, stat: 'totalYards', line: yds } });
  }
  const rec = L.players.filter((p) => p.cat === 'receiving').sort((a, b) => num(b.stats.YDS) - num(a.stats.YDS));
  if (rec.length >= 2) {
    out.push({ question: `More receiving yards at the final: ${rec[0].name} or ${rec[1].name}?`, options: [rec[0].name, rec[1].name], resolver: { type: 'more', cat: 'receiving', label: 'YDS', a: rec[0].name, b: rec[1].name } });
  }
  const rush = L.players.filter((p) => p.cat === 'rushing').sort((a, b) => num(b.stats.YDS) - num(a.stats.YDS))[0];
  if (rush && num(rush.stats.YDS) > 10) {
    const line = projectLine(num(rush.stats.YDS), L.elapsed, T.rushLeader);
    out.push({ question: `${rush.name} rushing yards at the final: over or under ${line}?`, options: ['Over', 'Under'], resolver: { type: 'player_stat', name: rush.name, cat: 'rushing', label: 'YDS', line } });
  }
  return out;
}

// Pick a kind that fits the moment, then build it. Returns null if nothing fits.
// `avoid`: questions this game already had recently, so recaps and stats don't repeat.
export function writeCall(L, game, avoid = new Set()) {
  const fresh = (list) => list.filter((c) => !avoid.has(c.question));
  const live = L.state === 'in' && !L.inBreak;
  const kinds = [];
  if (live && L.currentDrive?.team?.displayName) kinds.push('snap', 'snap', 'drive');
  if (L.state === 'in') kinds.push('recap', 'recap', 'stat', 'stat');
  for (const kind of shuffle(kinds)) {
    const lastPlay = L.plays[L.plays.length - 1];
    if (kind === 'snap') {
      const team = nick(L.currentDrive.team.displayName);
      return { kind, question: `${team} ball: next play, run or pass?`, options: ['Run', 'Pass'], resolver: { type: 'snap', after_seq: lastPlay?.sequenceNumber ?? null }, answer: null };
    }
    if (kind === 'drive') {
      const team = nick(L.currentDrive.team.displayName);
      return { kind, question: `How does this ${team} drive end?`, options: ['Touchdown', 'Field goal', 'Punt', 'Something else'], resolver: { type: 'drive', drive_id: L.currentDrive.id }, answer: null };
    }
    if (kind === 'recap') {
      const c = pick(fresh(recapCalls(L)));
      if (c) return { kind, question: c.question, options: c.options, resolver: { type: 'recap' }, answer: String(c.answer) };
    }
    if (kind === 'stat') {
      const c = pick(fresh(statCalls(L, game?.sport_key)));
      if (c) return { kind, question: c.question, options: c.options, resolver: c.resolver, answer: null };
    }
  }
  return null;
}

// ───────────── settling calls ─────────────
export function driveOutcome(d) {
  const r = `${d.displayResult || ''} ${d.result || ''}`;
  if (/missed|blocked/i.test(r)) return 'Something else';
  if (/touchdown|\bTD\b/i.test(r)) return 'Touchdown';
  if (/field goal|\bFG\b/i.test(r)) return 'Field goal';
  if (/punt/i.test(r)) return 'Punt';
  return 'Something else';
}

const playType = (p) => p.type?.text || '';

// Returns an option index, 'void', or null (not settled yet).
export function settle(call, key, L) {
  const r = key.resolver || {};
  const idx = (label) => call.options.findIndex((o) => o.label === label);
  if (r.type === 'recap') return key.answer !== null && key.answer !== undefined ? Number(key.answer) : 'void';

  if (r.type === 'snap') {
    const closed = new Date(call.closes_at).getTime();
    const after = L.plays.filter((p) => (r.after_seq === null || Number(p.sequenceNumber) > Number(r.after_seq)) && !ADMIN.test(playType(p)));
    // the first real play ESPN timestamps after the call closed (nobody could have seen it)
    const next = after.find((p) => p.wallclock && new Date(p.wallclock).getTime() >= closed - 1000);
    const early = after.find((p) => p.wallclock && new Date(p.wallclock).getTime() < closed - 1000 && (RUN.test(playType(p)) || PASS.test(playType(p))));
    if (early && !next) return null; // a play happened mid-window; wait for the one after close
    if (!next) return L.completed || L.inBreak ? 'void' : null;
    if (RUN.test(playType(next))) return idx('Run');
    if (PASS.test(playType(next))) return idx('Pass');
    return 'void'; // special teams or no play
  }

  if (r.type === 'drive') {
    const d = L.drives.find((x) => String(x.id) === String(r.drive_id));
    if (!d) return L.completed ? 'void' : null;
    const lastWall = (d.plays || []).map((p) => p.wallclock).filter(Boolean).pop();
    if (lastWall && new Date(lastWall).getTime() < new Date(call.closes_at).getTime() - 1000) return 'void'; // ended inside the window
    return idx(driveOutcome(d));
  }

  if (!L.completed) return null; // stat lines settle at the final
  if (r.type === 'team_stat') {
    const v = num(L.teamStats[r.team]?.[r.stat]);
    return v === r.line ? 'void' : idx(v > r.line ? 'Over' : 'Under');
  }
  if (r.type === 'player_stat') {
    const p = L.players.find((x) => x.name === r.name && x.cat === r.cat);
    const v = p ? num(p.stats[r.label]) : 0;
    return v === r.line ? 'void' : idx(v > r.line ? 'Over' : 'Under');
  }
  if (r.type === 'more') {
    const v = (n) => num(L.players.find((x) => x.name === n && x.cat === r.cat)?.stats[r.label]);
    const a = v(r.a);
    const b = v(r.b);
    return a === b ? 'void' : idx(a > b ? r.a : r.b);
  }
  return 'void';
}

// ───────────── per-room driver ─────────────
export async function ensureEspnId(sb, game) {
  if (game.espn_event_id) return game.espn_event_id;
  const events = await fetchScoreboard(game.sport_key, etDate(game.commence_time));
  const ev = events && matchEvent(events, game);
  if (ev) await sb.from('bbc_games').update({ espn_event_id: ev.id, live_state: ev.state, live_detail: ev.detail }).eq('id', game.id);
  return ev?.id || null;
}

export async function runRoomCalls(sb, room, { generate = true } = {}) {
  const out = { resolved: [], posted: null, errors: [] };
  const cache = {};
  const live = async (game) => {
    if (!cache[game.id]) {
      const id = await ensureEspnId(sb, game);
      cache[game.id] = id ? fetchSummaryJson(game.sport_key, id).then(readLive) : Promise.resolve(null);
    }
    return cache[game.id];
  };

  // 1. settle auto calls that have closed
  const { data: due } = await sb
    .from('bbc_calls')
    .select('*, bbc_call_keys(resolver, answer, checks)')
    .eq('room_id', room.id)
    .eq('status', 'open')
    .eq('source', 'auto')
    .lt('closes_at', new Date().toISOString());
  for (const call of due || []) {
    try {
      const key = Array.isArray(call.bbc_call_keys) ? call.bbc_call_keys[0] : call.bbc_call_keys;
      if (!key) continue;
      let result = null;
      if (key.resolver?.type === 'recap') result = settle(call, key, null);
      else {
        const { data: game } = await sb.from('bbc_games').select('*').eq('id', call.game_id).single();
        const L = game ? await live(game) : null;
        result = L ? settle(call, key, L) : null;
      }
      // Give up by time, not by check count: the host's phone and the cron both check.
      const waited = Date.now() - new Date(call.closes_at).getTime();
      const tooLong = waited > (call.kind === 'stat' ? 6 * 3600_000 : 30 * 60_000);
      if (result === null && tooLong) result = 'void';
      if (result === null) {
        await sb.from('bbc_call_keys').update({ checks: key.checks + 1 }).eq('call_id', call.id);
        continue;
      }
      const option = result === 'void' || result < 0 ? null : call.options[result]?.key ?? null;
      const { error } = await sb.rpc('bbc_auto_finish_call', { p_call: call.id, p_option: option });
      if (error) throw new Error(error.message);
      out.resolved.push(`${call.question} → ${option ? call.options[result].label : 'void'}`);
    } catch (e) {
      out.errors.push(`settle ${call.id}: ${e.message}`);
    }
  }

  // 2. maybe post a new one
  if (!generate || !room.auto_calls || room.status !== 'open') return out;
  if (room.ends_at && new Date(room.ends_at).getTime() <= Date.now()) return out; // time's up: no new calls
  const sports = (room.sports || []).filter((s) => AUTO_SPORTS.has(s));
  if (!sports.length) return out;
  const gap = (150 + Math.random() * 120) * 1000; // roughly every 2.5 to 4.5 minutes
  if (room.auto_calls_at && Date.now() - new Date(room.auto_calls_at).getTime() < gap) return out;
  const { count: answerable } = await sb
    .from('bbc_calls')
    .select('id', { count: 'exact', head: true })
    .eq('room_id', room.id)
    .eq('status', 'open')
    .gt('closes_at', new Date().toISOString());
  if (answerable) return out;

  const since = new Date(Date.now() - 5 * 3600_000).toISOString();
  let gq = sb
    .from('bbc_games')
    .select('*')
    .in('sport_key', sports)
    .eq('completed', false)
    .eq('is_demo', false)
    .lte('commence_time', new Date().toISOString())
    .gte('commence_time', since);
  if (room.games_from) gq = gq.gte('commence_time', room.games_from).lt('commence_time', room.games_until); // today's slate only
  const { data: games } = await gq;
  if (!games?.length) return out;
  const { data: legs } = await sb.from('bbc_bet_legs').select('game_id').eq('room_id', room.id).eq('status', 'pending');
  const riding = new Set((legs || []).map((l) => l.game_id));
  // Spread calls across games: games the table has bets on first, then the ones
  // that have had the fewest calls lately. Remember recent questions per game.
  const { data: recent } = await sb
    .from('bbc_calls')
    .select('game_id, question')
    .eq('room_id', room.id)
    .gte('created_at', new Date(Date.now() - 30 * 60_000).toISOString());
  const seen = {};
  for (const c of recent || []) (seen[c.game_id] ||= new Set()).add(c.question);
  const ordered = shuffle(games).sort((a, b) => riding.has(b.id) - riding.has(a.id) || (seen[a.id]?.size || 0) - (seen[b.id]?.size || 0));
  out.tried = [];
  for (const g of ordered.slice(0, 3)) {
    try {
      const L = await live(g);
      out.tried.push(L ? `${nick(g.away_team)}@${nick(g.home_team)} ${L.state} ${L.detail} t=${L.elapsed.toFixed(1)} drive=${!!L.currentDrive} stat=${statCalls(L, g.sport_key).length} recap=${recapCalls(L).length}` : `${nick(g.away_team)}@${nick(g.home_team)} no data`);
      if (!L || L.state !== 'in') continue;
      const c = writeCall(L, g, seen[g.id]);
      if (!c) continue;
      const { error } = await sb.rpc('bbc_auto_post_call', {
        p_room: room.id, p_game: g.id, p_kind: c.kind, p_question: c.question, p_options: c.options,
        p_seconds: WINDOWS[c.kind], p_resolver: c.resolver, p_answer: c.answer,
      });
      if (error) throw new Error(error.message);
      out.posted = `${c.kind}: ${c.question} (${g.away_team} @ ${g.home_team})`;
      break;
    } catch (e) {
      out.errors.push(`write ${g.id}: ${e.message}`);
    }
  }
  return out;
}
