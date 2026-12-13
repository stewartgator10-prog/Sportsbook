// Usage guards for the paid odds feeds. Every paid call goes through meteredFetch(), which:
//   1. stops all calls while the provider says it's out (re-checked for free once an hour),
//   2. paces the month: today's share of what's left, weighted toward game days, minus a reserve,
//   3. gives each kind of work its own slice of the day, so whatever runs first can't spend the
//      others' share: settle (grading bets, may also use the reserve), live (in-game windows),
//      props (pregame player picks), lines (pregame refresh),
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
// each kind of work's slice of today's allowance (settle may also use the reserve)
export const SLICES = { settle: 0.15, live: 0.45, props: 0.2, lines: 0.2 };
const NO_READING_CAP = 10; // before the first reading (a free check normally comes first)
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

export const reserveOf = (provider, total) => Math.max(PROVIDERS[provider].minReserve, Math.ceil((total || 0) * 0.05));

// Today's allowance (before slicing): today's weighted share of what was left at the start of the
// day, above the reserve.
export function allowanceOf(row, { provider, now = Date.now(), resetDay = 1 }) {
  if (row?.remaining == null) return null;
  const today = etDay(now);
  const start = row.day === today && row.day_start_remaining != null ? row.day_start_remaining : row.remaining;
  return Math.max(0, start - reserveOf(provider, row.plan_total || row.remaining)) * todayFraction(now, resetDay);
}

