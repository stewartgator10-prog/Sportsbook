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
