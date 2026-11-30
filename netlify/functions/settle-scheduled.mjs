// Every 2 minutes: live scores, finals, and grading (math for lines, Haiku for props).
// Exits after one quick query when nothing is riding on a game in progress.
import { adminClient, runGrading } from '../lib/server.mjs';
import { runRoomCalls } from '../lib/calls.mjs';
import { runLiveChecks } from '../lib/live.mjs';
import { runLiveSettle } from '../lib/livesettle.mjs';

export default async () => {
  const sb = adminClient();
  if (!sb) {
    console.error('SUPABASE_SERVICE_ROLE_KEY is not set; skipping grading.');
    return;
  }
  // Live legs first, so a bet priced before a score is voided before it can be graded.
  const live = await runLiveChecks(sb).catch((e) => ({ errors: [e.message] }));
  if (live.voided?.length || live.errors?.length) console.log('live checks', JSON.stringify(live));
  // Then anything the play-by-play has already decided (TD scorers, totals past the line…).
  const mid = await runLiveSettle(sb).catch((e) => ({ errors: [e.message] }));
  if (mid.graded || mid.errors?.length) console.log('live settle', JSON.stringify(mid));
  const result = await runGrading(sb);
  // Game clocks: rooms whose time is up (or whose "ends with" game went final) get crowned
  // once their open tickets settle. Grading runs first so a final bet can settle this pass.
  const nowIso = new Date().toISOString();
  const { data: due } = await sb.from('bbc_rooms').select('id').eq('status', 'open').or(`ends_at.lte.${nowIso},and(end_game_id.not.is.null,ends_at.is.null)`);
  for (const r of due || []) {
    const { data: state, error } = await sb.rpc('bbc_check_room_end', { p_room: r.id });
    if (error) console.error('room clock', r.id, error.message);
    else if (state !== 'running') console.log('room clock', r.id, state);
  }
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
