import test from 'node:test';
import assert from 'node:assert/strict';
import { SLICES, alertsDue, backOn, dayWeight, decide, etDay, isTopUp, nextReset, todayFraction } from '../netlify/lib/meter.mjs';
import { paidSettleDue, stillGoingFree } from '../netlify/lib/grading.mjs';

// Sunday Dec 13, 2026, 6pm ET
const SUN = Date.parse('2026-12-13T23:00:00Z');
// Tuesday Dec 15, 2026, noon ET
const TUE = Date.parse('2026-12-15T17:00:00Z');

test('game days weigh more', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(dayWeight), [2, 1.5, 1, 1, 1.5, 2, 2]);
});

test('the period ends on the reset day', () => {
  assert.equal(nextReset(SUN, 1), '2027-01-01');
  assert.equal(nextReset(SUN, 20), '2026-12-20');
  assert.equal(nextReset(SUN, 13), '2027-01-13'); // the reset day itself starts the new period
  assert.equal(nextReset(Date.parse('2026-12-31T23:00:00Z'), 1), '2027-01-01');
});

test("today's share of what's left: a Sunday gets twice a Tuesday", () => {
  const sun = todayFraction(SUN, 20); // Sun..Sat: 2+1.5+1+1+1.5+2+2 = 11
  assert.ok(Math.abs(sun - 2 / 11) < 1e-9);
  const tue = todayFraction(TUE, 20); // Tue..Sat: 1+1+1.5+2+2 = 7.5
  assert.ok(Math.abs(tue - 1 / 7.5) < 1e-9);
  // last day of the period: everything left
  assert.equal(todayFraction(Date.parse('2026-12-19T17:00:00Z'), 20), 1);
});

const row = (o) => ({ remaining: 1000, plan_total: 20000, day: '2026-12-13', day_start_remaining: 1100, day_spent: 0, ...o });

test('pacing: each kind of work has its own slice of the day', () => {
  const opts = { provider: 'odds_api', cost: 3, now: SUN, resetDay: 20 };
  // reserve = max(30, 5% of 20000) = 1000 → nothing to pace with, but settle has the reserve
  assert.equal(decide(row(), { ...opts, priority: 'lines' }).ok, false);
  assert.equal(decide(row(), { ...opts, priority: 'settle' }).ok, true);
  // a 500 plan: reserve 30, today's allowance (1100-30) * 2/11
  const small = row({ plan_total: 500 });
  const allowance = 1070 * (2 / 11);
  const cap = (p) => decide(small, { ...opts, priority: p }).cap;
  assert.equal(cap('live'), Math.floor(allowance * SLICES.live));
  assert.equal(cap('props'), Math.floor(allowance * SLICES.props));
  assert.equal(cap('lines'), Math.floor(allowance * SLICES.lines));
  assert.equal(cap('settle'), Math.floor(allowance * SLICES.settle) + 30);
  // lines used up their slice: lines stop, live's slice is untouched
  const linesDone = row({ plan_total: 500, day_by: { lines: cap('lines') } });
  assert.equal(decide(linesDone, { ...opts, priority: 'lines' }).ok, false);
  assert.equal(decide(linesDone, { ...opts, priority: 'live' }).ok, true);
  // yesterday's spending doesn't count today
  assert.equal(decide(row({ plan_total: 500, day: '2026-12-12', day_by: { lines: 999 } }), { ...opts, priority: 'lines' }).ok, true);
});

test('settling bets: its slice plus the reserve, then it waits too', () => {
  const opts = { provider: 'odds_api', cost: 1, now: SUN, resetDay: 20, priority: 'settle' };
  const r = row({ plan_total: 500, remaining: 40, day_start_remaining: 40 });
  // allowance (40-30)*2/11 → slice 0, + reserve 30
  assert.equal(decide({ ...r, day_by: { settle: 29 } }, opts).ok, true);
  assert.equal(decide({ ...r, day_by: { settle: 30 } }, opts).ok, false);
});

test('a top-up is read from the provider, not from our estimates', () => {
  const r = { remaining: 100, plan_total: 2500, provider_used: 2400 };
  assert.equal(isTopUp(r, { remaining: 140, used: 2360 }), true); // its used count went down: reset
  assert.equal(isTopUp(r, { remaining: 102, used: 2398 }), false); // our estimate was just off
  assert.equal(isTopUp({ ...r, plan_total: 500 }, { remaining: 20000, used: 0 }), true); // bigger plan
  assert.equal(isTopUp({ remaining: 5 }, { remaining: 400, used: 100 }), false); // no earlier reading
});

