// Usage guards for the paid odds feeds. Every paid call goes through meteredFetch(), which:
//   1. stops all calls while the provider says it's out (re-checked for free once an hour),
//   2. paces the month: today's share of what's left, weighted toward game days, minus a reserve,
//   3. lets the most important work spend first when credits are tight:
//        settle (grading bets) > live (in-game windows) > props > lines (pregame refresh),
//   4. records what the provider says is left, and emails at 75% and 90% used.
//
// The Odds API reports credits on every response (x-requests-remaining / -used), and has a free
// endpoint (/v4/sports) to check them. Sports Game Odds counts "entities" (events returned) per
// month and has a usage endpoint.
import { env, oddsKey, sgoKey } from './env.mjs';
import { adminClient } from './server.mjs';
import { sendUsageAlert } from './alerts.mjs';

export const PROVIDERS = {
  odds_api: { label: 'The Odds API', unit: 'credits', minReserve: 30, resetDayEnv: 'ODDS_API_RESET_DAY' },
  sgo: { label: 'Sports Game Odds', unit: 'entities', minReserve: 50, resetDayEnv: 'SGO_RESET_DAY' },
};
// share of today's allowance each kind of work may use (settle may also dip into the reserve)
export const PRIORITY_SHARE = { settle: Infinity, live: 1, props: 0.75, lines: 0.5 };
export const ALERT_LEVELS = [75, 90];
const PAUSE_MS = 60 * 60_000; // out of credits: check again (free) in an hour
const SGO_CHECK_MS = 15 * 60_000; // SGO usage endpoint: at most every 15 minutes

export class BudgetError extends Error {
  constructor(provider, reason) {
    super(`${PROVIDERS[provider]?.label || provider} usage quota guard: ${reason}`);
    this.provider = provider;
    this.reason = reason;
  }
}

// ───────────── pure pacing math (tested) ─────────────

