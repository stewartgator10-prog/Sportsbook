import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readLive } from '../netlify/lib/calls.mjs';
import { liveGrades, samePerson, scoringPlays } from '../netlify/lib/livesettle.mjs';
import { describeBust, describeHit, fallbackTrash } from '../netlify/lib/bots.mjs';

const real = readLive(JSON.parse(fs.readFileSync(new URL('./fixtures/espn-nfl-live.json', import.meta.url))));

// A small game: scoring plays (ESPN's summary) plus the plays around them, in order.
function game(scores, { lastPlay = '2026-11-29T21:00:00Z' } = {}) {
  const plays = scores.map((s, i) => ({ id: `p${i}`, wallclock: s.at }));
  if (lastPlay) plays.push({ id: 'later', wallclock: lastPlay });
  return { plays, scoring: scores.map((s, i) => ({ id: `p${i}`, type: s.type || 'touchdown', text: s.text, period: s.period || 1, clock: '5:00', away: s.away, home: s.home })) };
}
const leg = (id, market, label, extra = {}) => ({ id, market, label, selection: extra.selection || id, point: extra.point ?? null });

test('live settle: the real ESPN feed reads as one confirmed Joe Burrow rushing TD', () => {
  const s = scoringPlays(real);
  assert.equal(s.length, 1);
  assert.equal(s[0].scorer, 'Joe Burrow');
  assert.equal(s[0].td, true);
  assert.equal(s[0].confirmed, true);
  const g = liveGrades([leg('a', 'player_td', 'Joe Burrow anytime TD'), leg('b', 'player_first_td', "Ja'Marr Chase first TD")], real);
  assert.deepEqual(g.map((x) => [x.id, x.status]), [['a', 'won'], ['b', 'lost']]);
  assert.match(g[0].reason, /^Scored: Joe Burrow 5 Yd Rush .*Q1 9:04/);
});

test('live settle: TD props, first TD, passing TDs and totals', () => {
  const L = game([
    { text: 'Jerry Jeudy 4 Yd pass from Deshaun Watson (Andre Szmyt Kick)', at: '2026-11-29T20:00:00Z', away: 0, home: 7 },
    { text: 'Daniel Carlson 45 Yd Field Goal', type: 'field-goal', at: '2026-11-29T20:20:00Z', away: 3, home: 7 },
    { text: 'Michael Mayer 22 Yd pass from Fernando Mendoza (Daniel Carlson Kick)', at: '2026-11-29T20:40:00Z', away: 10, home: 7 },
    { text: 'Harold Fannin Jr. 9 Yd pass from Deshaun Watson (Andre Szmyt Kick)', at: '2026-11-29T20:50:00Z', away: 10, home: 14 },
  ]);
  const legs = [
    leg('td1', 'player_td', 'Michael Mayer anytime TD'),
    leg('td2', 'player_td', 'Harold Fannin anytime TD'), // ESPN says "Harold Fannin Jr."
    leg('td3', 'player_td', 'Ashton Jeanty anytime TD'), // hasn't scored: stays open
    leg('f1', 'player_first_td', 'Jerry Jeudy first TD'),
    leg('f2', 'player_first_td', 'Quinshon Judkins first TD'),
    leg('pt1', 'player_pass_tds', 'Deshaun Watson Over 1.5 passing TDs', { selection: 'W|over', point: 1.5 }),
    leg('pt2', 'player_pass_tds', 'Deshaun Watson Under 1.5 passing TDs', { selection: 'W|under', point: 1.5 }),
    leg('pt3', 'player_pass_tds', 'Fernando Mendoza Over 1.5 passing TDs', { selection: 'M|over', point: 1.5 }), // 1 so far
    leg('t1', 'totals', 'Over 23.5', { selection: 'Over', point: 23.5 }),
    leg('t2', 'totals', 'Under 23.5', { selection: 'Under', point: 23.5 }),
    leg('t3', 'totals', 'Over 30.5', { selection: 'Over', point: 30.5 }), // 24 so far
  ];
  const g = Object.fromEntries(liveGrades(legs, L).map((x) => [x.id, x.status]));
  assert.deepEqual(g, { td1: 'won', td2: 'won', f1: 'won', f2: 'lost', pt1: 'won', pt2: 'lost', t1: 'won', t2: 'lost' });
});

