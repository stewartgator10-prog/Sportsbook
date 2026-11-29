// Auto Quick Calls against the real Bears @ Lions play-by-play (Nov 26).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readLive, writeCall, settle, driveOutcome, projectLine } from '../netlify/lib/calls.mjs';

const json = JSON.parse(fs.readFileSync(new URL('./fixtures/espn-nfl-live-chi-det.json', import.meta.url)));
const L = readLive(json);
const opts = (labels) => labels.map((label, i) => ({ key: 'abcd'[i], label }));

test('reads teams, stats, plays and drives', () => {
  assert.equal(L.home, 'Detroit Lions');
  assert.equal(L.away, 'Chicago Bears');
  assert.equal(L.completed, true);
  assert.equal(L.teamStats['Chicago Bears'].firstDowns, '27');
  assert.ok(L.plays.length > 100);
  assert.ok(L.drives.length > 20);
  assert.ok(L.players.some((p) => p.name === 'Jahmyr Gibbs' && p.cat === 'rushing'));
});

test('snap call settles on the first run/pass ESPN logs after the call closed', () => {
  const real = L.plays.filter((p) => /^(rush|pass reception|pass incompletion)$/i.test(p.type?.text) && p.wallclock);
  const target = real[10];
  const prev = L.plays[L.plays.indexOf(target) - 1];
  const call = { options: opts(['Run', 'Pass']), closes_at: new Date(new Date(target.wallclock).getTime() - 500).toISOString() };
  const key = { resolver: { type: 'snap', after_seq: prev.sequenceNumber } };
  const want = /rush/i.test(target.type.text) ? 0 : 1;
  assert.equal(settle(call, key, L), want);
});

test('snap call waits while only the mid-window play exists', () => {
  const lastReal = [...L.plays].reverse().find((p) => /^(rush|pass reception|pass incompletion)$/i.test(p.type?.text) && p.wallclock);
  const live = { ...L, completed: false, inBreak: false, plays: L.plays.slice(0, L.plays.indexOf(lastReal) + 1) };
  const call = { options: opts(['Run', 'Pass']), closes_at: new Date(new Date(lastReal.wallclock).getTime() + 30000).toISOString() };
  const key = { resolver: { type: 'snap', after_seq: live.plays[live.plays.length - 2].sequenceNumber } };
  assert.equal(settle(call, key, live), null);
});

test('drive call settles from the logged drive result', () => {
  const td = L.drives.find((d) => driveOutcome(d) === 'Touchdown');
  const first = td.plays.find((p) => p.wallclock);
  const call = { options: opts(['Touchdown', 'Field goal', 'Punt', 'Something else']), closes_at: first.wallclock };
  assert.equal(settle(call, { resolver: { type: 'drive', drive_id: td.id } }, L), 0);
  assert.equal(driveOutcome({ displayResult: 'Missed FG' }), 'Something else');
  assert.equal(driveOutcome({ displayResult: 'Punt' }), 'Punt');
});

test('stat lines settle from the final box score', () => {
  const call = { options: opts(['Over', 'Under']) };
  assert.equal(settle(call, { resolver: { type: 'team_stat', team: 'Chicago Bears', stat: 'firstDowns', line: 20.5 } }, L), 0);
  assert.equal(settle(call, { resolver: { type: 'team_stat', team: 'Chicago Bears', stat: 'firstDowns', line: 30.5 } }, L), 1);
  const more = { options: opts(["D'Andre Swift", 'Rome Odunze']) };
  const sw = L.players.find((p) => p.name === "D'Andre Swift" && p.cat === 'receiving').stats.YDS;
  const od = L.players.find((p) => p.name === 'Rome Odunze' && p.cat === 'receiving').stats.YDS;
  assert.equal(settle(more, { resolver: { type: 'more', cat: 'receiving', label: 'YDS', a: "D'Andre Swift", b: 'Rome Odunze' } }, L), Number(sw) > Number(od) ? 0 : 1);
  assert.equal(settle({ options: opts(['Over', 'Under']) }, { resolver: { type: 'team_stat', team: 'Chicago Bears', stat: 'firstDowns', line: 20.5 } }, { ...L, completed: false }), null);
});

test('writes valid calls mid-game, with recap answers that match the data', () => {
  const live = { ...L, state: 'in', completed: false, period: 2, elapsed: 25, inBreak: false, currentDrive: L.drives[10] };
  const kinds = new Set();
  for (let i = 0; i < 200; i++) {
    const c = writeCall(live, {});
    assert.ok(c, 'a call');
    kinds.add(c.kind);
    assert.ok(c.options.length >= 2 && c.options.length <= 4);
    assert.ok(c.question.length <= 140);
    if (c.kind === 'recap') assert.ok(Number(c.answer) >= 0 && Number(c.answer) < c.options.length);
    if (c.question === 'Who scored the most recent touchdown?') assert.equal(c.options[Number(c.answer)], 'Rome Odunze'); // 6-yd catch with 0:03 left
  }
  assert.deepEqual([...kinds].sort(), ['drive', 'recap', 'snap', 'stat']);
});

// A game in progress: ESPN lists the open drive under `previous` too, with no result yet.
test('an open drive is not treated as finished, and plays are not doubled', () => {
  const raw = JSON.parse(fs.readFileSync(new URL('./fixtures/espn-nfl-live.json', import.meta.url)));
  const live = readLive(raw);
  const cur = raw.drives.current;
  assert.ok(raw.drives.previous.some((d) => d.id === cur.id), 'fixture has the open drive in previous');
  assert.equal(live.currentDrive?.id, cur.id);
  assert.ok(!live.drives.some((d) => d.id === cur.id));
  const ids = live.plays.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
  const call = { options: opts(['Touchdown', 'Field goal', 'Punt', 'Something else']), closes_at: new Date(Date.now() - 60_000).toISOString() };
  assert.equal(settle(call, { resolver: { type: 'drive', drive_id: cur.id } }, live), null);
});

test('stat lines lean on typical totals early, on real pace late', () => {
  // 128 yards in 14 minutes is a 549-yard pace; the line should stay believable
  const early = projectLine(128, 14, 330);
  assert.ok(early > 330 && early < 480, `early line ${early}`);
  // late in the game the line tracks what they've actually done
  const late = projectLine(300, 45, 330);
  assert.ok(late > 380 && late < 410, `late line ${late}`);
  assert.equal(projectLine(10, 30, 20) % 1, 0.5); // always a half point, no pushes
});

test('recap and stat calls skip questions the game already had', () => {
  const L = readLive(JSON.parse(fs.readFileSync(new URL('./fixtures/espn-nfl-live.json', import.meta.url))));
  assert.equal(L.state, 'in');
  const all = new Set();
  for (let i = 0; i < 200; i++) {
    const c = writeCall(L, { sport_key: 'americanfootball_nfl' });
    if (c && (c.kind === 'recap' || c.kind === 'stat')) all.add(c.question);
  }
  assert.ok(all.size > 1);
  for (let i = 0; i < 100; i++) {
    const c = writeCall(L, { sport_key: 'americanfootball_nfl' }, all);
    assert.ok(!c || !all.has(c.question), `repeated: ${c?.question}`);
  }
});