// Can this call go ahead? → { ok, cap, reason }. `row` is the provider's bbc_api_usage row.
// cap = the most this priority may spend today (passed to bbc_api_take, which checks atomically).
export function decide(row, { provider, priority, cost, now = Date.now(), resetDay = 1 }) {
  const cfg = PROVIDERS[provider];
  if (row?.paused_until && new Date(row.paused_until).getTime() > now) return { ok: false, reason: row.pause_reason || 'out of credits' };
  const remaining = row?.remaining;
  const today = etDay(now);
  const spent = row?.day === today ? Number(row.day_by?.[priority]) || 0 : 0;
  if (remaining == null) return spent + cost <= NO_READING_CAP ? { ok: true, cap: NO_READING_CAP } : { ok: false, reason: 'no usage reading yet' };
  if (remaining < cost) return { ok: false, reason: 'out of credits' };
  const reserve = reserveOf(provider, row.plan_total || remaining);
  const slice = Math.floor(allowanceOf(row, { provider, now, resetDay }) * (SLICES[priority] ?? SLICES.lines));
  // settling bets: its own slice plus the reserve; everything else stops at the reserve
  if (priority !== 'settle' && remaining - cost < reserve) return { ok: false, reason: `holding the last ${reserve} ${cfg.unit} for settling bets` };
  const cap = priority === 'settle' ? slice + reserve : slice;
  if (spent + cost > cap) return { ok: false, reason: `today's ${priority} share is used (${spent}/${cap} ${cfg.unit})` };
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

// Was this reading a reset or a top-up? Only the provider's own numbers count (our SGO estimates
// drift): the plan got bigger, or its "used" count went down.
export function isTopUp(row, { remaining, used }) {
  if (used == null || Number.isNaN(used) || row?.provider_used == null) return false;
  const total = remaining + used;
  return (row.plan_total != null && total > row.plan_total) || used < row.provider_used - 5;
}

// What the provider says is left. A reset or top-up clears the pause and the alerts, and starts
// today's count from the new balance.
export async function recordReading(sb, provider, { remaining, used }) {
  if (remaining == null || Number.isNaN(remaining)) return;
  const row = await loadRow(sb, provider);
  const now = Date.now();
  const patch = { remaining, remaining_at: new Date(now).toISOString(), updated_at: new Date(now).toISOString() };
  if (used != null && !Number.isNaN(used)) Object.assign(patch, { plan_total: remaining + used, provider_used: used });
  const toppedUp = isTopUp(row, { remaining, used });
  if (toppedUp) Object.assign(patch, { paused_until: null, pause_reason: null, alerts: {}, day_start_remaining: remaining, day_spent: 0, day_by: {}, day: etDay(now) });
  if (remaining <= 0) Object.assign(patch, { paused_until: new Date(now + PAUSE_MS).toISOString(), pause_reason: 'out of credits' });
  else if (row.paused_until && new Date(row.paused_until).getTime() > now && !toppedUp && remaining >= PROVIDERS[provider].minReserve) {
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

async function pause(sb, provider, reason, ms = PAUSE_MS) {
  await sb
    .from('bbc_api_usage')
    .update({ paused_until: new Date(Date.now() + ms).toISOString(), pause_reason: reason, updated_at: new Date().toISOString() })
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

const OUT = /OUT_OF_USAGE|quota|usage limit|exceeded.*(month|plan)/i;
const RATE_LIMIT_MS = 2 * 60_000;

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
  const { data: took } = await sb.rpc('bbc_api_take', { p_provider: provider, p_priority: priority, p_cost: cost, p_cap: Math.min(verdict.cap, 2_000_000_000), p_today: etDay(now) });
  if (took === false) throw new BudgetError(provider, `today's ${priority} share is used`);
  const res = await fetch(url, init);
  if (provider === 'odds_api') {
    const reading = readOddsHeaders(res);
    if (reading.remaining != null) await recordReading(sb, provider, reading);
  }
  if (!res.ok) {
    const body = await res.clone().text().catch(() => '');
    // out for the month: stop (re-checked hourly, for free). A per-minute rate limit with credits
    // left: back off for a couple of minutes instead.
    if (OUT.test(body) || (provider === 'odds_api' && res.status === 401 && /usage|quota|credits/i.test(body))) await pause(sb, provider, 'out of credits');
    else if (res.status === 429) await pause(sb, provider, 'rate limited', RATE_LIMIT_MS);
  }
  return res;
}

// SGO bills per event returned: once a response is in, true up today's count with the real number
// (in one statement, so other phones' takes aren't lost).
export async function noteEntities(priority, estimated, actual, { sb = adminClient() } = {}) {
  if (!sb || env('USAGE_GUARD') === 'off') return;
  await sb.rpc('bbc_api_adjust', { p_provider: 'sgo', p_priority: priority, p_delta: actual - estimated, p_actual: actual, p_today: etDay() });
}

// Is there room for this kind of work right now? (No spending; for the board's "Go live" button.)
export async function canSpend(provider, priority, cost, { sb = adminClient() } = {}) {
  if (!sb || env('USAGE_GUARD') === 'off') return true;
  if (provider === 'odds_api' && !oddsKey()) return false;
  const row = await loadRow(sb, provider);
  return decide(row, { provider, priority, cost, resetDay: resetDayOf(provider) }).ok;
}

// When can this kind of work run again? null = now. The reset date when the provider is out (or
// down to the reserve), otherwise tomorrow (today's share is used up). For the board's "back on".
export function backOn(row, { provider, priority, cost, now = Date.now(), resetDay = 1 }) {
  if (decide(row, { provider, priority, cost, now, resetDay }).ok) return null;
  const rateLimited = row?.pause_reason === 'rate limited' && new Date(row.paused_until).getTime() > now;
  if (rateLimited) return null; // a 2-minute pause: not worth a notice
  if (row?.remaining == null) return etDay(now + 86_400_000);
  const reserve = reserveOf(provider, row.plan_total || row.remaining);
  const out = (row.paused_until && new Date(row.paused_until).getTime() > now) || row.remaining - cost < (priority === 'settle' ? 0 : reserve);
  return out ? nextReset(now, resetDay) : etDay(now + 86_400_000);
}
export async function whenBack(provider, priority, cost, { sb = adminClient() } = {}) {
  if (!sb || env('USAGE_GUARD') === 'off') return null;
  const row = await loadRow(sb, provider);
  return backOn(row, { provider, priority, cost, resetDay: resetDayOf(provider) });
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
    const allowance = allowanceOf(row, { provider, resetDay });
    const reserve = row.remaining == null ? null : reserveOf(provider, row.plan_total || row.remaining);
    out[provider] = {
      unit: PROVIDERS[provider].unit,
      remaining: row.remaining,
      plan_total: row.plan_total,
      used_pct: row.plan_total && row.remaining != null ? Math.round(((row.plan_total - row.remaining) / row.plan_total) * 100) : null,
      as_of: row.remaining_at,
      spent_today: row.day === today ? row.day_spent : 0,
      spent_today_by: row.day === today ? row.day_by : {},
      todays_allowance: allowance == null ? null : Math.floor(allowance),
      todays_slices: allowance == null ? null : Object.fromEntries(Object.entries(SLICES).map(([k, f]) => [k, Math.min(row.remaining, Math.floor(allowance * f) + (k === 'settle' ? reserve : 0))])),
      reserve,
      resets_on: nextReset(Date.now(), resetDay),
      paused: row.paused_until && new Date(row.paused_until) > new Date() ? { until: row.paused_until, reason: row.pause_reason } : null,
      // out even between the hourly re-checks (paused can read null while nothing is left)
      out: row.remaining != null && row.remaining < 1,
      alerts_sent: row.alerts,
    };
  }
  return out;
}
