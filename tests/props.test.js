// Player over/under props: parsing real Sports Game Odds lines and grading from ESPN's box score.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseOuProps } from '../netlify/lib/sgo.mjs';
import { readLive } from '../netlify/lib/calls.mjs';
import { gradeStat, nameFromLabel, participation } from '../netlify/lib/grading.mjs';
import { enabledProps } from '../src/lib/props.js';

const sgo = JSON.parse(fs.readFileSync(new URL('./fixtures/sgo-nfl-car-tb-ou.json', import.meta.url))).data[0];
const ou = parseOuProps(sgo, { home_team: 'Tampa Bay Buccaneers', away_team: 'Carolina Panthers' });

test('parses passing TD and yardage lines with both sides', () => {
  const baker = ou.pass_yds.find((p) => p.name === 'Baker Mayfield');
  // -113/-112 from the feed, snapped toward the house
  assert.deepEqual({ line: baker.line, over: baker.over, under: baker.under, team: baker.team }, { line: 203.5, over: -115, under: -115, team: 'home' });
  assert.equal(ou.pass_tds.find((p) => p.name === 'Bryce Young').team, 'away');
  assert.ok(ou.rush_yds.length >= 3 && ou.rec_yds.length >= 10);
  assert.ok(ou.rec_yds[0].line >= ou.rec_yds[ou.rec_yds.length - 1].line, 'sorted by line, biggest first');
});

const L = readLive(JSON.parse(fs.readFileSync(new URL('./fixtures/espn-nfl-live-chi-det.json', import.meta.url))));

test('grades over/unders from the box score', () => {
  assert.equal(gradeStat(L.players, 'player_pass_yds', 'Caleb Williams', 'over', 299.5).status, 'won'); // 345
  assert.equal(gradeStat(L.players, 'player_pass_tds', 'Jared Goff', 'over', 1.5).status, 'lost'); // 1
  assert.equal(gradeStat(L.players, 'player_rush_yds', "D'Andre Swift", 'under', 70.5).status, 'won'); // 65
  assert.equal(gradeStat(L.players, 'player_rec_yds', 'Luther Burden', 'over', 39.5).status, 'won'); // "Luther Burden III", 44
  // played but never ran it: 0 rushing yards, not a void
  assert.equal(gradeStat(L.players, 'player_rush_yds', 'Rome Odunze', 'over', 2.5).status, 'lost');
  // not in the box score at all: grading asks participation() first (see below); on its own that's a 0
  assert.equal(gradeStat(L.players, 'player_rec_yds', 'Somebody Else', 'over', 20.5).status, 'lost');
  assert.match(gradeStat(L.players, 'player_pass_yds', 'Caleb Williams', 'over', 299.5).reason, /345 passing yards/);
});

test('reads the player name back from a leg label', () => {
  assert.equal(nameFromLabel('Baker Mayfield Over 203.5 passing yds'), 'Baker Mayfield');
  assert.equal(nameFromLabel("D'Andre Swift Under 70.5 rushing yds"), "D'Andre Swift");
});

test('a game uses its own prop picks, otherwise the room default', () => {
  const room = { prop_markets: { default: ['anytime', 'pass_yds'], games: { g2: ['rush_yds'] } } };
  assert.deepEqual([...enabledProps(room, 'g1')], ['anytime', 'pass_yds']);
  assert.deepEqual([...enabledProps(room, 'g2')], ['rush_yds']);
  assert.equal(enabledProps({}, 'g1').size, 11); // every kind: 6 football + receptions + 4 basketball
});

import { parseTdProps, vetProps } from '../netlify/lib/sgo.mjs';
import { didNotPlay } from '../netlify/lib/grading.mjs';

test('players on injured reserve get no lines; questionable ones are tagged', () => {
  const game = { home_team: 'Tampa Bay Buccaneers', away_team: 'Carolina Panthers' };
  const td = parseTdProps(sgo, game);
  const fresh = parseOuProps(sgo, game);
  const names = [...td.anytime, ...td.first, ...Object.values(fresh).flat()].map((p) => p.name);
  for (const hurt of ['Jalen McMillan', 'Jonathon Brooks']) assert.ok(!names.includes(hurt), `${hurt} is on IR`);
  assert.ok(td.anytime.length > 10, 'healthy players still have lines');
});

test("ESPN's injury report drops players who are out and tags the questionable ones", () => {
  const props = { anytime: [{ id: 'a', name: 'Joe Burrow', price: 400 }, { id: 'b', name: 'Zach Wilson', price: 900 }], first: [], ou: { pass_yds: [{ id: 'b', name: 'Zach Wilson', line: 150.5 }] } };
  const v = vetProps(props, { joeburrow: 'Questionable', zachwilson: 'Out' });
  assert.deepEqual(v.anytime.map((p) => [p.name, p.injury]), [['Joe Burrow', 'Q']]);
  assert.equal(v.ou.pass_yds.length, 0);
});

