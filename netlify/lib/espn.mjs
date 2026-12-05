// ESPN's public scoreboard/summary feeds: free and near-real-time. They're
// undocumented, so every parse here is defensive and the pipeline has fallbacks.
const BASE = 'https://site.api.espn.com/apis/site/v2/sports';

export const ESPN_PATHS = {
  americanfootball_nfl: { path: 'football/nfl' },
  americanfootball_ncaaf: { path: 'football/college-football', query: '&groups=80' },
  basketball_nba: { path: 'basketball/nba' },
  basketball_ncaab: { path: 'basketball/mens-college-basketball', query: '&groups=50' },
  icehockey_nhl: { path: 'hockey/nhl' },
  baseball_mlb: { path: 'baseball/mlb' },
  soccer_epl: { path: 'soccer/eng.1' },
  soccer_usa_mls: { path: 'soccer/usa.1' },
};

export const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]/g, '');

// Player names across feeds: ignore punctuation and suffixes ("Luther Burden III" = "Luther Burden").
export const personKey = (s) => norm(String(s || '').replace(/\s+(jr|sr|ii|iii|iv|v)\.?$/i, ''));

// ESPN's game-day injury report → { personKey: 'Out' | 'Questionable' | … }
export function injuryReport(summary) {
  const out = {};
  for (const t of summary?.injuries || []) for (const i of t.injuries || []) {
    const name = i.athlete?.displayName;
    if (name) out[personKey(name)] = i.status || i.type?.description || '';
  }
  return out;
}

// ESPN's `dates=` uses the US Eastern calendar day.
export const etDate = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }).replace(/-/g, '');

function teamsMatch(a, b) {
  const x = norm(a);
  const y = norm(b);
  return x === y || (x.length > 4 && y.length > 4 && (x.includes(y) || y.includes(x)));
}

export function parseScoreboard(json) {
  return (json?.events || []).map((e) => {
    const c = e.competitions?.[0] || {};
    const side = (ha) => c.competitors?.find((x) => x.homeAway === ha) || {};
    const st = e.status?.type || c.status?.type || {};
    const num = (v) => (v === undefined || v === null || v === '' ? null : Number(v));
    return {
      id: e.id,
      date: e.date,
      home: side('home').team?.displayName,
      away: side('away').team?.displayName,
      homeScore: num(side('home').score),
      awayScore: num(side('away').score),
      state: st.state, // pre | in | post
      completed: !!st.completed,
      detail: st.shortDetail || st.detail || '',
    };
  });
}

export function matchEvent(events, game) {
  const t = new Date(game.commence_time).getTime();
  return (
    events.find(
      (e) =>
        teamsMatch(e.home, game.home_team) &&
        teamsMatch(e.away, game.away_team) &&
        Math.abs(new Date(e.date).getTime() - t) < 12 * 3600_000,
    ) || null
  );
}

export async function fetchScoreboard(sportKey, yyyymmdd) {
  const cfg = ESPN_PATHS[sportKey];
  if (!cfg) return null;
  const res = await fetch(`${BASE}/${cfg.path}/scoreboard?dates=${yyyymmdd}&limit=300${cfg.query || ''}`);
  if (!res.ok) throw new Error(`ESPN scoreboard ${res.status}`);
  return parseScoreboard(await res.json());
}

// Evidence for grading props: scoring plays in order, who appeared, period scores.
export function parseSummary(json) {
  const plays = (json?.scoringPlays || []).map((p) => ({
    period: p.period?.number,
    clock: p.clock?.displayValue,
    team: p.team?.displayName || p.team?.abbreviation,
    type: p.scoringType?.name || p.type?.text,
    text: p.text,
  }));
  const appeared = {};
  for (const t of json?.boxscore?.players || []) {
    const names = new Set();
    for (const st of t.statistics || []) for (const a of st.athletes || []) if (a.athlete?.displayName) names.add(a.athlete.displayName);
    appeared[t.team?.displayName || t.team?.abbreviation || 'team'] = [...names];
  }
  const comp = json?.header?.competitions?.[0];
  const linescores = (comp?.competitors || []).map((c) => ({
    team: c.team?.displayName,
    homeAway: c.homeAway,
    score: c.score,
    periods: (c.linescores || []).map((l) => l.displayValue ?? l.value),
  }));
  return { plays, appeared, linescores };
}

export async function fetchSummaryJson(sportKey, eventId) {
  const cfg = ESPN_PATHS[sportKey];
  if (!cfg || !eventId) return null;
  const res = await fetch(`${BASE}/${cfg.path}/summary?event=${eventId}`);
  if (!res.ok) throw new Error(`ESPN summary ${res.status}`);
  return res.json();
}

