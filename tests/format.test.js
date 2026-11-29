import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amToDec, decToAm, parlayDecimal, round2, fmtPoint } from '../src/lib/format.js';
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
