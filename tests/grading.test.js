// Parsers and cross-checks against real ESPN and Sports Game Odds responses (trimmed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseScoreboard, matchEvent, parseSummary, firstTouchdownScorer, scorerFromText, etDate } from '../netlify/lib/espn.mjs';
import { parseTdProps, parseResult, matchSgoEvent } from '../netlify/lib/sgo.mjs';

const load = (f) => JSON.parse(fs.readFileSync(new URL(`./fixtures/${f}`, import.meta.url)));

test('ESPN scoreboard parses and matches an Odds API game', () => {
  const events = parseScoreboard(load('espn-nfl-scoreboard.json'));
  const game = { home_team: 'Minnesota Vikings', away_team: 'Atlanta Falcons', commence_time: '2026-11-29T18:00:00Z' };
  const ev = matchEvent(events, game);
  assert.ok(ev, 'matched');
  assert.equal(ev.id, '401873084');
  const final = matchEvent(events, { home_team: 'Detroit Lions', away_team: 'Chicago Bears', commence_time: '2026-11-26T18:00:00Z' });
  assert.equal(final.completed, true);
  assert.deepEqual([final.awayScore, final.homeScore], [39, 35]);
});

test('ESPN dates use the Eastern calendar day (8:20 PM ET game is still Sunday)', () => {
  assert.equal(etDate('2026-11-30T01:20:00Z'), '20261129');
});

test('first touchdown skips field goals and safeties', () => {
  const s = parseSummary(load('espn-nfl-summary-chi-det.json'));
  assert.equal(s.plays[0].type, 'field-goal');
  const first = firstTouchdownScorer(s.plays);
  assert.equal(first.name, 'Jahmyr Gibbs');
  assert.ok(Object.values(s.appeared).flat().includes('Sam LaPorta'));
});

test('scorer name comes from the play text (receiver, not passer)', () => {
  assert.equal(scorerFromText('Sam LaPorta 11 Yd pass from Jared Goff (Jake Bates Kick)'), 'Sam LaPorta');
  assert.equal(scorerFromText("D'Andre Swift 4 Yd Rush (Cairo Santos Kick)"), "D'Andre Swift");
  assert.equal(scorerFromText('Team Safety'), null);
});

test('Sports Game Odds TD props: anytime and first, real prices, teams mapped', () => {
  const ev = load('sgo-nfl-bal-hou.json');
  const game = { home_team: 'Houston Texans', away_team: 'Baltimore Ravens', commence_time: '2026-11-29T18:00:00Z' };
  const p = parseTdProps(ev, game);
  assert.ok(p.anytime.length >= 15, `anytime ${p.anytime.length}`);
  assert.ok(p.first.length >= 15, `first ${p.first.length}`);
  for (const x of [...p.anytime, ...p.first]) {
    assert.ok(Number.isInteger(x.price) && Math.abs(x.price) >= 100, `price ${x.price}`);
    assert.ok(x.name && !x.name.includes('_'), `name ${x.name}`);
  }
  const ravens = p.anytime.filter((x) => x.team === 'away').length;
  const texans = p.anytime.filter((x) => x.team === 'home').length;
  assert.ok(ravens > 0 && texans > 0, 'both teams present');
  assert.ok(p.anytime[0].price <= p.anytime[p.anytime.length - 1].price, 'sorted favorite first');
});

test('Sports Game Odds results: final score and non-passing TDs per player', () => {
  const ev = load('sgo-nfl-chi-det-final.json');
  const game = { home_team: 'Detroit Lions', away_team: 'Chicago Bears', commence_time: '2026-11-26T18:00:00Z' };
  assert.ok(matchSgoEvent([ev], game));
  const r = parseResult(ev, game);
  assert.equal(r.completed, true);
  assert.deepEqual([r.away, r.home], [39, 35]);
  const tds = Object.fromEntries(Object.values(r.playerTds).filter((x) => x.tds > 0).map((x) => [x.name, x.tds]));
  assert.deepEqual(tds, { 'Jahmyr Gibbs': 3, 'Rome Odunze': 2, "D'Andre Swift": 1, 'Kyle Monangai': 2, 'Sam LaPorta': 1 });
  // passers get no credit for touchdown passes
  assert.equal(Object.values(r.playerTds).find((x) => x.name === 'Jared Goff')?.tds ?? 0, 0);
});

