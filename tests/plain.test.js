import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getsBack, plainLeg, proLeg } from '../src/lib/plain.js';

const NFL = 'americanfootball_nfl';
test('plain words: game lines', () => {
  assert.equal(plainLeg({ market: 'h2h', selection: 'Carolina Panthers' }, NFL), 'Panthers win');
  assert.equal(plainLeg({ market: 'spreads', selection: 'Carolina Panthers', point: 3.5 }, NFL), 'Panthers win, or lose by 3 or less');
  assert.equal(plainLeg({ market: 'spreads', selection: 'Tampa Bay Buccaneers', point: -3.5 }, NFL), 'Buccaneers win by 4+');
  assert.equal(plainLeg({ market: 'spreads', selection: 'Tampa Bay Buccaneers', point: -3 }, NFL), 'Buccaneers win by 4+');
  assert.equal(plainLeg({ market: 'spreads', selection: 'Carolina Panthers', point: 3 }, NFL), 'Panthers win, or lose by less than 3');
  assert.equal(plainLeg({ market: 'totals', selection: 'Over', point: 43.5 }, NFL), '44+ total points');
  assert.equal(plainLeg({ market: 'totals', selection: 'Under', point: 43.5 }, NFL), '43 or fewer total points');
  assert.equal(plainLeg({ market: 'totals', selection: 'Over', point: 6.5 }, 'icehockey_nhl'), '7+ total goals');
  assert.equal(plainLeg({ market: 'h2h', selection: 'Ohio State Buckeyes' }, 'americanfootball_ncaaf'), 'Ohio State win');
  assert.equal(proLeg({ market: 'spreads', selection: 'Carolina Panthers', point: 3.5 }, NFL), 'Panthers +3.5');
  assert.equal(plainLeg({ market: 'h2h', selection: 'Milwaukee Bucks' }, 'basketball_nba'), 'Milwaukee win'); // not "Bucks win"
  assert.equal(proLeg({ market: 'h2h', selection: 'Carolina Panthers' }, NFL), 'Panthers moneyline');
});

test('plain words: player props', () => {
  assert.equal(plainLeg({ market: 'player_td', label: 'Chuba Hubbard anytime TD' }), 'Chuba Hubbard scores a TD');
  assert.equal(plainLeg({ market: 'player_first_td', label: 'Chuba Hubbard first TD' }), 'Chuba Hubbard scores the first TD');
  assert.equal(plainLeg({ market: 'player_pass_tds', selection: 'X|over', point: 1.5, label: 'Baker Mayfield Over 1.5 passing TDs' }), 'Baker Mayfield throws 2+ TDs');
  assert.equal(plainLeg({ market: 'player_pass_tds', selection: 'X|under', point: 1.5, label: 'Baker Mayfield Under 1.5 passing TDs' }), 'Baker Mayfield throws 1 or fewer TDs');
  assert.equal(plainLeg({ market: 'player_pass_tds', selection: 'X|under', point: 0.5, label: 'Bryce Young Under 0.5 passing TDs' }), 'Bryce Young throws no TDs');
  assert.equal(plainLeg({ market: 'player_rec_yds', selection: 'X|over', point: 55.5, label: 'Tetairoa McMillan Over 55.5 receiving yds' }), 'Tetairoa McMillan 56+ receiving yards');
  assert.equal(plainLeg({ market: 'player_rush_yds', selection: 'X|under', point: 66.5, label: 'Chuba Hubbard Under 66.5 rushing yds' }), 'Chuba Hubbard under 67 rushing yards');
  assert.equal(plainLeg({ market: 'prop', label: 'Yes' }), 'Yes');
});

test('plain words: what a pick pays back', () => {
  assert.equal(getsBack(158), 26);
  assert.equal(getsBack(-110), 19);
  assert.equal(getsBack(-244, 100), 141);
});

