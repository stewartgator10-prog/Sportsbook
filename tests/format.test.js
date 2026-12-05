import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amToDec, decToAm, parlayDecimal, parlayKind, round2, fmtPoint } from '../src/lib/format.js';
import { potentialPayout } from '../src/components/ticket-math.js';

test('American ↔ decimal odds', () => {
  assert.equal(amToDec(150), 2.5);
  assert.equal(round2(amToDec(-110)), 1.91);
  assert.equal(decToAm(2.5), 150);
  assert.equal(decToAm(1 + 100 / 110), -110);
});

test('parlay pricing matches the server (+130, +200, +100 → +1280)', () => {
  const d = parlayDecimal([{ price: 130 }, { price: 200 }, { price: 100 }]);
  assert.equal(decToAm(d), 1280);
  assert.equal(round2(50 * d), 690);
});

test('boost adds 50% to profit, golden boost 100%, never the stake', () => {
  assert.equal(potentialPayout({ stake: 100, potential_payout: 200, boosted: true }), 250);
  assert.equal(potentialPayout({ stake: 100, potential_payout: 200, boosted: true, boost_golden: true }), 300);
  assert.equal(potentialPayout({ stake: 100, potential_payout: 200, boosted: false }), 200);
});

test('spread formatting', () => {
  assert.equal(fmtPoint(-3.5), '-3.5');
  assert.equal(fmtPoint(3.5), '+3.5');
  assert.equal(fmtPoint(0), 'PK');
});

test('team names split for phones', async () => {
  const { splitTeam } = await import('../src/lib/teams.js');
  assert.deepEqual(splitTeam('Minnesota Vikings', 'americanfootball_nfl'), { main: 'Vikings', sub: 'Minnesota' });
  assert.deepEqual(splitTeam('Boston Red Sox', 'baseball_mlb'), { main: 'Red Sox', sub: 'Boston' });
  assert.deepEqual(splitTeam('Ohio State Buckeyes', 'americanfootball_ncaaf'), { main: 'Ohio State', sub: 'Buckeyes' });
  assert.deepEqual(splitTeam('Alabama Crimson Tide', 'americanfootball_ncaaf'), { main: 'Alabama', sub: 'Crimson Tide' });
  assert.deepEqual(splitTeam('Manchester City', 'soccer_epl'), { main: 'Manchester City', sub: '' });
});

// These numbers come straight from bbc_parlay_decimal in the database.
test('SGP pricing matches the server', () => {
  const r6 = (x) => Math.round(x * 1e6) / 1e6;
  const L = (gameKey, market, selection, price) => ({ gameKey, market, selection, price });
  assert.equal(r6(parlayDecimal([L('a', 'spreads', 'X', -110), L('b', 'totals', 'Over', -110)])), 3.644628);
  assert.equal(r6(parlayDecimal([L('a', 'spreads', 'X', -110), L('a', 'totals', 'Over', -110)])), 3.380165);
  assert.equal(r6(parlayDecimal([L('a', 'h2h', 'X', -300), L('a', 'spreads', 'X', -110)])), 1.909091);
  assert.equal(r6(parlayDecimal([L('a', 'h2h', 'Y', 250), L('a', 'spreads', 'Y', -110)])), 3.5);
  assert.equal(r6(parlayDecimal([L('a', 'player_first_td', 'P1', 600), L('a', 'player_td', 'P1', 150)])), 7);
  assert.equal(r6(parlayDecimal([L('a', 'spreads', 'X', -110), L('a', 'totals', 'Over', -110), L('b', 'h2h', 'Z', 120)])), 7.436364);
  // two picks on the same player pay as the riskier one: "no catches" already means "under 4.5 yards"
  assert.equal(r6(parlayDecimal([L('a', 'player_receptions', 'LOFTIN|under', 140), L('a', 'player_rec_yds', 'LOFTIN|under', -110)])), 2.4);
  assert.equal(decToAm(parlayDecimal([L('a', 'player_receptions', 'LOFTIN|over', -125), L('a', 'player_rec_yds', 'LOFTIN|over', 100)])), 100);
  assert.equal(r6(parlayDecimal([L('a', 'player_td', 'HUB', 150), L('a', 'player_rush_yds', 'HUB|over', -115)])), 2.5);
  // different players in the same game still stack (with the same-game trim)
  assert.equal(r6(parlayDecimal([L('a', 'player_pass_yds', 'QB|over', -115), L('a', 'player_rec_yds', 'WR|over', -115)])), r6(1 + (amToDec(-115) ** 2 - 1) * 0.9));
  // the live SGP from the database test: Vikings ML -740, Vikings -10.5 -104, Over -107 → +252
  assert.equal(decToAm(parlayDecimal([L('v', 'h2h', 'MIN', -740), L('v', 'spreads', 'MIN', -104), L('v', 'totals', 'Over', -107)])), 252);
});

test('names the parlay type', () => {
  const L = (gameKey) => ({ gameKey, price: 100 });
  assert.equal(parlayKind([L('a'), L('b')]), 'Parlay');
  assert.equal(parlayKind([L('a'), L('a')]), 'SGP');
  assert.equal(parlayKind([L('a'), L('a'), L('b')]), 'SGP+');
});

test('the slip spots two picks on the same player', async () => {
  const { hasSamePlayerPair } = await import('../src/lib/format.js');
  const L = (gameKey, market, selection) => ({ gameKey, market, selection, price: -110 });
  assert.equal(hasSamePlayerPair([L('a', 'player_td', 'HUB'), L('a', 'player_rush_yds', 'HUB|over')]), true);
  assert.equal(hasSamePlayerPair([L('a', 'player_td', 'HUB'), L('a', 'player_rush_yds', 'QB|over')]), false);
  assert.equal(hasSamePlayerPair([L('a', 'h2h', 'X'), L('a', 'spreads', 'X')]), false);
});
