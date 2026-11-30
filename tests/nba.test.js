// NBA player props and NFL receptions: parsing real Sports Game Odds lines, grading from ESPN
// box scores, plain words, and the bots' menu.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseOuProps } from '../netlify/lib/sgo.mjs';
import { gradeStat } from '../netlify/lib/grading.mjs';
import { plainLeg } from '../src/lib/plain.js';
import { enabledProps, propTypesFor } from '../src/lib/props.js';

const event = JSON.parse(fs.readFileSync(new URL('./fixtures/sgo-nba-was-cha.json', import.meta.url))).data[0];
const game = { id: 'nba1', sport_key: 'basketball_nba', home_team: 'Charlotte Hornets', away_team: 'Washington Wizards' };

test('NBA: points, rebounds, assists and threes parse with both sides, on the ladder', () => {
  const ou = parseOuProps(event, game);
  for (const k of ['points', 'rebounds', 'assists', 'threes']) assert.ok(ou[k].length > 3, `${k}: ${ou[k].length}`);
  const p = ou.points[0];
  assert.ok(p.name && Number.isFinite(p.line) && p.over && p.under);
  assert.ok(['home', 'away'].includes(p.team));
  assert.equal(ou.pass_yds.length, 0); // no football stats on a basketball game
});

test('NBA: grading from the ESPN box score, threes from "made-attempted", DNP voids', () => {
  const box = [
    { name: 'LaMelo Ball', cat: undefined, stats: { PTS: '31', REB: '6', AST: '11', '3PT': '5-12' }, dnp: false },
    { name: 'Mark Williams', cat: undefined, stats: {}, dnp: true },
  ];
  assert.equal(gradeStat(box, 'player_points', 'LaMelo Ball', 'over', 27.5).status, 'won');
  assert.equal(gradeStat(box, 'player_assists', 'LaMelo Ball', 'under', 8.5).status, 'lost');
  const threes = gradeStat(box, 'player_threes', 'LaMelo Ball', 'over', 3.5);
  assert.equal(threes.value, 5);
  assert.equal(threes.status, 'won');
  assert.match(threes.reason, /5 threes made/);
  assert.equal(gradeStat(box, 'player_rebounds', 'Mark Williams', 'over', 9.5).status, 'void');
  const nfl = [{ name: 'Tetairoa McMillan', cat: 'receiving', stats: { REC: '7', YDS: '94' } }];
  assert.equal(gradeStat(nfl, 'player_receptions', 'Tetairoa McMillan', 'over', 5.5).status, 'won');
});

test('NBA: plain words and prop kinds per sport', () => {
  assert.equal(plainLeg({ market: 'player_points', selection: 'X|over', point: 24.5, label: 'LaMelo Ball Over 24.5 points' }), 'LaMelo Ball 25+ points');
  assert.equal(plainLeg({ market: 'player_threes', selection: 'X|under', point: 3.5, label: 'LaMelo Ball Under 3.5 threes made' }), 'LaMelo Ball under 4 3-pointers');
  assert.equal(plainLeg({ market: 'player_receptions', selection: 'X|over', point: 5.5, label: 'Tetairoa McMillan Over 5.5 receptions' }), 'Tetairoa McMillan 6+ catches');
  assert.deepEqual(propTypesFor('basketball_nba').map((t) => t.key), ['points', 'rebounds', 'assists', 'threes']);
  assert.ok(propTypesFor('americanfootball_nfl').some((t) => t.key === 'receptions'));
  assert.ok(enabledProps({}, 'g').has('threes'));
});

test('NBA: the bots can bet points and threes', async () => {
  const { buildMenu } = await import('../netlify/lib/bots.mjs');
  const ou = parseOuProps(event, game);
  const state = { room: {}, games: [{ ...game, odds: {}, props: { ou } }], markets: [], calls: [], tickets: [], bots: [] };
  const m = buildMenu(state);
  const refs = Object.keys(m.legs);
  assert.ok(refs.some((r) => /^G1\.pts1\.o$/.test(r)));
  assert.ok(refs.some((r) => /^G1\.thr1\.u$/.test(r)));
  assert.equal(m.legs['G1.pts1.o'].market, 'player_points');
});

test('NBA: no free money; +100/+100 placeholder pairs are dropped', async () => {
  const { hasHold } = await import('../netlify/lib/sgo.mjs');
  assert.equal(hasHold(100, 100), false);
  assert.equal(hasHold(125, 100), false); // a negative hold: bet both sides, win either way
  assert.equal(hasHold(-115, -105), true);
  const ou = parseOuProps(event, game);
  for (const k of Object.keys(ou)) for (const p of ou[k]) assert.ok(hasHold(p.over, p.under), `${k} ${p.name} ${p.over}/${p.under}`);
  assert.ok(!ou.threes.some((p) => p.name === 'Grant Williams' && p.over === 125 && p.under === 100));
});

test('NBA: real positions from a flat roster', async () => {
  const { rosterPositions } = await import('../netlify/lib/espn.mjs');
  const pos = rosterPositions({ athletes: [{ fullName: 'LaMelo Ball', position: { abbreviation: 'PG' } }, { fullName: 'Mark Williams', position: { abbreviation: 'C' } }] });
  assert.deepEqual(Object.values(pos).slice(0, 2).sort(), ['C', 'PG']);
});
