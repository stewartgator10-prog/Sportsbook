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

test('when The Odds API is back, ESPN-made games keep their row and remember its id', async () => {
  const soon = new Date(Date.now() + 3 * 3600_000).toISOString();
  const later = new Date(Date.now() + 5 * 3600_000).toISOString();
  const db = fakeDb({
    bbc_games: [
      { id: 'espn-1', sport_key: 'basketball_nba', home_team: 'Minnesota Timberwolves', away_team: 'LA Clippers', commence_time: soon },
      { id: 'espn-2', sport_key: 'basketball_nba', home_team: 'Denver Nuggets', away_team: 'Sacramento Kings', commence_time: later },
    ],
  });
  const rows = [
    { id: 'oa1', home_team: 'Minnesota Timberwolves', away_team: 'Los Angeles Clippers', commence_time: soon, odds: { h2h: [{ name: 'Los Angeles Clippers', price: 150 }, { name: 'Minnesota Timberwolves', price: -170 }] } },
    // listed the other way round by The Odds API (neutral site)
    { id: 'oa2', home_team: 'Sacramento Kings', away_team: 'Denver Nuggets', commence_time: later, odds: { spreads: [{ name: 'Sacramento Kings', point: 9.5, price: -110 }, { name: 'Denver Nuggets', point: -9.5, price: -110 }] } },
    { id: 'oa3', home_team: 'Boston Celtics', away_team: 'Detroit Pistons', commence_time: later, odds: {} },
  ];
  const out = await reconcileEspnGames(db, 'basketball_nba', rows);
  assert.deepEqual(out.map((r) => [r.id, r.odds_api_id]), [['espn-1', 'oa1'], ['espn-2', 'oa2'], ['oa3', undefined]]);
  assert.equal(out[0].away_team, 'LA Clippers');
  assert.equal(out[0].odds.h2h[0].name, 'LA Clippers');
  assert.deepEqual([out[1].home_team, out[1].away_team], ['Denver Nuggets', 'Sacramento Kings']);
  assert.deepEqual(out[1].odds.spreads.map((o) => o.name), ['Sacramento Kings', 'Denver Nuggets']);
  // nothing is deleted (a bet placed a moment earlier keeps its game)
  assert.ok(!db.writes.some((w) => w.op === 'delete'));
  const { oddsApiId } = await import('../netlify/lib/espn-odds.mjs');
  assert.equal(oddsApiId({ id: 'espn-9' }), null);
  assert.equal(oddsApiId({ id: 'espn-9', odds_api_id: 'oa9' }), 'oa9');
  assert.equal(oddsApiId({ id: 'abc' }), 'abc');
});

test('soccer: the moneyline only comes with its draw price', () => {
  const comp = (draw) => ({ odds: [{ provider: { name: 'DraftKings' }, moneyline: { home: { close: { odds: '+180' } }, away: { close: { odds: '+140' } }, ...(draw ? { draw: { close: { odds: draw } } } : {}) } }] });
  const three = oddsFromCompetition(comp('+250'), 'Fulham', 'Brentford', { threeWay: true });
  assert.deepEqual(three.odds.h2h, [{ name: 'Brentford', price: 140 }, { name: 'Fulham', price: 180 }, { name: 'Draw', price: 250 }]);
  // no draw price: no moneyline at all (a two-way soccer moneyline can't lose both ways)
  assert.equal(oddsFromCompetition(comp(null), 'Fulham', 'Brentford', { threeWay: true }), null);
});

test('only current prices: an opening number is never used', () => {
  const comp = { odds: [{ provider: { name: 'DraftKings' }, moneyline: { home: { open: { odds: '-500' } }, away: { open: { odds: '+380' } } } }] };
  assert.equal(oddsFromCompetition(comp, 'Denver Broncos', 'Miami Dolphins'), null);
});

test('home and away listed the other way round still match, with prices on the right teams', async (t) => {
  const g = { home_team: 'Miami Dolphins', away_team: 'Denver Broncos', commence_time: '2026-12-06T21:05:00Z' };
  const e = findEspnGame(events, g);
  assert.equal(e?.flipped, true);
  const realFetch = globalThis.fetch;
  t.after(() => (globalThis.fetch = realFetch));
  globalThis.fetch = async () => ({ ok: true, json: async () => board });
  const db = fakeDb({ bbc_games: [{ id: 'x', sport_key: 'americanfootball_nfl', ...g, commence_time: '2026-12-06T20:05:00+00:00' }] });
  await syncEspnOdds(db, 'americanfootball_nfl', Date.parse('2026-12-06T18:30:00Z'));
  const up = db.writes.find((w) => w.op === 'update' && w.ids.includes('x')).cols;
  // Denver is ESPN's home team at -2000, whatever side our row lists it on
  assert.deepEqual(up.odds.h2h.find((o) => o.name === 'Denver Broncos').price, -2000);
  assert.deepEqual(up.odds.spreads.find((o) => o.name === 'Denver Broncos').point, -16.5);
  // ESPN's kickoff (21:05) replaces ours (20:05)
  assert.equal(up.commence_time, '2026-12-06T21:05:00.000Z');
});