test('paid settle attempts back off and stop', () => {
  const now = Date.parse('2026-12-13T23:00:00Z');
  const g = (o) => ({ commence_time: '2026-12-13T18:00:00Z', ...o });
  assert.equal(paidSettleDue(g({}), now), true);
  assert.equal(paidSettleDue(g({ settle_attempts: 2, settle_next_at: new Date(now + 60_000).toISOString() }), now), false);
  assert.equal(paidSettleDue(g({ settle_attempts: 2, settle_next_at: new Date(now - 60_000).toISOString() }), now), true);
  assert.equal(paidSettleDue(g({ settle_attempts: 6 }), now), false); // gave up
  assert.equal(paidSettleDue(g({ commence_time: '2026-12-10T17:00:00Z' }), now), false); // 3+ days old
});

test('out of credits: everything stops, settle included, until the provider says otherwise', () => {
  const opts = { provider: 'odds_api', cost: 1, now: SUN };
  assert.equal(decide(row({ remaining: 0 }), { ...opts, priority: 'settle' }).ok, false);
  const paused = row({ paused_until: new Date(SUN + 600_000).toISOString(), pause_reason: 'out of credits' });
  assert.deepEqual(decide(paused, { ...opts, priority: 'settle' }), { ok: false, reason: 'out of credits' });
  assert.equal(decide(row({ paused_until: new Date(SUN - 1).toISOString() }), { ...opts, priority: 'settle' }).ok, true);
  // no reading yet: a little, until the provider tells us
  assert.equal(decide({}, { ...opts, priority: 'lines' }).ok, true);
  assert.equal(decide({ day: '2026-12-13', day_by: { lines: 10 } }, { ...opts, priority: 'lines' }).ok, false);
});

test('SGO: reserve of 50 entities for settling', () => {
  const r = { remaining: 60, plan_total: 2500, day: '2026-12-13', day_start_remaining: 60, day_spent: 0 };
  const opts = { provider: 'sgo', now: SUN, resetDay: 1 };
  assert.equal(decide(r, { ...opts, priority: 'props', cost: 20 }).ok, false); // 60-20 < 125 reserve
  assert.equal(decide(r, { ...opts, priority: 'settle', cost: 1 }).ok, true);
});

test('alerts fire once per level per period', () => {
  const r = { plan_total: 1000, remaining: 200, alerts: {} };
  assert.deepEqual(alertsDue(r, '2027-01-01'), [75]);
  assert.deepEqual(alertsDue({ ...r, remaining: 50 }, '2027-01-01'), [75, 90]);
  assert.deepEqual(alertsDue({ ...r, remaining: 50, alerts: { 75: '2027-01-01' } }, '2027-01-01'), [90]);
  assert.deepEqual(alertsDue({ ...r, remaining: 50, alerts: { 75: '2026-12-01', 90: '2026-12-01' } }, '2027-01-01'), [75, 90]);
  assert.deepEqual(alertsDue({ remaining: 50 }, 'x'), []);
});

// ───────── the gate, against a fake usage table ─────────
import { BudgetError, canSpend, meteredFetch } from '../netlify/lib/meter.mjs';

function usageDb(rows) {
  const t = Object.fromEntries(rows.map((r) => [r.provider, { day_spent: 0, alerts: {}, ...r }]));
  const q = (filter = {}) => ({
    select: () => q(filter),
    eq: (k, v) => q({ ...filter, [k]: v }),
    maybeSingle: async () => ({ data: t[filter.provider] ? { ...t[filter.provider] } : null }),
    then: (r) => Promise.resolve({ data: Object.values(t) }).then(r),
  });
  return {
    t,
    from: () => ({
      ...q(),
      upsert: async () => ({}),
      update: (patch) => ({ eq: async (_k, v) => (Object.assign(t[v], patch), {}) }),
    }),
    rpc: async (_name, { p_provider, p_priority, p_cost, p_cap, p_today }) => {
      const r = t[p_provider];
      if (r.paused_until && new Date(r.paused_until) > new Date()) return { data: false };
      const by = r.day === p_today ? { ...(r.day_by || {}) } : {};
      if ((by[p_priority] || 0) + p_cost > p_cap) return { data: false };
      if (r.day !== p_today) Object.assign(r, { day_start_remaining: r.remaining, day_spent: 0 });
      by[p_priority] = (by[p_priority] || 0) + p_cost;
      Object.assign(r, { day: p_today, day_spent: (r.day === p_today ? r.day_spent : 0) + p_cost, day_by: by });
      return { data: true };
    },
  };
}
const fresh = new Date().toISOString();
const headers = (remaining, used) => ({ get: (h) => ({ 'x-requests-remaining': String(remaining), 'x-requests-used': String(used) })[h] ?? null });

