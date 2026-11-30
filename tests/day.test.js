import { test } from 'node:test';
import assert from 'node:assert/strict';
import { todayBounds, onSlate } from '../src/lib/day.js';

test('on a device in the Americas, today runs local midnight to the next local midnight', () => {
  const { from, until } = todayBounds(new Date('2026-11-29T15:30:00'), 300);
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

test('today on a device outside the Americas is the US Eastern day', async () => {
  const { todayBounds } = await import('../src/lib/day.js');
  // 18:30 UTC on Mon Nov 30 = 1:30 PM ET: the ET day runs 05:00Z Nov 30 → 05:00Z Dec 1 (MNF at 01:15Z is in it)
  assert.deepEqual(todayBounds(new Date('2026-11-30T18:30:00Z'), 0), { from: '2026-11-30T05:00:00.000Z', until: '2026-12-01T05:00:00.000Z' });
  // 03:00 UTC Dec 1 is still Monday night in ET
  assert.deepEqual(todayBounds(new Date('2026-12-01T03:00:00Z'), -60), { from: '2026-11-30T05:00:00.000Z', until: '2026-12-01T05:00:00.000Z' });
  // summer (EDT, UTC-4)
  assert.deepEqual(todayBounds(new Date('2026-07-04T12:00:00Z'), 0), { from: '2026-07-04T04:00:00.000Z', until: '2026-07-05T04:00:00.000Z' });
});