test('stale pregame lines are paused', async () => {
  const { linesStale } = await import('../src/lib/format.js');
  const now = Date.parse('2026-12-06T18:30:00Z');
  assert.equal(linesStale({ odds_updated_at: '2026-12-06T18:00:00Z' }, now), false);
  assert.equal(linesStale({ odds_updated_at: '2026-12-06T15:00:00Z' }, now), true);
  assert.equal(linesStale({ odds_updated_at: null }, now), true);
  assert.equal(linesStale({ is_demo: true, odds_updated_at: null }, now), false);
  // games more than 2 days out: 12 hours
  const far = '2026-12-10T01:15:00Z';
  assert.equal(linesStale({ commence_time: far, odds_updated_at: '2026-12-06T08:00:00Z' }, now), false);
  assert.equal(linesStale({ commence_time: far, odds_updated_at: '2026-12-06T06:00:00Z' }, now), true);
});

test('same mascot at a neutral site: full names decide which way round', async () => {
  const { pairOrder, ourNames } = await import('../netlify/lib/espn-odds.mjs');
  assert.equal(pairOrder('LSU Tigers', 'Auburn Tigers', 'Auburn Tigers', 'LSU Tigers'), true);
  assert.equal(pairOrder('LSU Tigers', 'Auburn Tigers', 'LSU Tigers', 'Auburn Tigers'), false);
  assert.equal(pairOrder('LA Clippers', 'Denver Nuggets', 'Los Angeles Clippers', 'Denver Nuggets'), false);
  assert.equal(pairOrder('LSU Tigers', 'Auburn Tigers', 'Alabama Crimson Tide', 'Georgia Bulldogs'), null);
  const to = ourNames('Auburn Tigers', 'LSU Tigers', 'LSU Tigers', 'Auburn Tigers');
  assert.equal(to('Auburn Tigers'), 'Auburn Tigers');
  assert.equal(ourNames('Minnesota Timberwolves', 'Los Angeles Clippers', 'Minnesota Timberwolves', 'LA Clippers')('Los Angeles Clippers'), 'LA Clippers');
  // whole-game matching places a name the other feed spells differently
  const uc = ourNames('Connecticut Huskies', 'Washington Huskies', 'UConn Huskies', 'Washington Huskies');
  assert.deepEqual([uc('Connecticut Huskies'), uc('Washington Huskies'), uc('Over')], ['UConn Huskies', 'Washington Huskies', 'Over']);
  const db = fakeDb({ bbc_games: [{ id: 'espn-7', sport_key: 'americanfootball_ncaaf', home_team: 'LSU Tigers', away_team: 'Auburn Tigers', commence_time: new Date(Date.now() + 3600_000).toISOString() }] });
  const [r] = await reconcileEspnGames(db, 'americanfootball_ncaaf', [
    { id: 'oa7', home_team: 'Auburn Tigers', away_team: 'LSU Tigers', commence_time: new Date(Date.now() + 3600_000).toISOString(), odds: { h2h: [{ name: 'LSU Tigers', price: -300 }, { name: 'Auburn Tigers', price: 250 }] } },
  ]);
  assert.equal(r.id, 'espn-7');
  assert.equal(r.odds.h2h.find((o) => o.name === 'Auburn Tigers').price, 250);
  assert.equal(r.odds.h2h.find((o) => o.name === 'LSU Tigers').price, -300);
});

