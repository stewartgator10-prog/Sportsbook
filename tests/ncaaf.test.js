// College football player props: matching the props feed's school names to ours, and parsing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { matchSgoEvent, parseOuProps, parseTdProps, sameTeam } from '../netlify/lib/sgo.mjs';
import { PROP_SPORTS, propTypesFor } from '../src/lib/props.js';

const NCAAF = 'americanfootball_ncaaf';
const event = JSON.parse(fs.readFileSync(new URL('./fixtures/sgo-ncaaf-wake-miami.json', import.meta.url))).data[0];
const game = { id: 'cfb1', sport_key: NCAAF, home_team: 'Miami Hurricanes', away_team: 'Wake Forest Demon Deacons', commence_time: '2026-12-05T17:00:00Z' };

test('college: school names match across feeds, without false matches', () => {
  const t = (long, medium) => ({ names: { long, medium } });
  assert.ok(sameTeam('Miami Hurricanes', t('Miami', 'Miami Hurricanes'), NCAAF));
  assert.ok(sameTeam('Wake Forest Demon Deacons', t('Wake Forest', 'Wake Forest'), NCAAF));
  assert.ok(sameTeam('North Texas Mean Green', t('North Texas', 'North Texas'), NCAAF));
  assert.ok(sameTeam('Buffalo Bulls', t('Buffalo Bulls', 'Buffalo'), NCAAF));
  assert.ok(sameTeam('UTSA Roadrunners', t('UTSA', 'UTSA'), NCAAF));
  assert.ok(!sameTeam('Texas Tech Red Raiders', t('Texas', 'Texas'), NCAAF));
  assert.ok(!sameTeam('Miami (OH) RedHawks', t('Miami', 'Miami Hurricanes'), NCAAF));
  assert.ok(!sameTeam('Miami Dolphins', t('Miami', 'Miami Hurricanes'), 'americanfootball_nfl')); // pro names stay exact
});

test('college: the real Wake Forest @ Miami event matches, including when the feed flips home and away', () => {
  assert.equal(matchSgoEvent([event], game)?.swapped, false);
  const flipped = { ...game, home_team: game.away_team, away_team: game.home_team };
  assert.equal(matchSgoEvent([event], flipped)?.swapped, true);
});

test('college: TD scorers and yardage lines parse, with players on the right team', () => {
  const td = parseTdProps(event, game);
  assert.ok(td.anytime.length > 10, `anytime ${td.anytime.length}`);
  const ou = parseOuProps(event, game);
  assert.ok(ou.rec_yds.length > 5 && ou.receptions.length > 5 && ou.rush_yds.length > 3);
  const sides = new Set(td.anytime.map((p) => p.team));
  assert.ok(sides.has('home') && sides.has('away'));
  // players listed under the feed's Miami team are on our home side
  const miami = Object.values(event.players).find((p) => p.teamID === event.teams.home.teamID);
  const row = td.anytime.find((p) => p.id === miami?.playerID);
  if (row) assert.equal(row.team, 'home');
});

test('college: player props are on for college football, with the football prop kinds', () => {
  assert.ok(PROP_SPORTS.has(NCAAF));
  assert.ok(propTypesFor(NCAAF).some((t) => t.key === 'anytime'));
  assert.ok(!propTypesFor(NCAAF).some((t) => t.key === 'points'));
});

