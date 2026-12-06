import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { amOdds, lineNum, oddsFromCompetition, scoreboardGames, findEspnGame, sameTeam, syncEspnOdds, reconcileEspnGames } from '../netlify/lib/espn-odds.mjs';

// ESPN's NFL scoreboard on Dec 6, 2026 (trimmed): MIA @ DEN and PHI @ ARI pregame, DET @ ATL in progress.
const board = JSON.parse(fs.readFileSync(new URL('./fixtures/espn-nfl-scoreboard-odds.json', import.meta.url)));
const events = scoreboardGames(board);
const ev = (short) => events.find((e) => e.away && e.home && `${e.away} @ ${e.home}`.includes(short));

test('ESPN odds strings', () => {
  assert.equal(amOdds('-120'), -120);
  assert.equal(amOdds('+1040'), 1040);
  assert.equal(amOdds('EVEN'), 100);
  assert.equal(amOdds('OFF'), null);
  assert.equal(amOdds(undefined), null);
  assert.equal(lineNum('o36.5'), 36.5);
  assert.equal(lineNum('u36.5'), 36.5);
  assert.equal(lineNum('-16.5'), -16.5);
  assert.equal(lineNum('+7'), 7);
  assert.equal(lineNum('PK'), 0);
});

test('DraftKings lines from the ESPN scoreboard, under our team names', () => {
  const e = ev('Philadelphia Eagles');
  assert.equal(e.state, 'pre');
  const l = oddsFromCompetition(e.competition, 'Arizona Cardinals', 'Philadelphia Eagles');
  assert.equal(l.bookmaker, 'DraftKings');
  assert.deepEqual(l.odds.h2h, [{ name: 'Philadelphia Eagles', price: -207 }, { name: 'Arizona Cardinals', price: 173 }]);
  assert.deepEqual(l.odds.spreads, [{ name: 'Philadelphia Eagles', point: -3.5, price: -119 }, { name: 'Arizona Cardinals', point: 3.5, price: -101 }]);
  assert.deepEqual(l.odds.totals, [{ name: 'Over', point: 38.5, price: -106 }, { name: 'Under', point: 38.5, price: -113 }]);
  // in progress: ESPN has dropped the odds, so there's nothing to take
  assert.equal(oddsFromCompetition(ev('Detroit Lions').competition, 'Atlanta Falcons', 'Detroit Lions'), null);
});

test('matching our games to ESPN events', () => {
  assert.ok(sameTeam('Los Angeles Clippers', 'LA Clippers'));
  assert.ok(sameTeam('Indiana St Sycamores', 'Indiana State Sycamores'));
  assert.ok(!sameTeam('New York Giants', 'New York Jets'));
  assert.ok(!sameTeam('Los Angeles Rams', 'Los Angeles Chargers'));
  const g = { home_team: 'Denver Broncos', away_team: 'Miami Dolphins', commence_time: '2026-12-06T21:05:00Z' };
  assert.equal(findEspnGame(events, g)?.home, 'Denver Broncos');
  // a different day doesn't match
  assert.equal(findEspnGame(events, { ...g, commence_time: '2026-12-13T21:05:00Z' }), null);
  // two "Tigers vs Bears" in one window: no guess unless a full name settles it
  const twins = [
    { espnId: '1', date: '2026-12-06T20:00Z', home: 'Missouri Tigers', away: 'Baylor Bears', state: 'pre' },
    { espnId: '2', date: '2026-12-06T20:00Z', home: 'Memphis Tigers', away: 'Missouri State Bears', state: 'pre' },
  ];
  assert.equal(findEspnGame(twins, { home_team: 'Auburn Tigers', away_team: 'Brown Bears', commence_time: '2026-12-06T20:00Z' }), null);
  assert.equal(findEspnGame(twins, { home_team: 'Memphis Tigers', away_team: 'Missouri St Bears', commence_time: '2026-12-06T20:00Z' })?.espnId, '2');
});