test('plain words: party wording for server feed lines', async () => {
  const { partyWords } = await import('../src/lib/plain.js');
  assert.equal(partyWords('Sam opened the book. Everyone starts with 1,000 Bucks.'), 'Sam started game night. Everyone starts with 1,000 Bucks.');
  assert.equal(partyWords('⏱ Game length: 3 hours. Biggest bankroll at the final whistle wins.'), '⏱ Game length: 3 hours. Most Bucks at the final whistle wins.');
  assert.equal(partyWords('Fade Fiona lost 40 on Los Angeles Chargers ML.'), 'Fade Fiona lost 40 on Chargers to win.');
  assert.equal(partyWords('Fade Fiona lost 40 on Los Angeles Chargers ML.', true), 'Fade Fiona lost 40 on Los Angeles Chargers ML.');
  assert.equal(partyWords('Parlay Pete fired a 3-leg live SGP at +11128 for 10.'), 'Parlay Pete fired a 3-pick ticket for 10.');
  assert.equal(partyWords('Big No lost 50 on a 2-leg parlay.'), 'Big No lost 50 on a 2-pick ticket.');
});

test('race: open picks count toward your standing, leader on top, you pinned in a big room', async () => {
  const { laneOrder, standing } = await import('../src/lib/race.js');
  const ps = [{ id: 'a', bankroll: 1000, created_at: '1' }, { id: 'b', bankroll: 950, created_at: '2' }];
  assert.equal(standing(ps[1], { b: 50 }), 1000);
  assert.deepEqual(laneOrder(ps, { b: 100 }, 'a').lanes.map((p) => p.id), ['b', 'a']);
  const big = Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, bankroll: 1000 - i, created_at: String(i) }));
  assert.equal(laneOrder(big, {}, 'p7').lanes[0].id, 'p7'); // 8th place, pinned to the top
  assert.equal(laneOrder(big, {}, 'p2').lanes[0].id, 'p0'); // already on screen: plain race order
});

test('race: ties share a place, and you come first among the people you are tied with', async () => {
  const { laneOrder, places } = await import('../src/lib/race.js');
  const ps = ['a', 'b', 'c'].map((id, i) => ({ id, bankroll: 1000, created_at: String(i) }));
  const pl = places(ps, {});
  assert.deepEqual(Object.values(pl), [{ rank: 0, tied: true }, { rank: 0, tied: true }, { rank: 0, tied: true }]);
  assert.equal(laneOrder(ps, {}, 'c').lanes[0].id, 'c');
  assert.deepEqual(places([...ps, { id: 'd', bankroll: 900, created_at: '9' }], {}).d, { rank: 3, tied: false });
});

test('plain words: bot slang becomes fan words', async () => {
  const { dejargon } = await import('../src/lib/plain.js');
  assert.equal(dejargon("Sam's on the Panthers ML? Fading that with my whole heart."), "Sam's on the Panthers to win? Betting against that with my whole heart.");
  assert.equal(dejargon('Chalk walks, Sam. Hornets cover and I collect.'), 'Favorites win, Sam. Hornets come through and I collect.');
  assert.equal(dejargon('Bucky Irving is cashing today. Riding a +3.5 dog? Bold.'), 'Bucky Irving is hitting today. Riding an underdog? Bold.');
  assert.equal(dejargon('Lock it in, Dana.'), 'Lock it in, Dana.');
});

test('plain words: the jargon filter leaves the bots\' names alone', async () => {
  const { dejargon } = await import('../src/lib/plain.js');
  assert.equal(dejargon('Fade Fiona says your three-leg dreams are cute, Parlay Pete.'), 'Fade Fiona says your three-pick dreams are cute, Parlay Pete.');
  assert.equal(dejargon('Steady money beats flashy parlays. Fade the Bucks.'), 'Steady money beats flashy combo tickets. Bet against the Bucks.');
});

test('plain words: whole Bucks round from cents (25 x 2.3 = 57.4999... in floating point shows 58)', async () => {
  const { whole, dejargon } = await import('../src/lib/plain.js');
  assert.equal(whole(25 * 2.3), 58);
  assert.equal(whole(57.25), 57);
  assert.equal(dejargon('Taking Texas at plus money, Sam.'), 'Taking Texas as the underdog, Sam.');
});
