// Player prop types the host can switch on per room or per game (mirrors the database keys).
export const PROP_TYPES = [
  { key: 'anytime', market: 'player_td', title: 'Anytime TD', tab: 'td' },
  { key: 'first', market: 'player_first_td', title: 'First TD', tab: 'td' },
  { key: 'pass_tds', market: 'player_pass_tds', title: 'Passing TDs', short: 'pass TDs', tab: 'passing' },
  { key: 'pass_yds', market: 'player_pass_yds', title: 'Passing yards', short: 'passing yds', tab: 'passing' },
  { key: 'rush_yds', market: 'player_rush_yds', title: 'Rushing yards', short: 'rushing yds', tab: 'rushing' },
  { key: 'rec_yds', market: 'player_rec_yds', title: 'Receiving yards', short: 'receiving yds', tab: 'receiving' },
  { key: 'receptions', market: 'player_receptions', title: 'Receptions', short: 'receptions', tab: 'receiving' },
  { key: 'points', market: 'player_points', title: 'Points', short: 'points', tab: 'points', sport: 'basketball' },
  { key: 'rebounds', market: 'player_rebounds', title: 'Rebounds', short: 'rebounds', tab: 'rebounds', sport: 'basketball' },
  { key: 'assists', market: 'player_assists', title: 'Assists', short: 'assists', tab: 'assists', sport: 'basketball' },
  { key: 'threes', market: 'player_threes', title: 'Threes made', short: 'threes made', tab: 'threes', sport: 'basketball' },
];
// Which prop kinds a sport has: football (TDs, passing, rushing, receiving) or basketball.
export const propSport = (sportKey = '') => (String(sportKey).startsWith('basketball') ? 'basketball' : 'football');
export const propTypesFor = (sportKey) => PROP_TYPES.filter((t) => (t.sport || 'football') === propSport(sportKey));
export const PROP_SPORTS = new Set(['americanfootball_nfl', 'americanfootball_ncaaf', 'basketball_nba']);
export const ALL_PROP_KEYS = PROP_TYPES.map((p) => p.key);
export const propByKey = Object.fromEntries(PROP_TYPES.map((p) => [p.key, p]));
export const PROP_MARKETS = new Set(PROP_TYPES.map((p) => p.market));

// Which prop types this room offers on a game (a per-game choice beats the room default).
export function enabledProps(room, gameId) {
  const cfg = room?.prop_markets;
  const list = (cfg?.games && cfg.games[gameId]) || cfg?.default || ALL_PROP_KEYS;
  return new Set(list);
}
export const hasGameOverride = (room, gameId) => !!room?.prop_markets?.games?.[gameId];

// The server marks a game's props "unavailable" when both feeds fail; when a feed is out of quota
// (and there's nothing cached to show) the board hides the player-picks button. It stays hidden
// while the board re-asks in the background every PROPS_RECHECK_MS; the server clears the mark
// as soon as a feed has lines. A mark older than 6 hours is ignored (nobody re-checked it).
export const PROPS_RECHECK_MS = 30 * 60_000;
export function propsOff(game, now = Date.now()) {
  const off = game?.props?.unavailable;
  if (off?.kind !== 'quota' || now - new Date(off.at).getTime() > 6 * 3600_000) return false;
  const p = game.props;
  const lines = (p.anytime?.length || 0) + (p.first?.length || 0) + Object.values(p.ou || {}).reduce((n, l) => n + (l?.length || 0), 0);
  return lines === 0;
}
