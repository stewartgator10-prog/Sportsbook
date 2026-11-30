// Live betting: the "line moved" check and live TD scorer filtering.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readLive } from '../netlify/lib/calls.mjs';
import { lineMover, moverReason, liveTdProps } from '../netlify/lib/live.mjs';

const L = readLive(JSON.parse(fs.readFileSync(new URL('./fixtures/espn-nfl-live.json', import.meta.url))));
const td = L.plays.find((p) => p.scoringPlay);
const at = (ms) => new Date(new Date(td.wallclock).getTime() + ms).toISOString();

test('a touchdown between the odds and the bet moves the line', () => {
  const p = lineMover(L.plays, at(-60_000), at(20_000));
  assert.equal(p?.id, td.id);
  assert.equal(moverReason(p), 'a rushing touchdown');
});

test('odds priced after the touchdown are fine', () => {
  assert.equal(lineMover(L.plays, at(10_000), at(40_000)), null);
});

test('a bet placed before the touchdown is fine', () => {
  assert.equal(lineMover(L.plays, at(-90_000), at(-20_000)), null);
});

const sgo = JSON.parse(fs.readFileSync(new URL('./fixtures/sgo-nfl-bal-hou.json', import.meta.url)));
const event = sgo.data?.[0] || sgo;
const game = { home_team: 'Houston Texans', away_team: 'Baltimore Ravens' };

test('live TD props drop players who already scored; First TD closes after any TD', () => {
  const before = liveTdProps(event, game, { scoring: [] });
  assert.ok(before.anytime.some((p) => p.name === 'Derrick Henry'));
  assert.ok(before.first.length > 0);
  const after = liveTdProps(event, game, { scoring: [{ type: 'Rushing Touchdown', text: 'Derrick Henry 3 Yd Rush (Tyler Loop Kick)' }] });
  assert.ok(!after.anytime.some((p) => p.name === 'Derrick Henry'));
  assert.ok(after.anytime.some((p) => p.name === 'Nico Collins'));
  assert.equal(after.first.length, 0);
  // a field goal doesn't close First TD
  const fg = liveTdProps(event, game, { scoring: [{ type: 'Field Goal', text: 'Tyler Loop 40 Yd Field Goal' }] });
  assert.ok(fg.first.length > 0);
});

test('live: a 20+ yard gain voids a live leg priced before it; kicks and short gains do not', async () => {
  const { lineMover, moverReason } = await import('../netlify/lib/live.mjs');
  const at = (s) => `2026-11-30T20:00:${String(s).padStart(2, '0')}Z`;
  const plays = [
    { wallclock: at(10), type: { text: 'Kickoff' }, statYardage: 40 },
    { wallclock: at(20), type: { text: 'Rush' }, statYardage: 7 },
    { wallclock: at(30), type: { text: 'Pass Reception' }, statYardage: 38 },
  ];
  assert.equal(lineMover(plays.slice(0, 2), at(0), at(25)), null);
  const m = lineMover(plays, at(0), at(40));
  assert.equal(m.statYardage, 38);
  assert.equal(moverReason(m), 'a 38-yard gain');
  assert.equal(lineMover([{ wallclock: at(30), type: { text: 'Penalty' }, statYardage: 10, isPenalty: true }], at(0), at(40)), null);
  const pi = lineMover([{ wallclock: at(30), type: { text: 'Pass Interference' }, statYardage: 40, isPenalty: true }], at(0), at(40));
  assert.equal(moverReason(pi), 'a 40-yard penalty');
  const fg = lineMover([{ wallclock: at(30), type: { text: 'Field Goal Missed' }, statYardage: 0 }], at(0), at(40));
  assert.equal(moverReason(fg), 'a field goal missed');
  assert.ok(lineMover([{ wallclock: at(30), type: { text: 'Turnover on Downs' }, statYardage: 1 }], at(0), at(40)));
});

test('live: long kick and punt returns void a live leg priced before them; routine runbacks do not', async () => {
  const { lineMover, moverReason } = await import('../netlify/lib/live.mjs');
  const at = (s) => `2026-11-30T20:00:${String(s).padStart(2, '0')}Z`;
  const kick = (yds) => ({ wallclock: at(30), type: { text: 'Kickoff' }, statYardage: yds, text: `C.Smyth kicks 63 yards from NO 35 to CIN 2. D.Meyers to CIN ${yds + 2} for ${yds} yards (C.Rumph).` });
  assert.equal(lineMover([kick(26)], at(0), at(40)), null);
  assert.equal(moverReason(lineMover([kick(55)], at(0), at(40))), 'a 55-yard kick return');
  const punt = { wallclock: at(30), type: { text: 'Punt' }, statYardage: 45, text: 'J.Hekker punts 45 yards to TB 20, Center-J.Jansen. T.Johnson to TB 44 for 24 yards (J.Bech).' };
  assert.equal(moverReason(lineMover([punt], at(0), at(40))), 'a 24-yard punt return');
  const fairCatch = { wallclock: at(30), type: { text: 'Punt' }, statYardage: 50, text: 'J.Hekker punts 50 yards to TB 10, fair catch by T.Johnson.' };
  assert.equal(lineMover([fairCatch], at(0), at(40)), null);
});

test('NBA live: a leg is voided on a 4+ point margin swing or 6+ points scored, not on a lone basket', async () => {
  const { lineMover, moverReason } = await import('../netlify/lib/live.mjs');
  const at = (s) => `2026-11-30T20:00:${String(s).padStart(2, '0')}Z`;
  const plays = [
    { wallclock: at(5), awayScore: 50, homeScore: 48 },
    { wallclock: at(20), awayScore: 52, homeScore: 48 }, // one basket
    { wallclock: at(35), awayScore: 55, homeScore: 48 }, // a three: 7-0 burst since the price
  ];
  assert.equal(lineMover(plays.slice(0, 2), at(10), at(25), 'basketball_nba'), null);
  const m = lineMover(plays, at(10), at(40), 'basketball_nba');
  assert.equal(m.swing.margin, 5);
  assert.equal(moverReason(m), 'a 5-point burst (50-48 → 55-48)');
  // the football rule still applies to football
  assert.equal(lineMover(plays, at(10), at(40), 'americanfootball_nfl'), null);
});

test('NBA live crunch time: in the last 5 minutes of the 4th, a lone three voids the leg', async () => {
  const { lineMover } = await import('../netlify/lib/live.mjs');
  const at = (s) => `2026-11-30T23:00:${String(s).padStart(2, '0')}Z`;
  const play = (s, away, home, period, clock) => ({ wallclock: at(s), awayScore: away, homeScore: home, period: { number: period }, clock: { displayValue: clock } });
  const late = [play(5, 100, 100, 4, '0:52'), play(30, 103, 100, 4, '0:40')];
  assert.ok(lineMover(late, at(10), at(35), 'basketball_nba')); // the three in crunch time voids it
  const early = [play(5, 40, 40, 2, '6:10'), play(30, 43, 40, 2, '5:55')];
  assert.equal(lineMover(early, at(10), at(35), 'basketball_nba'), null); // the same three in the 2nd doesn't
  const ot = [play(5, 110, 110, 5, '3:00'), play(30, 111, 110, 5, '2:40')];
  assert.ok(lineMover(ot, at(10), at(35), 'basketball_nba')); // even a free throw in overtime
});
