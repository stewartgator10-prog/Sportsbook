// Usage alert emails (Resend). Needs RESEND_API_KEY and ALERT_EMAIL on the site; without them
// alerts are skipped and /api/health still shows usage. → true when an email went out.
import { env } from './env.mjs';

const fmt = (n) => (n == null ? '?' : Number(n).toLocaleString('en-US'));

export async function sendUsageAlert({ label, unit, level, row, resetOn }) {
  const key = env('RESEND_API_KEY');
  const to = env('ALERT_EMAIL');
  if (!key || !to) return false;
  const from = env('ALERT_FROM') || 'Bad Beat Club <alerts@send.techboxsolution.com>';
  const used = row.plan_total != null && row.remaining != null ? row.plan_total - row.remaining : null;
  const tight =
    level >= 90
      ? 'The guard is now holding the last few for settling bets, so player picks and live windows will pause first.'
      : 'The guard is pacing the rest of the month, weighted toward game days.';
  const text = [
    `${label} is ${level}% used: ${fmt(used)} of ${fmt(row.plan_total)} ${unit}, ${fmt(row.remaining)} left.`,
    `The plan resets on ${resetOn}.`,
    '',
    tight,
    'Pregame lines keep coming from ESPN/DraftKings for free either way.',
    '',
    'Live numbers: https://bad-beat-club.netlify.app/api/health',
  ].join('\n');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject: `Bad Beat Club: ${label} ${level}% used`, text }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 160)}`);
  return true;
}
