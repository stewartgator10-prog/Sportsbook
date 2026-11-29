// POST /api/live { playerId, secret, gameId } → spend one of the player's 5 live resets on
// an NFL / college football game in progress: pull fresh odds (and live TD scorer odds for
// NFL) and open a 90-second betting window on that game for the whole room.
import { adminClient, json } from '../lib/server.mjs';
import { openLiveWindow } from '../lib/live.mjs';

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  const sb = adminClient();
  if (!sb) return json({ error: 'SUPABASE_SERVICE_ROLE_KEY is not set on this site.' }, 500);
  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Bad request.' }, 400);
  }
  if (!body?.playerId || !body?.secret || !body?.gameId) return json({ error: 'Send { playerId, secret, gameId }.' }, 400);
  const r = await openLiveWindow(sb, body);
  return json(r, r.ok ? 200 : r.status || 400);
};

export const config = { path: '/api/live' };