test('DraftKings pulls a game\'s lines: the game locks right away', async (t) => {
  const pulled = JSON.parse(JSON.stringify(board));
  const ev = pulled.events.find((e) => e.competitions[0].competitors.some((c) => c.team.displayName === 'Denver Broncos'));
  ev.competitions[0].odds = [];
  const realFetch = globalThis.fetch;
  t.after(() => (globalThis.fetch = realFetch));
  globalThis.fetch = async () => ({ ok: true, json: async () => pulled });
  const db = fakeDb({ bbc_games: [{ id: 'den', sport_key: 'americanfootball_nfl', home_team: 'Denver Broncos', away_team: 'Miami Dolphins', commence_time: '2026-12-06T21:05:00+00:00', odds: { h2h: [] }, odds_updated_at: '2026-12-06T18:00:00Z' }] });
  await syncEspnOdds(db, 'americanfootball_nfl', Date.parse('2026-12-06T18:30:00Z'));
  const up = db.writes.find((w) => w.op === 'update' && w.ids.includes('den')).cols;
  assert.equal(up.odds_updated_at, null);
  assert.equal(up.odds, undefined); // the old numbers stay on the card, locked
});

test('mascots alone never merge two different games', async () => {
  const { pairOrder, pairMatch } = await import('../netlify/lib/espn-odds.mjs');
  // Mizzou Tigers @ Miss St Bulldogs is not Auburn Tigers @ Georgia Bulldogs
  assert.equal(pairOrder('Georgia Bulldogs', 'Auburn Tigers', 'Mississippi State Bulldogs', 'Missouri Tigers'), null);
  // "Kansas St" = "Kansas State"; listed the other way round, full names decide
  assert.equal(pairOrder('Arizona Wildcats', 'Kansas St Wildcats', 'Kansas State Wildcats', 'Arizona Wildcats'), true);
  assert.equal(pairMatch('Kansas St Wildcats', 'Arizona Wildcats', 'Kansas State Wildcats', 'Arizona Wildcats').score, 4);
  const soon = new Date(Date.now() + 3600_000).toISOString();
  const db = fakeDb({ bbc_games: [
    { id: 'espn-1', sport_key: 'americanfootball_ncaaf', home_team: 'Georgia Bulldogs', away_team: 'Auburn Tigers', commence_time: soon },
  ] });
  const out = await reconcileEspnGames(db, 'americanfootball_ncaaf', [
    { id: 'oaM', home_team: 'Mississippi State Bulldogs', away_team: 'Missouri Tigers', commence_time: soon, odds: {} },
    { id: 'oaG', home_team: 'Georgia Bulldogs', away_team: 'Auburn Tigers', commence_time: soon, odds: {} },
  ]);
  assert.deepEqual(out.map((r) => r.id), ['oaM', 'espn-1']);
  // a missing odds entry doesn't crash
  assert.equal(oddsFromCompetition({ odds: [null] }, 'A', 'B'), null);
});

test('a game next to a same-mascot game still gets added; doubleheaders pick the nearer kickoff', async (t) => {
  const at = (h) => new Date(Date.parse('2026-12-06T18:30:00Z') + h * 3600_000).toISOString();
  const comp = (home, away) => ({ competitors: [{ homeAway: 'home', team: { displayName: home } }, { homeAway: 'away', team: { displayName: away } }], odds: [{ provider: { name: 'DraftKings' }, moneyline: { home: { close: { odds: '-150' } }, away: { close: { odds: '+130' } } } }] });
  const ev = (id, home, away, h) => ({ id, date: at(h), status: { type: { state: 'pre' } }, competitions: [comp(home, away)] });
  const sb = { events: [ev('1', 'Georgia Bulldogs', 'Auburn Tigers', 2), ev('2', 'Mississippi State Bulldogs', 'Missouri Tigers', 2)] };
  const realFetch = globalThis.fetch;
  t.after(() => (globalThis.fetch = realFetch));
  globalThis.fetch = async () => ({ ok: true, json: async () => sb });
  const db = fakeDb({ bbc_games: [{ id: 'uga', sport_key: 'americanfootball_ncaaf', home_team: 'Georgia Bulldogs', away_team: 'Auburn Tigers', commence_time: at(2) }] });
  const res = await syncEspnOdds(db, 'americanfootball_ncaaf', Date.parse('2026-12-06T18:30:00Z'));
  assert.deepEqual([res.updated, res.added], [1, 1]);

  const { findEspnGame: find } = await import('../netlify/lib/espn-odds.mjs');
  const events = [
    { espnId: 'g1', home: 'New York Yankees', away: 'Boston Red Sox', date: at(0) },
    { espnId: 'g2', home: 'New York Yankees', away: 'Boston Red Sox', date: at(2.5) },
  ];
  assert.equal(find(events, { home_team: 'New York Yankees', away_team: 'Boston Red Sox', commence_time: at(0.1) })?.espnId, 'g1');
  assert.equal(find(events, { home_team: 'New York Yankees', away_team: 'Boston Red Sox', commence_time: at(1.25) }), null);
});
