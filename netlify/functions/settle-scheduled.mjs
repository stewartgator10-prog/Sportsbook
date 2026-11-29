// Runs every 15 minutes: pulls final scores and grades every pending bet it can.
import { adminClient, syncScores } from '../lib/server.mjs';

export default async () => {
  const sb = adminClient();
  if (!sb) {
    console.error('SUPABASE_SERVICE_ROLE_KEY is not set; skipping settlement.');
    return;
  }
  const result = await syncScores(sb, { minIntervalMinutes: 10 });
  console.log('settlement', JSON.stringify(result));
};

export const config = { schedule: '*/15 * * * *' };