export async function fetchSummary(sportKey, eventId) {
  const cfg = ESPN_PATHS[sportKey];
  if (!cfg || !eventId) return null;
  const res = await fetch(`${BASE}/${cfg.path}/summary?event=${eventId}`);
  if (!res.ok) throw new Error(`ESPN summary ${res.status}`);
  return parseSummary(await res.json());
}

// "Sam LaPorta 11 Yd pass from Jared Goff (Jake Bates Kick)" → "Sam LaPorta"
export function scorerFromText(text) {
  const m = String(text || '').match(/^(.+?)\s+\d+\s+(yd|yard)/i);
  return m ? m[1].trim() : null;
}

export function firstTouchdownScorer(plays) {
  const td = plays.find((p) => /touchdown/i.test(p.type || ''));
  return td ? { name: scorerFromText(td.text), play: td } : null;
}

// Both teams in a game summary: ESPN team id, abbreviation and season record.
export function summaryTeams(summary) {
  const out = {};
  for (const c of summary?.header?.competitions?.[0]?.competitors || []) {
    out[c.homeAway] = { id: c.team?.id ? String(c.team.id) : null, abbr: c.team?.abbreviation || null, record: c.record?.[0]?.summary || c.record?.[0]?.displayValue || null };
  }
  return out;
}

// A team roster → { personKey(name): 'WR' | 'TE' | 'RB' | 'QB' | … }
export function rosterPositions(json) {
  const out = {};
  // NFL rosters come grouped (offense / defense / special teams); NBA rosters are one flat list.
  for (const group of json?.athletes || []) {
    for (const a of group.items || [group]) {
      const pos = a.position?.abbreviation;
      if (a.fullName && pos) out[personKey(a.fullName)] = pos;
      if (a.displayName && pos) out[personKey(a.displayName)] = pos;
    }
  }
  return out;
}

export async function fetchRoster(sportKey, teamId) {
  const cfg = ESPN_PATHS[sportKey];
  if (!cfg || !teamId) return null;
  // ESPN stops at 100 players unless asked; college rosters run 120+.
  const res = await fetch(`${BASE}/${cfg.path}/teams/${teamId}/roster?limit=300`);
  if (!res.ok) return null;
  return res.json();
}

// Player props + rosters + summary → positions on every player line, and a matchup line
// for the game card: records and (for football) the two starting quarterbacks.
// "Giovanni Lopez" (odds feed) vs "Gio Lopez" (ESPN): last name + first initial, within one team.
export const lastInitial = (name) => {
  const w = String(name || '').replace(/\s+(jr|sr|ii|iii|iv|v)\.?$/i, '').trim().split(/\s+/);
  return w.length > 1 ? `${norm(w[w.length - 1])}:${norm(w[0])[0]}` : null;
};
function rosterIndex(json) {
  const exact = rosterPositions(json);
  const loose = {};
  for (const group of json?.athletes || []) {
    for (const a of group.items || [group]) {
      const name = a.fullName || a.displayName;
      const k = lastInitial(name);
      const pos = a.position?.abbreviation;
      if (!k || !pos) continue;
      loose[k] = loose[k] === undefined ? { pos, name } : null; // two players fit → no guess
    }
  }
  return { exact, loose };
}

// rosters: [away, home] (either may be missing).
export function withMatchup(props, summary, rosters = []) {
  const idx = rosters.map((r) => (r ? rosterIndex(r) : null));
  const exact = Object.assign({}, ...idx.filter(Boolean).map((i) => i.exact));
  const sideIdx = (team) => (team === 'away' ? idx[0] : team === 'home' ? idx[1] : null);
  // A loose match also takes ESPN's spelling ("Archibald Manning" → "Arch Manning"), so the bet's
  // label uses the same name as ESPN's box score and play-by-play when it's graded.
  const tag = (p) => {
    if (exact[personKey(p.name)]) return { ...p, pos: exact[personKey(p.name)] };
    const hit = sideIdx(p.team)?.loose[lastInitial(p.name)];
    return hit ? { ...p, pos: hit.pos, name: hit.name, feed_name: p.name } : p;
  };
  const out = { ...props };
  for (const k of ['anytime', 'first']) if (Array.isArray(props[k])) out[k] = props[k].map(tag);
  if (props.ou) out.ou = Object.fromEntries(Object.entries(props.ou).map(([k, list]) => [k, list.map(tag)]));
  const teams = summaryTeams(summary);
  const qb = (side) => (props.ou?.pass_yds || props.ou?.pass_tds || []).find((p) => p.team === side)?.name || null;
  if (teams.home || teams.away) {
    out.matchup = {
      away: { record: teams.away?.record || null, qb: qb('away') },
      home: { record: teams.home?.record || null, qb: qb('home') },
    };
  }
  return out;
}