test('props on someone listed out are refunded; no-trace players go to the host', () => {
  assert.equal(didNotPlay(L, 'Caleb Williams'), null);
  // no trace in the box score or the plays: not refunded automatically, the host is asked
  assert.equal(didNotPlay(L, 'Somebody Else'), null);
  assert.ok(participation(L, 'Somebody Else').unknown);
  assert.match(didNotPlay({ ...L, injuries: { calebwilliams: 'Out' } }, 'Caleb Williams'), /was out/);
});

test('prop prices snap to a real sportsbook ladder', async () => {
  const { ladder } = await import('../netlify/lib/sgo.mjs');
  // always toward the house: plus prices down, minus prices further from even
  assert.deepEqual([1074, 5739, 2049, 3349, 761, 185, -111, -142, 113, -336, 2290, 2800].map(ladder), [1000, 5500, 2000, 3000, 750, 185, -115, -145, 110, -340, 2200, 2800]);
  assert.deepEqual([6700, 49000, 31000].map(ladder), [6500, 40000, 30000]);
});

test('matchup: real positions from the roster, records and starting QBs from the summary', async () => {
  const { withMatchup } = await import('../netlify/lib/espn.mjs');
  const summary = { header: { competitions: [{ competitors: [
    { homeAway: 'home', team: { id: '27', abbreviation: 'TB' }, record: [{ summary: '6-4' }] },
    { homeAway: 'away', team: { id: '29', abbreviation: 'CAR' }, record: [{ summary: '5-5' }] },
  ] }] } };
  const roster = { athletes: [{ position: 'offense', items: [
    { fullName: 'Darren Waller', position: { abbreviation: 'TE' } },
    { fullName: 'Tetairoa McMillan', position: { abbreviation: 'WR' } },
    { fullName: 'Chris Godwin', position: { abbreviation: 'WR' } },
  ] }] };
  const props = {
    anytime: [{ id: 'w', name: 'Darren Waller', team: 'home', price: 300 }, { id: 'g', name: 'Chris Godwin Jr.', team: 'home', price: 250 }],
    first: [],
    ou: { pass_yds: [{ id: 'y', name: 'Bryce Young', team: 'away', line: 235.5 }, { id: 'm', name: 'Baker Mayfield', team: 'home', line: 250.5 }], rec_yds: [{ id: 't', name: 'Tetairoa McMillan', team: 'away', line: 55.5 }] },
  };
  const out = withMatchup(props, summary, [roster]);
  assert.equal(out.anytime[0].pos, 'TE');
  assert.equal(out.anytime[1].pos, 'WR'); // "Jr." on the odds feed, not on the roster
  assert.equal(out.ou.rec_yds[0].pos, 'WR');
  assert.deepEqual(out.matchup, { away: { record: '5-5', qb: 'Bryce Young' }, home: { record: '6-4', qb: 'Baker Mayfield' } });
});

test('NBA: missing from the box score means inactive; Suspension is a refund', () => {
  const nba = { players: [{ name: 'Jalen Brunson', stats: { PTS: '30' } }], plays: [], injuries: { mikalbridges: 'Suspension' }, sport: 'basketball_nba' };
  assert.ok(participation(nba, 'Josh Hart').out);
  assert.match(participation(nba, 'Mikal Bridges').out, /suspended/);
  assert.deepEqual(participation(nba, 'Jalen Brunson'), { played: true });
});

test('props feeds out of quota: the server pauses retries and the board hides the button', async () => {
  const { propsOff } = await import('../src/lib/props.js');
  const { propsPaused, OFF_MESSAGE } = await import('../netlify/functions/props.mjs');
  const now = Date.parse('2026-12-06T18:30:00Z');
  const at = (min) => new Date(now - min * 60_000).toISOString();
  const quota = { props: { unavailable: { kind: 'quota', at: at(5) } } };
  assert.equal(propsOff(quota, now), true);
  assert.equal(propsPaused(quota.props, now), true);
  // after 30 minutes the server tries again; the button stays hidden until a feed has lines
  assert.equal(propsOff({ props: { unavailable: { kind: 'quota', at: at(31) } } }, now), true);
  assert.equal(propsPaused({ unavailable: { kind: 'quota', at: at(31) } }, now), false);
  // a mark nobody re-checked for 6 hours is ignored
  assert.equal(propsOff({ props: { unavailable: { kind: 'quota', at: at(361) } } }, now), false);
  // "nothing posted yet": keep the button (lines may come), but don't re-ask for 10 minutes
  assert.equal(propsOff({ props: { unavailable: { kind: 'none', at: at(5) } } }, now), false);
  assert.equal(propsPaused({ unavailable: { kind: 'none', at: at(5) } }, now), true);
  assert.equal(propsPaused({ unavailable: { kind: 'none', at: at(11) } }, now), false);
  // cached lines from earlier still show
  assert.equal(propsOff({ props: { unavailable: { kind: 'quota', at: at(5) }, anytime: [{ id: 1 }] } }, now), false);
  assert.match(OFF_MESSAGE.quota, /taking the day off/);
});