// Day-of-week in New York: 0 = Sunday … 6 = Saturday
const etParts = (ms) => {
  const s = new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const [y, m, d] = s.split('-').map(Number);
  return { y, m, d, iso: s, dow: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
};
export const etDay = (ms = Date.now()) => etParts(ms).iso;
// Game days get more: Fri–Sun double, Mon and Thu (night games) one and a half.
export const dayWeight = (dow) => (dow === 0 || dow === 5 || dow === 6 ? 2 : dow === 1 || dow === 4 ? 1.5 : 1);

// The plan's next reset (a day of the month, 1–28), as an ET date string. Today counts as the
// old period until the reset day itself.
export function nextReset(now, resetDay = 1) {
  const { y, m, d } = etParts(now);
  const rd = Math.min(Math.max(Number(resetDay) || 1, 1), 28);
  const [ny, nm] = d < rd ? [y, m] : m === 12 ? [y + 1, 1] : [y, m + 1];
  return `${ny}-${String(nm).padStart(2, '0')}-${String(rd).padStart(2, '0')}`;
}

// Weights of today and every day left before the reset → today's fraction of what's left.
export function todayFraction(now, resetDay = 1) {
  const end = nextReset(now, resetDay);
  let total = 0;
  let today = 0;
  for (let i = 0; i < 62; i++) {
    const p = etParts(now + i * 86_400_000);
    if (p.iso >= end) break;
    const w = dayWeight(p.dow);
    if (i === 0) today = w;
    total += w;
  }
  return total ? today / total : 1;
}

// Can this call go ahead? → { ok, cap, reason }. `row` is the provider's bbc_api_usage row.
// cap = the most today's spending may reach for this priority (passed to bbc_api_take).
export function decide(row, { provider, priority, cost, now = Date.now(), resetDay = 1 }) {
  const cfg = PROVIDERS[provider];
  if (row?.paused_until && new Date(row.paused_until).getTime() > now) return { ok: false, reason: row.pause_reason || 'out of credits' };
  const remaining = row?.remaining;
  if (remaining == null) return { ok: true, cap: Number.MAX_SAFE_INTEGER, reason: 'no reading yet' };
  if (remaining < cost) return { ok: false, reason: 'out of credits' };
  const total = row.plan_total || remaining;
  const reserve = Math.max(cfg.minReserve, Math.ceil(total * 0.05));
  const today = etDay(now);
  const spentToday = row.day === today ? row.day_spent || 0 : 0;
  if (priority === 'settle') return { ok: true, cap: spentToday + remaining };
  if (remaining - cost < reserve) return { ok: false, reason: `holding the last ${reserve} ${cfg.unit} for settling bets` };
  const start = row.day === today && row.day_start_remaining != null ? row.day_start_remaining : remaining;
  const allowance = Math.max(0, start - reserve) * todayFraction(now, resetDay);
  const cap = Math.floor(allowance * (PRIORITY_SHARE[priority] ?? 0.5));
  if (spentToday + cost > cap) return { ok: false, reason: `today's ${priority} share is used (${spentToday}/${cap} ${cfg.unit})` };
  return { ok: true, cap };
}

// Percent of the plan used, and which alert levels that crosses.
export function alertsDue(row, period) {
  if (!row?.plan_total || row.remaining == null) return [];
  const pct = ((row.plan_total - row.remaining) / row.plan_total) * 100;
  return ALERT_LEVELS.filter((l) => pct >= l && row.alerts?.[l] !== period);
}

// ───────────── database side ─────────────

const resetDayOf = (provider) => Number(env(PROVIDERS[provider].resetDayEnv) || 1);
const periodOf = (provider, now = Date.now()) => nextReset(now, resetDayOf(provider));

async function loadRow(sb, provider) {
  const { data } = await sb.from('bbc_api_usage').select('*').eq('provider', provider).maybeSingle();
  if (data) return data;
  await sb.from('bbc_api_usage').upsert({ provider }, { onConflict: 'provider', ignoreDuplicates: true });
  return { provider, day_spent: 0, alerts: {} };
}

// What the provider says is left. A jump up means a reset or a top-up: clear the pause and the
// alerts, and start today's count from the new balance.
export async function recordReading(sb, provider, { remaining, used }) {
  if (remaining == null || Number.isNaN(remaining)) return;
  const row = await loadRow(sb, provider);
  const now = Date.now();
  const patch = { remaining, remaining_at: new Date(now).toISOString(), updated_at: new Date(now).toISOString() };
  if (used != null && !Number.isNaN(used)) patch.plan_total = remaining + used;
  const toppedUp = row.remaining != null && remaining > row.remaining + 20;
  if (toppedUp) Object.assign(patch, { paused_until: null, pause_reason: null, alerts: {}, day_start_remaining: remaining, day_spent: 0, day: etDay(now) });
  if (remaining <= 0) Object.assign(patch, { paused_until: new Date(now + PAUSE_MS).toISOString(), pause_reason: 'out of credits' });
  else if (row.paused_until && new Date(row.paused_until).getTime() > now && !toppedUp && row.pause_reason === 'out of credits') {
    Object.assign(patch, { paused_until: null, pause_reason: null });
  }
  await sb.from('bbc_api_usage').update(patch).eq('provider', provider);
  const next = { ...row, ...patch };
  const period = periodOf(provider, now);
  // one email for the highest level crossed (a first reading at 95% doesn't send two)
  const due = alertsDue(next, period);
  if (due.length) {
    const level = Math.max(...due);
    const sent = await sendUsageAlert({ provider, label: PROVIDERS[provider].label, unit: PROVIDERS[provider].unit, level, row: next, resetOn: period }).catch((e) => {
      console.error('usage alert', provider, level, e.message);
      return false;
    });
    if (sent) {
      next.alerts = { ...(next.alerts || {}), ...Object.fromEntries(ALERT_LEVELS.filter((l) => l <= level).map((l) => [l, period])) };
      await sb.from('bbc_api_usage').update({ alerts: next.alerts }).eq('provider', provider);
    }
  }
}

async function pause(sb, provider, reason) {
  await sb
    .from('bbc_api_usage')
    .update({ paused_until: new Date(Date.now() + PAUSE_MS).toISOString(), pause_reason: reason, updated_at: new Date().toISOString() })
    .eq('provider', provider);
}

// Free status checks. The Odds API: /v4/sports costs nothing and carries the usage headers.
// SGO: the account usage endpoint.
export async function checkStatus(sb, provider) {
  await sb.from('bbc_api_usage').update({ checked_at: new Date().toISOString() }).eq('provider', provider);
  if (provider === 'odds_api') {
    const key = oddsKey();
    if (!key) return;
    const res = await fetch(`https://api.the-odds-api.com/v4/sports?apiKey=${key}`);
    await recordReading(sb, provider, readOddsHeaders(res));
    return;
  }
  const key = sgoKey();
  if (!key) return;
  const res = await fetch('https://api.sportsgameodds.com/v2/account/usage', { headers: { 'x-api-key': key } });
  if (!res.ok) return;
  const month = (await res.json())?.data?.rateLimits?.['per-month'] || {};
  const max = Number(month['max-entities']);
  const cur = Number(month['current-entities']);
  if (Number.isFinite(max) && Number.isFinite(cur)) await recordReading(sb, provider, { remaining: Math.max(0, max - cur), used: Math.min(cur, max) });
}

export const readOddsHeaders = (res) => ({
  remaining: res.headers.get('x-requests-remaining') == null ? null : Number(res.headers.get('x-requests-remaining')),
  used: res.headers.get('x-requests-used') == null ? null : Number(res.headers.get('x-requests-used')),
});

const OUT = /OUT_OF_USAGE|quota|usage limit|rate limit|\b429\b/i;

// The gate. `cost` is the expected credits (Odds API: markets × regions) or entities (SGO).
// Throws BudgetError when the call shouldn't happen; otherwise makes it and records the result.
export async function meteredFetch(provider, priority, cost, url, init, { sb = adminClient() } = {}) {
  if (!sb || env('USAGE_GUARD') === 'off') return fetch(url, init);
  let row = await loadRow(sb, provider);
  const now = Date.now();
  const stale = !row.checked_at || now - new Date(row.checked_at).getTime() > (provider === 'sgo' ? SGO_CHECK_MS : PAUSE_MS);
  const pausedOver = row.paused_until && new Date(row.paused_until).getTime() <= now;
  if (stale || pausedOver) {
    await checkStatus(sb, provider).catch((e) => console.error('usage check', provider, e.message));
    row = await loadRow(sb, provider);
  }
  const verdict = decide(row, { provider, priority, cost, now, resetDay: resetDayOf(provider) });
  if (!verdict.ok) throw new BudgetError(provider, verdict.reason);
  const { data: took } = await sb.rpc('bbc_api_take', { p_provider: provider, p_cost: cost, p_cap: Math.min(verdict.cap, 2_000_000_000), p_today: etDay(now) });
  if (took === false) throw new BudgetError(provider, `today's ${priority} share is used`);
  const res = await fetch(url, init);
  if (provider === 'odds_api') {
    const reading = readOddsHeaders(res);
    if (reading.remaining != null) await recordReading(sb, provider, reading);
  }
  if (!res.ok) {
    const body = await res.clone().text().catch(() => '');
    if (OUT.test(body) || res.status === 429 || (provider === 'odds_api' && res.status === 401 && /usage|quota|credits/i.test(body))) {
      await pause(sb, provider, 'out of credits');
    }
  }
  return res;
}

// SGO bills per event returned: once a response is in, true up today's count with the real number.
export async function noteEntities(estimated, actual, { sb = adminClient() } = {}) {
  if (!sb || actual === estimated) return;
  const row = await loadRow(sb, 'sgo');
  const today = etDay();
  if (row.day !== today) return;
  await sb
    .from('bbc_api_usage')
    .update({ day_spent: Math.max(0, (row.day_spent || 0) + actual - estimated), remaining: row.remaining == null ? null : Math.max(0, row.remaining - actual) })
    .eq('provider', 'sgo');
}

// Is there room for this kind of work right now? (No spending; for the board's "Go live" button.)
export async function canSpend(provider, priority, cost, { sb = adminClient() } = {}) {
  if (!sb || env('USAGE_GUARD') === 'off') return true;
  if (provider === 'odds_api' && !oddsKey()) return false;
  const row = await loadRow(sb, provider);
  return decide(row, { provider, priority, cost, resetDay: resetDayOf(provider) }).ok;
}

// For /api/health: where each provider stands.
export async function usageReport({ sb = adminClient() } = {}) {
  if (!sb) return null;
  const { data } = await sb.from('bbc_api_usage').select('*');
  const out = {};
  for (const row of data || []) {
    const provider = row.provider;
    const resetDay = resetDayOf(provider);
    const today = etDay();
    const start = row.day === today && row.day_start_remaining != null ? row.day_start_remaining : row.remaining;
    const reserve = row.plan_total || row.remaining ? Math.max(PROVIDERS[provider].minReserve, Math.ceil((row.plan_total || row.remaining) * 0.05)) : null;
    out[provider] = {
      unit: PROVIDERS[provider].unit,
      remaining: row.remaining,
      plan_total: row.plan_total,
      used_pct: row.plan_total && row.remaining != null ? Math.round(((row.plan_total - row.remaining) / row.plan_total) * 100) : null,
      as_of: row.remaining_at,
      spent_today: row.day === today ? row.day_spent : 0,
      todays_allowance: start == null ? null : Math.floor(Math.max(0, start - reserve) * todayFraction(Date.now(), resetDay)),
      reserve,
      resets_on: nextReset(Date.now(), resetDay),
      paused: row.paused_until && new Date(row.paused_until) > new Date() ? { until: row.paused_until, reason: row.pause_reason } : null,
      alerts_sent: row.alerts,
    };
  }
  return out;
}