test('bot menu: every ref maps to the exact bet it names', async () => {
  const { buildMenu, fallbackActions } = await import('../netlify/lib/bots.mjs');
  const game = {
    id: 'g1', home_team: 'Minnesota Vikings', away_team: 'Atlanta Falcons', commence_time: '2026-11-29T18:00:00Z',
    odds: {
      h2h: [{ name: 'Minnesota Vikings', price: -323 }, { name: 'Atlanta Falcons', price: 261 }],
      spreads: [{ name: 'Minnesota Vikings', price: -115, point: -6.5 }, { name: 'Atlanta Falcons', price: -104, point: 6.5 }],
      totals: [{ name: 'Over', price: -114, point: 41.5 }, { name: 'Under', price: -106, point: 41.5 }],
    },
    props: {
      anytime: [{ id: 'BIJAN_ROBINSON_1_NFL', name: 'Bijan Robinson', price: -125 }],
      ou: {
        pass_yds: [{ id: 'KIRK_COUSINS_1_NFL', name: 'Kirk Cousins', line: 231.5, over: -115, under: -105 }],
        rush_yds: [{ id: 'BIJAN_ROBINSON_1_NFL', name: 'Bijan Robinson', line: 88.5, over: -110, under: -110 }],
      },
    },
  };
  const market = { id: 'm1', title: 'Overtime?', options: [{ key: 'a', label: 'Yes', price: 1200 }, { key: 'b', label: 'No', price: -2000 }] };
  const call = { id: 'c1', question: 'Run or pass?', options: [{ key: 'a', label: 'Run' }, { key: 'b', label: 'Pass' }], closes_at: new Date(Date.now() + 60000).toISOString(), answeredBy: [] };
  const state = { games: [game], markets: [market], calls: [call], tickets: [], bots: [{ id: 'b1', nickname: 'Lock Larry', frozen: false }] };
  const m = buildMenu(state);
  assert.deepEqual(m.legs['G1.ml.home'], { type: 'game', game_id: 'g1', market: 'h2h', selection: 'Minnesota Vikings', point: null, price: -323 });
  assert.equal(m.legs['G1.sp.away'].point, 6.5);
  assert.equal(m.legs['G1.under'].selection, 'Under');
  assert.equal(m.legs['G1.td1'].selection, 'BIJAN_ROBINSON_1_NFL');
  assert.deepEqual(m.legs['P1.a'], { type: 'prop', market_id: 'm1', option: 'a', price: 1200 });
  assert.equal(m.calls.C1.id, 'c1');
  // player over/unders: both sides, with the line
  assert.deepEqual(m.legs['G1.pyd1.o'], { type: 'game', game_id: 'g1', market: 'player_pass_yds', selection: 'KIRK_COUSINS_1_NFL|over', point: 231.5, price: -115 });
  assert.equal(m.legs['G1.ryd1.u'].selection, 'BIJAN_ROBINSON_1_NFL|under');
  assert.ok(m.lines[0].includes('G1.pyd1.o / G1.pyd1.u Kirk Cousins passing yards over/under 231.5 (-115 / -105)'));
  // the host turned rushing yards and anytime TDs off for this game: the bots don't see them
  const off = buildMenu({ ...state, room: { prop_markets: { default: ['anytime', 'pass_yds', 'rush_yds'], games: { g1: ['pass_yds'] } } } });
  assert.ok(off.legs['G1.pyd1.o'] && !off.legs['G1.ryd1.o'] && !off.legs['G1.td1']);
  const fb = fallbackActions(state);
  assert.equal(fb.length, 1);
  assert.equal(fb[0].type, 'answer_call');
});

test('bot trash talk: hit descriptions and the no-Claude fallback', async () => {
  const { describeHit, fallbackTrash, PROP_MARKETS } = await import('../netlify/lib/bots.mjs');
  assert.ok(PROP_MARKETS.includes('player_rec_yds') && PROP_MARKETS.includes('player_td'));
  const hit = {
    label: 'Bryce Young Over 235.5 passing yds', reason: 'ESPN box score: Bryce Young finished with 261 passing yards',
    owner: 'Parlay Pete', ownerIsBot: true, stake: 25, payout: 0, ticketStatus: 'pending', legs: 4, pendingLegs: 2,
    faders: [{ nickname: 'Dana', is_bot: false, label: 'Bryce Young Under 235.5 passing yds' }],
  };
  const line = describeHit(hit);
  assert.match(line, /HIT: Bryce Young Over 235\.5/);
  assert.match(line, /261 passing yards/);
  assert.match(line, /Held by Parlay Pete \(bot\): 4-leg parlay, still alive with 2 legs to go/);
  assert.match(line, /faded by Dana \(Bryce Young Under/);
  assert.match(describeHit({ ...hit, legs: 1, ticketStatus: 'won', payout: 48 }), /single, cashed 48 Bucks on a 25 stake/);
  assert.match(describeHit({ ...hit, ticketStatus: 'lost' }), /already died/);

  const bots = [{ nickname: 'Parlay Pete' }, { nickname: 'Sharp Sam' }];
  assert.deepEqual(fallbackTrash({ bots, hits: [hit] }), [{ bot: 'Parlay Pete', message: 'Bryce Young Over 235.5 passing yds. Called it. Pay the man.' }]);
  const human = { ...hit, owner: 'Dana', ownerIsBot: false, faders: [{ nickname: 'Sharp Sam', is_bot: true }] };
  assert.match(fallbackTrash({ bots, hits: [human] }, () => 0)[0].message, /Sharp Sam, how's that fade/);
  assert.match(fallbackTrash({ bots, hits: [human] }, () => 0.9)[0].message, /Enjoy it, Dana/);
  assert.deepEqual(fallbackTrash({ bots: [], hits: [hit] }), []);
});

test('bot trash talk: a hit nobody faded says so', async () => {
  const { describeHit } = await import('../netlify/lib/bots.mjs');
  const line = describeHit({ label: 'Emeka Egbuka anytime TD', owner: 'Vibes Vince', ownerIsBot: true, stake: 80, payout: 212, ticketStatus: 'won', legs: 1, pendingLegs: 0, faders: [] });
  assert.match(line, /Held by Vibes Vince \(bot\): single, cashed 212 Bucks on a 80 stake; nobody faded it/);
});
