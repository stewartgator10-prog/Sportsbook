// Sports offered on the board. Keys match The Odds API sport keys.
export const SPORTS = [
  { key: 'americanfootball_nfl', short: 'NFL', title: 'NFL' },
  { key: 'americanfootball_ncaaf', short: 'College', title: 'College Football' },
  { key: 'basketball_nba', short: 'NBA', title: 'NBA' },
  { key: 'basketball_ncaab', short: 'College hoops', title: 'College Basketball' },
  { key: 'icehockey_nhl', short: 'NHL', title: 'NHL' },
  { key: 'baseball_mlb', short: 'MLB', title: 'MLB' },
  { key: 'soccer_epl', short: 'EPL', title: 'Premier League' },
  { key: 'soccer_usa_mls', short: 'MLS', title: 'MLS' },
  { key: 'mma_mixed_martial_arts', short: 'UFC', title: 'UFC / MMA' },
];

export const SPORT_KEYS = SPORTS.map((s) => s.key);
export const sportByKey = Object.fromEntries(SPORTS.map((s) => [s.key, s]));

// Live betting windows (player-triggered, 90 seconds) are football only for now.
export const LIVE_SPORTS = new Set(['americanfootball_nfl', 'americanfootball_ncaaf', 'basketball_nba']);
export const LIVE_RESETS = 5;