test('gate: paused provider is never called', async (t) => {
  const db = usageDb([{ provider: 'odds_api', remaining: 0, plan_total: 500, checked_at: fresh, paused_until: new Date(Date.now() + 3600_000).toISOString(), pause_reason: 'out of credits' }]);
  let calls = 0;
  const real = globalThis.fetch;
  t.after(() => (globalThis.fetch = real));
  globalThis.fetch = async () => (calls++, { ok: true, headers: headers(0, 500) });
  await assert.rejects(meteredFetch('odds_api', 'settle', 1, 'https://x', undefined, { sb: db }), (e) => e instanceof BudgetError && /quota/.test(e.message));
  assert.equal(calls, 0);
  assert.equal(await canSpend('odds_api', 'live', 3, { sb: db }), false); // the board hides Go live
});

test('gate: records the balance, and pauses when the provider says out', async (t) => {
  const db = usageDb([{ provider: 'odds_api', remaining: 400, plan_total: 500, checked_at: fresh }]);
  const real = globalThis.fetch;
  t.after(() => (globalThis.fetch = real));
  globalThis.fetch = async () => ({ ok: true, headers: headers(397, 103), json: async () => [] });
  const res = await meteredFetch('odds_api', 'live', 3, 'https://x', undefined, { sb: db });
  assert.equal(res.ok, true);
  assert.equal(db.t.odds_api.remaining, 397);
  assert.equal(db.t.odds_api.plan_total, 500);
  assert.equal(db.t.odds_api.day_spent, 3);
  globalThis.fetch = async () => ({ ok: false, status: 401, headers: headers(0, 500), clone() { return { text: async () => '{"error_code":"OUT_OF_USAGE_CREDITS"}' }; } });
  await meteredFetch('odds_api', 'live', 3, 'https://x', undefined, { sb: db });
  assert.ok(new Date(db.t.odds_api.paused_until) > new Date());
  // a top-up shows up on the next free check: pause lifted, alerts cleared
  db.t.odds_api.paused_until = new Date(Date.now() - 1).toISOString();
  db.t.odds_api.alerts = { 75: 'x', 90: 'x' };
  globalThis.fetch = async (url) => ({ ok: true, headers: headers(20000, 0), json: async () => [] });
  const prevKey = process.env.ODDS_API_KEY;
  process.env.ODDS_API_KEY = 'test';
  t.after(() => (prevKey === undefined ? delete process.env.ODDS_API_KEY : (process.env.ODDS_API_KEY = prevKey)));
  await meteredFetch('odds_api', 'lines', 3, 'https://x', undefined, { sb: db });
  assert.equal(db.t.odds_api.paused_until, null);
  assert.deepEqual(db.t.odds_api.alerts, {});
  assert.equal(db.t.odds_api.remaining, 20000);
});

test('backOn: the reset date only when out, tomorrow when only today\'s share is used', () => {
  const now = Date.parse('2027-01-12T17:00:00Z'); // a Tuesday
  const today = etDay(now);
  const tomorrow = etDay(now + 86_400_000);
  const base = { plan_total: 5000, day: today, day_start_remaining: 3000, day_spent: 0, day_by: {} };
  // room left: available now
  assert.equal(backOn({ ...base, remaining: 3000 }, { provider: 'odds_api', priority: 'props', cost: 2, now }), null);
  // today's props share used: back tomorrow, not at the reset
  assert.equal(backOn({ ...base, remaining: 3000, day_by: { props: 1000 } }, { provider: 'odds_api', priority: 'props', cost: 2, now }), tomorrow);
  // out of credits: back at the reset
  assert.equal(backOn({ ...base, remaining: 0 }, { provider: 'odds_api', priority: 'props', cost: 2, now }), nextReset(now, 1));
  // down to the reserve: also the reset
  assert.equal(backOn({ ...base, remaining: 251 }, { provider: 'odds_api', priority: 'props', cost: 2, now }), nextReset(now, 1));
  // a 2-minute rate limit isn't worth a notice
  assert.equal(backOn({ ...base, remaining: 3000, paused_until: new Date(now + 60_000).toISOString(), pause_reason: 'rate limited' }, { provider: 'odds_api', priority: 'props', cost: 2, now }), null);
});

test('settle: "still going" re-checks are free until 4 hours past the expected end', () => {
  const start = Date.parse('2027-01-10T01:00:00Z');
  const fight = { sport_key: 'mma_mixed_martial_arts', commence_time: new Date(start).toISOString() };
  assert.equal(stillGoingFree(fight, start + 60 * 60_000), true);
  assert.equal(stillGoingFree(fight, start + 5 * 3600_000), false);
});