// A small stand-in for the Supabase client: records writes, answers reads from `tables`.
function fakeDb(tables) {
  const writes = [];
  const from = (table) => {
    const q = { table, filters: [], op: 'select' };
    const rows = () => (tables[table] || []).filter((r) => q.filters.every((f) => f(r)));
    const chain = {
      select: (_c, opts) => ((q.head = opts?.head), chain),
      eq: (k, v) => (q.filters.push((r) => r[k] === v), chain),
      gte: (k, v) => (q.filters.push((r) => r[k] >= v), chain),
      lte: (k, v) => (q.filters.push((r) => r[k] <= v), chain),
      like: (k, v) => (q.filters.push((r) => String(r[k]).startsWith(v.replace('%', ''))), chain),
      update: (cols) => ((q.op = 'update'), (q.cols = cols), chain),
      delete: () => ((q.op = 'delete'), chain),
      upsert: (list) => (writes.push({ table, op: 'upsert', rows: list }), Promise.resolve({ error: null })),
      then: (res, rej) => {
        if (q.op === 'update') writes.push({ table, op: 'update', ids: rows().map((r) => r.id), cols: q.cols });
        if (q.op === 'delete') writes.push({ table, op: 'delete', ids: rows().map((r) => r.id) });
        const data = rows();
        return Promise.resolve(q.head ? { count: data.length, error: null } : { data, error: null }).then(res, rej);
      },
    };
    return chain;
  };
  return { from, writes };
}

test('backup sync: updates our games and adds ones The Odds API never created', async (t) => {
  const realFetch = globalThis.fetch;
  t.after(() => (globalThis.fetch = realFetch));
  globalThis.fetch = async () => ({ ok: true, json: async () => board });
  const now = Date.parse('2026-12-06T18:30:00Z');
  const db = fakeDb({
    bbc_games: [
      { id: 'abc', sport_key: 'americanfootball_nfl', home_team: 'Arizona Cardinals', away_team: 'Philadelphia Eagles', commence_time: '2026-12-06T21:05:00+00:00' },
      { id: 'live1', sport_key: 'americanfootball_nfl', home_team: 'Atlanta Falcons', away_team: 'Detroit Lions', commence_time: '2026-12-06T18:00:00+00:00' },
    ],
  });
  const r = await syncEspnOdds(db, 'americanfootball_nfl', now);
  assert.deepEqual([r.updated, r.added], [1, 1]);
  const up = db.writes.find((w) => w.op === 'update');
  assert.deepEqual(up.ids, ['abc']);
  assert.equal(up.cols.odds.h2h[0].price, -207);
  assert.equal(up.cols.bookmaker, 'DraftKings');
  // the in-progress game keeps its pregame lines (no update)
  assert.ok(!db.writes.some((w) => w.op === 'update' && w.ids.includes('live1')));
  const add = db.writes.find((w) => w.op === 'upsert').rows;
  assert.equal(add.length, 1);
  assert.equal(add[0].home_team, 'Denver Broncos');
  assert.match(add[0].id, /^espn-\d+$/);
});

test('when The Odds API is back, ESPN stand-ins hand over or keep their bets', async () => {
  const soon = new Date(Date.now() + 3 * 3600_000).toISOString();
  const later = new Date(Date.now() + 5 * 3600_000).toISOString();
  const db = fakeDb({
    bbc_games: [
      { id: 'espn-1', sport_key: 'basketball_nba', home_team: 'Minnesota Timberwolves', away_team: 'LA Clippers', commence_time: soon },
      { id: 'espn-2', sport_key: 'basketball_nba', home_team: 'Denver Nuggets', away_team: 'Sacramento Kings', commence_time: later },
    ],
    bbc_bet_legs: [{ id: 'leg', game_id: 'espn-1' }],
  });
  const rows = [
    { id: 'oa1', home_team: 'Minnesota Timberwolves', away_team: 'Los Angeles Clippers', commence_time: soon, odds: { h2h: [{ name: 'Los Angeles Clippers', price: 150 }, { name: 'Minnesota Timberwolves', price: -170 }] } },
    { id: 'oa2', home_team: 'Denver Nuggets', away_team: 'Sacramento Kings', commence_time: later, odds: {} },
    { id: 'oa3', home_team: 'Boston Celtics', away_team: 'Detroit Pistons', commence_time: later, odds: {} },
  ];
  const out = await reconcileEspnGames(db, 'basketball_nba', rows);
  // bets on it: keep the ESPN row and its names, take the new lines
  assert.equal(out[0].id, 'espn-1');
  assert.equal(out[0].away_team, 'LA Clippers');
  assert.equal(out[0].odds.h2h[0].name, 'LA Clippers');
  // nobody used it: dropped, The Odds API row takes over
  assert.equal(out[1].id, 'oa2');
  assert.deepEqual(db.writes.find((w) => w.op === 'delete').ids, ['espn-2']);
  assert.equal(out[2].id, 'oa3');
});
