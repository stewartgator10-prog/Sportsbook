import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readLive } from '../netlify/lib/calls.mjs';
import { matchTdLegs, samePerson, tdScores, quarter } from '../netlify/lib/tdwatch.mjs';
import { describeHit, describeBust, fallbackTrash } from '../netlify/lib/bots.mjs';

const L = readLive(JSON.parse(fs.readFileSync(new URL('./fixtures/espn-nfl-live.json', import.meta.url))));
const TD_AT = Date.parse('2026-11-29T18:15:41Z');

test('td watch: touchdowns come back with names, wall-clock time and game time', () => {
  const s = tdScores(L);
  assert.equal(s.length, 1);
  assert.equal(s[0].name, 'Joe Burrow');
  assert.equal(s[0].at, '2026-11-29T18:15:41Z');
  assert.equal(s[0].first, true);
  assert.equal(quarter(s[0]), 'Q1 9:04');
  assert.ok(samePerson('Chris Godwin Jr.', 'Chris Godwin'));
  assert.ok(!samePerson('Jalen McMillan', 'Tetairoa McMillan'));
});

test('td watch: matches open TD picks, busts First TD picks on anyone else, ignores stale or later bets', () => {
  const scores = tdScores(L);
  const before = '2026-11-29T18:00:00Z';
  const legs = [
    { id: 'a', market: 'player_td', label: 'Joe Burrow anytime TD', betAt: before },
    { id: 'b', market: 'player_td', label: 'Joe Burrow anytime TD', betAt: '2026-11-29T18:20:00Z' }, // bet after the TD
    { id: 'c', market: 'player_first_td', label: 'Joe Burrow first TD', betAt: before },
    { id: 'd', market: 'player_first_td', label: "Ja'Marr Chase first TD", betAt: before },
    { id: 'e', market: 'player_td', label: "Ja'Marr Chase anytime TD", betAt: before },
  ];
  const m = matchTdLegs(legs, scores, TD_AT + 60_000);
  assert.deepEqual(m.hits.map((h) => h.leg.id), ['a', 'c']);
  assert.deepEqual(m.busted.map((h) => h.leg.id), ['d']);
  const late = matchTdLegs(legs, scores, TD_AT + 25 * 60_000); // too long ago to react to
  assert.equal(late.hits.length + late.busted.length, 0);
});

test('td watch: live hits and busts read right in the prompt and the fallback', () => {
  const h = { live: { when: 'Q1 9:04, Joe Burrow 5 Yd Rush' }, label: 'Joe Burrow anytime TD', owner: 'Dana', ownerIsBot: false, stake: 40, payout: 0, ticketStatus: 'pending', legs: 3, pendingLegs: 3, faders: [] };
  assert.match(describeHit(h), /^- TOUCHDOWN, LIVE \(Q1 9:04, Joe Burrow 5 Yd Rush\): Joe Burrow anytime TD\. Held by Dana: 3-leg parlay, this leg is in, 2 more legs to go/);
  assert.match(describeHit({ ...h, legs: 1, pendingLegs: 1 }), /single for 40, as good as cashed \(pays after the final\)/);
  const bust = { nickname: 'Stew', is_bot: false, label: "Ja'Marr Chase first TD", scorer: 'Joe Burrow' };
  assert.equal(describeBust(bust), "- BUSTED: Stew's Ja'Marr Chase first TD is dead. Joe Burrow scored the first TD.");
  const bots = [{ nickname: 'Fade Fiona' }];
  assert.match(fallbackTrash({ bots, hits: [h] })[0].message, /Joe Burrow scores\. Dana, don't spend it yet/);
  assert.match(fallbackTrash({ bots, hits: [], busts: [bust] })[0].message, /Stew, rip that First TD ticket/);
});
