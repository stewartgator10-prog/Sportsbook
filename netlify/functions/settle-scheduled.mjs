// Every 2 minutes: live scores, finals, and grading (math for lines, Haiku for props).
// Exits after one quick query when nothing is riding on a game in progress.
import { adminClient, runGrading } from '../lib/server.mjs';

export default async () => {
  const sb = adminClient();
  if (!sb) {
    console.error('SUPABASE_SERVICE_ROLE_KEY is not set; skipping grading.');
    return;
  }
  const result = await runGrading(sb);
  if (result.tracked || result.errors.length) console.log('grading', JSON.stringify(result));
};

export const config = { schedule: '*/2 * * * *' };
