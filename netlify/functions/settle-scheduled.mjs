// Every 2 minutes: live scores, finals, and grading (math for lines, Haiku for props).
// Exits after one quick query when nothing is riding on a game in progress.
import { adminClient, runGrading } from '../lib/server.mjs';
import { runRoomCalls } from '../lib/calls.mjs';
import { runLiveChecks } from '../lib/live.mjs';

export default async () => {
  const sb = adminClient();
  if (!sb) {
    console.error('SUPABASE_SERVICE_ROLE_KEY is not set; skipping grading.');
    return;
  }
  // Live legs first, so a bet priced before a score is voided before it can be graded.
  const live = await runLiveChecks(sb).catch((e) => ({ errors: [e.message] }));
  if (live.voided?.length || live.errors?.length) console.log('live checks', JSON.stringify(live));
  const result = await runGrading(sb);
  if (result.tracked || result.errors.length) console.log('grading', JSON.stringify(result));
  // Backup settling for auto Quick Calls whose host phone went quiet (no new calls are written here).
  const { data: rooms } = await sb.from('bbc_calls').select('room_id').eq('source', 'auto').eq('status', 'open').lt('closes_at', new Date().toISOString());
  for (const id of [...new Set((rooms || []).map((r) => r.room_id))]) {
    const { data: room } = await sb.from('bbc_rooms').select('*').eq('id', id).single();
    if (room) {
      const r = await runRoomCalls(sb, room, { generate: false }).catch((e) => ({ errors: [e.message] }));
      if (r.resolved?.length || r.errors?.length) console.log('calls', id, JSON.stringify(r));
    }
  }
};

export const config = { schedule: '*/2 * * * *' };