test('college: the event lookup keeps the sport, so school-name matching applies', () => {
  const src = fs.readFileSync(new URL('../netlify/lib/sgo.mjs', import.meta.url), 'utf8');
  const slot = src.slice(src.indexOf('export async function findSgoEvent'), src.indexOf('export async function findSgoEvent') + 900);
  assert.match(slot, /select\('id, sport_key, home_team/);
});

test('college: positions match on last name + first initial within the team ("Giovanni" vs "Gio")', async () => {
  const { withMatchup } = await import('../netlify/lib/espn.mjs');
  const away = { athletes: [{ position: 'offense', items: [{ fullName: 'Gio Lopez', position: { abbreviation: 'QB' } }, { fullName: 'Deuce Lawrence', position: { abbreviation: 'RB' } }] }] };
  const home = { athletes: [{ position: 'offense', items: [{ fullName: 'Mark Fletcher Jr.', position: { abbreviation: 'RB' } }, { fullName: 'Jake Lopez', position: { abbreviation: 'TE' } }] }] };
  const props = { anytime: [
    { id: 1, name: 'Giovanni Lopez', team: 'away', price: 200 },
    { id: 2, name: 'Mark Fletcher', team: 'home', price: -185 },
    { id: 3, name: 'Gary Lopez', team: 'home', price: 900 }, // home has a J. Lopez, not a G. Lopez
  ], first: [] };
  const out = withMatchup(props, {}, [away, home]);
  assert.deepEqual(out.anytime.map((p) => p.pos || null), ['QB', 'RB', null]);
});

test('college: "Archibald Manning" props show and grade as ESPN\'s "Arch Manning"', async () => {
  const { withMatchup } = await import('../netlify/lib/espn.mjs');
  const { gradeStat, didNotPlay } = await import('../netlify/lib/grading.mjs');
  const away = { athletes: [{ position: 'offense', items: [{ fullName: 'Arch Manning', position: { abbreviation: 'QB' } }] }] };
  const out = withMatchup({ anytime: [], first: [], ou: { pass_yds: [{ id: 'A', name: 'Archibald Manning', team: 'away', line: 196.5 }] } }, {}, [away, null]);
  assert.equal(out.ou.pass_yds[0].name, 'Arch Manning');
  assert.equal(out.ou.pass_yds[0].pos, 'QB');
  // an older bet still labelled "Archibald Manning" grades against the box score's "Arch Manning"
  const box = [{ name: 'Arch Manning', team: 'Texas Longhorns', cat: 'passing', stats: { YDS: '143', TD: '1' } }, { name: 'Gunner Stockton', team: 'Georgia Bulldogs', cat: 'passing', stats: { YDS: '220' } }];
  assert.equal(didNotPlay({ players: box, injuries: {} }, 'Archibald Manning'), null);
  const g = gradeStat(box, 'player_pass_yds', 'Archibald Manning', 'over', 196.5);
  assert.equal(g.status, 'lost');
  assert.equal(g.value, 143);
  // two players who both fit "J. Smith": no guess, so it's a refund rather than a wrong grade
  const twoSmiths = [{ name: 'Jalen Smith', cat: 'receiving', stats: { YDS: '80' } }, { name: 'Jordan Smith', cat: 'receiving', stats: { YDS: '10' } }];
  assert.equal(gradeStat(twoSmiths, 'player_rec_yds', 'Jay Smith', 'over', 40.5).status, 'void');
});

test('grading: who played, when the box score only lists players with stats', async () => {
  const { participation, gradeStat, playMentions } = await import('../netlify/lib/grading.mjs');
  const players = [
    { name: 'Gunner Stockton', team: 'Georgia Bulldogs', cat: 'passing', stats: { YDS: '220' } },
    { name: 'Justin Williams', team: 'Georgia Bulldogs', cat: 'defensive', stats: { TOT: '6' } },
  ];
  const plays = [
    { text: '(9:12) Shotgun #2 G.Stockton pass incomplete short right to #84 L.Loftin (#5 J.Williams).' },
    { text: '(8:40) #2 G.Stockton pass short middle to #10 C.Brown for 7 yards (#21 T.Jones)' },
    { text: '(8:01) #7 D.Gatling PENALTY UGA False Start 5 yards' },
  ];
  const L = { players, plays, injuries: { cashjones: 'Out' } };
  assert.ok(playMentions(plays).has('loftin:l'));
  assert.ok(!playMentions(plays).has('jones:t'), 'tacklers in parentheses are not counted');
  assert.ok(playMentions(plays).has('gatling:d'), 'a name followed by a capitalized word still counts');
  // targeted but no catch: he played, so "no catches" wins and the over loses
  assert.deepEqual(participation(L, 'Luke Loftin'), { played: true });
  assert.equal(gradeStat(players, 'player_receptions', 'Luke Loftin', 'under', 0.5).status, 'won');
  assert.equal(gradeStat(players, 'player_rec_yds', 'Luke Loftin', 'over', 4.5).status, 'lost');
  // listed Out: refund
  assert.ok(participation(L, 'Cash Jones').out);
  // no trace at all: the host decides (he may have sat, or never touched the ball)
  assert.ok(participation(L, 'Pat Nobody').unknown);
  // a missing "Jordan Williams" never borrows LB Justin Williams' row or his tackle mentions
  assert.ok(participation(L, 'Jordan Williams').unknown);
});
