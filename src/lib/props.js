// Player prop types the host can switch on per room or per game (mirrors the database keys).
export const PROP_TYPES = [
  { key: 'anytime', market: 'player_td', title: 'Anytime TD', tab: 'td' },
  { key: 'first', market: 'player_first_td', title: 'First TD', tab: 'td' },
  { key: 'pass_tds', market: 'player_pass_tds', title: 'Passing TDs', short: 'pass TDs', tab: 'passing' },
  { key: 'pass_yds', market: 'player_pass_yds', title: 'Passing yards', short: 'passing yds', tab: 'passing' },
  { key: 'rush_yds', market: 'player_rush_yds', title: 'Rushing yards', short: 'rushing yds', tab: 'rushing' },
  { key: 'rec_yds', market: 'player_rec_yds', title: 'Receiving yards', short: 'receiving yds', tab: 'receiving' },
];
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
