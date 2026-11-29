// Environment access for functions (Netlify.env when available, process.env otherwise).
export function env(name) {
  try {
    const v = globalThis.Netlify?.env?.get?.(name);
    if (v) return v;
  } catch {
    /* not on Netlify */
  }
  return process.env[name] || undefined;
}

// Sports Game Odds key. Lambda can't carry hyphenated names, so the underscore
// spelling is the reliable one; the hyphenated name is read in case it gets through.
export const sgoKey = () => env('BACKUP_ODDS_API') || env('BACKUP-ODDS-API') || env('SPORTS_GAME_ODDS_API_KEY');
export const oddsKey = () => env('ODDS_API_KEY');
export const anthropicKey = () => env('ANTHROPIC_API_KEY');
