// POST /api/calls { playerId, secret } → the host's phone pings this every ~15 s while
// Auto Calls are on, auto calls are waiting to settle, or live bets are waiting on their
// ESPN check. Writes and settles calls, and checks live legs, for that room.
import { adminClient, json, publicClient } from '../lib/server.mjs';
import { runRoomCalls } from '../lib/calls.mjs';
import { runLiveChecks } from '../lib/live.mjs';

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
  const { data: isHost } = await publicClient().rpc('bbc_verify_host', { p_player: body.playerId, p_secret: body.secret });
  if (!isHost) return json({ error: 'Only the host runs Auto Calls.' }, 403);
  const { data: me } = await sb.from('bbc_players').select('room_id').eq('id', body.playerId).single();
  const { data: room } = await sb.from('bbc_rooms').select('*').eq('id', me.room_id).single();
  await sb.from('bbc_rooms').update({ host_seen_at: new Date().toISOString() }).eq('id', room.id);
  try {
    const [calls, live] = await Promise.all([
      runRoomCalls(sb, room),
      runLiveChecks(sb, { roomId: room.id }),
    ]);
    return json({ ok: true, ...calls, live });
  } catch (e) {
    console.error(e);
    return json({ error: 'Could not run Auto Calls.' }, 500);
  }
};

export const config = { path: '/api/calls' };
