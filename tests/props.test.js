// Player over/under props: parsing real Sports Game Odds lines and grading from ESPN's box score.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseOuProps } from '../netlify/lib/sgo.mjs';
import { readLive } from '../netlify/lib/calls.mjs';
import { gradeStat, nameFromLabel } from '../netlify/lib/grading.mjs';
import { enabledProps } from '../src/lib/props.js';

const sgo = JSON.parse(fs.readFileSync(new URL('./fixtures/sgo-nfl-car-tb-ou.json', import.meta.url))).data[0];
const ou = parseOuProps(sgo, { home_team: 'Tampa Bay Buccaneers', away_team: 'Carolina Panthers' });

test('parses passing TD and yardage lines with both sides', () => {
  const baker = ou.pass_yds.find((p) => p.name === 'Baker Mayfield');
  assert.deepEqual({ line: baker.line, over: baker.over, under: baker.under, team: baker.team }, { line: 203.5, over: -113, under: -112, team: 'home' });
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
  // not in the box score at all: void
  assert.equal(gradeStat(L.players, 'player_rec_yds', 'Somebody Else', 'over', 20.5).status, 'void');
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
  assert.equal(enabledProps({}, 'g1').size, 6);
});
