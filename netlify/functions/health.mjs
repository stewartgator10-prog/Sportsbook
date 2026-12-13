// GET /api/health: which keys the functions can see. Booleans only, never values.
import { json } from '../lib/server.mjs';
import { env, sgoKey, oddsKey, anthropicKey } from '../lib/env.mjs';
import { usageReport } from '../lib/meter.mjs';

export default async () =>
  json({
    usage: await usageReport().catch((e) => ({ error: e.message })),
    usage_alerts: !!env('RESEND_API_KEY') && !!env('ALERT_EMAIL'),
    supabase_service_role: !!env('SUPABASE_SERVICE_ROLE_KEY'),
    odds_api: !!oddsKey(),
    anthropic: !!anthropicKey(),
    sports_game_odds: !!sgoKey(),
    sports_game_odds_name: env('BACKUP_ODDS_API') ? 'BACKUP_ODDS_API' : env('BACKUP-ODDS-API') ? 'BACKUP-ODDS-API' : env('SPORTS_GAME_ODDS_API_KEY') ? 'SPORTS_GAME_ODDS_API_KEY' : null,
  });

export const config = { path: '/api/health' };
