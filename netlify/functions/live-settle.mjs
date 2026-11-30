// POST /api/live-settle { playerId, secret } → the host's phone, every ~30 seconds while bets
// ride on a football game in progress: settle whatever the play-by-play has already decided.
// (The scheduled job does the same every 2 minutes as a backstop.)
import { adminClient, json, publicClient } from '../lib/server.mjs';
import { runLiveChecks } from '../lib/live.mjs';
import { runLiveSettle } from '../lib/livesettle.mjs';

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
  if (!isHost) return json({ error: 'Only the host can do that.' }, 403);
  const { data: me } = await sb.from('bbc_players').select('room_id').eq('id', body.playerId).single();
  // One ESPN pass per room every 20 seconds is plenty.
  const { data: claimed } = await sb
    .from('bbc_rooms')
    .update({ td_watch_at: new Date().toISOString() })
    .eq('id', me.room_id)
    .eq('status', 'open')
    .or(`td_watch_at.is.null,td_watch_at.lt.${new Date(Date.now() - 20_000).toISOString()}`)
    .select('id');
  if (!claimed?.length) return json({ ok: true, skipped: 'throttled' });
  // Live legs get their line-moved check first, so a leg priced before a score can't cash.
  await runLiveChecks(sb, { roomId: me.room_id }).catch(() => null);
  return json({ ok: true, ...(await runLiveSettle(sb, { roomId: me.room_id })) });
};

export const config = { path: '/api/live-settle' };