test('live settle: a score waits until ESPN logs the next play (replay reviews)', () => {
  const L = game([{ text: 'Ashton Jeanty 12 Yd Rush (Daniel Carlson Kick)', at: '2026-11-29T20:00:00Z', away: 7, home: 0 }], { lastPlay: null });
  const legs = [leg('a', 'player_td', 'Ashton Jeanty anytime TD'), leg('f', 'player_first_td', 'Ashton Jeanty first TD'), leg('t', 'totals', 'Over 6.5', { selection: 'Over', point: 6.5 })];
  assert.deepEqual(liveGrades(legs, L), []);
  const later = game([{ text: 'Ashton Jeanty 12 Yd Rush (Daniel Carlson Kick)', at: '2026-11-29T20:00:00Z', away: 7, home: 0 }], { lastPlay: '2026-11-29T20:01:10Z' });
  assert.equal(liveGrades(legs, later).length, 3);
  assert.ok(samePerson('Chris Godwin Jr.', 'Chris Godwin'));
  assert.ok(!samePerson('Jalen McMillan', 'Tetairoa McMillan'));
});

test('live settle: live hits and busted First TD picks read right for the bots', () => {
  const h = { live: { when: 'Scored: Jerry Jeudy 4 Yd pass from Deshaun Watson, Q2 0:04' }, label: 'Jerry Jeudy anytime TD', owner: 'Dana', ownerIsBot: false, stake: 40, payout: 0, ticketStatus: 'pending', legs: 3, pendingLegs: 2, faders: [] };
  assert.match(describeHit(h), /^- LIVE HIT \(Scored: Jerry Jeudy 4 Yd pass from Deshaun Watson, Q2 0:04\): Jerry Jeudy anytime TD\. Held by Dana: 3-leg parlay, still alive with 2 legs to go; nobody faded it/);
  assert.match(describeHit({ ...h, legs: 1, pendingLegs: 0, ticketStatus: 'won', payout: 120 }), /LIVE HIT .* single, cashed 120 Bucks on a 40 stake/);
  const bust = { nickname: 'Stew', is_bot: false, label: 'Harold Fannin Jr. first TD', scorer: 'Jerry Jeudy' };
  assert.equal(describeBust(bust), "- BUSTED: Stew's Harold Fannin Jr. first TD is dead. Jerry Jeudy scored the first TD.");
  assert.match(fallbackTrash({ bots: [{ nickname: 'Fade Fiona' }], hits: [h] })[0].message, /Jerry Jeudy anytime TD just hit\. Enjoy it while it lasts, Dana/);
  assert.match(fallbackTrash({ bots: [{ nickname: 'Fade Fiona' }], hits: [], busts: [bust] })[0].message, /Stew, rip that First TD ticket/);
});

test('live settle: a live hit takes over the TV overlay, a live miss does not', async () => {
  const { toHighlight } = await import('../src/hooks/useHighlights.js');
  const hit = { id: 9, kind: 'ai_graded', message: '📡 Chuba Hubbard anytime TD: hit. Scored: …', payload: { live: true, status: 'won', label: 'Chuba Hubbard anytime TD', holders: ['Stew', 'Dana'], holder_ids: ['a', 'b'] } };
  assert.deepEqual(toHighlight(hit), { id: 9, kind: 'livehit', emoji: '🎯', from: null, text: 'LIVE: Chuba Hubbard anytime TD hits for Stew, Dana!' });
  assert.equal(toHighlight({ ...hit, payload: { ...hit.payload, holders: ['Dana'], holder_ids: ['b'] } }).from, 'b');
  assert.equal(toHighlight({ ...hit, payload: { ...hit.payload, status: 'lost' } }), null);
  assert.equal(toHighlight({ ...hit, payload: { status: 'won' } }), null); // a post-game grade isn't a live moment
});
