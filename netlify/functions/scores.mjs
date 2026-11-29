// POST /api/scores: phones ping this while bets ride on games in progress.
// Shares per-sport and per-game throttles with the scheduled job, so it can't overspend.
import { adminClient, json, runGrading } from '../lib/server.mjs';

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  const sb = adminClient();
  if (!sb) return json({ error: 'SUPABASE_SERVICE_ROLE_KEY is not set on this site.' }, 500);
  try {
    return json({ ok: true, result: await runGrading(sb) });
  } catch (err) {
    console.error(err);
    return json({ error: 'Could not check scores.' }, 500);
  }
};

export const config = { path: '/api/scores' };
