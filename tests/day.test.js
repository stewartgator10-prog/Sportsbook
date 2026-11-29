import { test } from 'node:test';
import assert from 'node:assert/strict';
import { todayBounds, onSlate } from '../src/lib/day.js';

test('today runs local midnight to the next local midnight', () => {
  const { from, until } = todayBounds(new Date('2026-11-29T15:30:00'));
  assert.equal(new Date(from).getHours(), 0);
  assert.equal(new Date(from).getDate(), 29);
  assert.equal(new Date(until).getDate(), 30);
  assert.equal(new Date(until).getHours(), 0);
});

test('only games starting inside the room’s day are on the slate', () => {
  const room = { games_from: '2026-11-29T05:00:00Z', games_until: '2026-11-30T05:00:00Z' };
  assert.equal(onSlate(room, { commence_time: '2026-11-29T18:00:00Z' }), true);
  assert.equal(onSlate(room, { commence_time: '2026-11-30T01:20:00Z' }), true); // Sunday night game, ET
  assert.equal(onSlate(room, { commence_time: '2026-11-30T18:00:00Z' }), false);
  assert.equal(onSlate({}, { commence_time: '2030-01-01T00:00:00Z' }), true); // no game day: everything
});
