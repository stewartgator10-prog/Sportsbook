// POST /api/scores — browsers ping this when they have bets riding on started games.
// Shares a per-sport throttle with the scheduled job, so it can't burn API quota.
import { adminClient, json, syncScores } from '../lib/server.mjs';

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  const sb = adminClient();
  if (!sb) return json({ error: 'SUPABASE_SERVICE_ROLE_KEY is not set on this site.' }, 500);
  try {
    return json({ ok: true, result: await syncScores(sb, { minIntervalMinutes: 10 }) });
  } catch (err) {
    console.error(err);
    return json({ error: 'Could not check scores.' }, 500);
  }
};

export const config = { path: '/api/scores' };
