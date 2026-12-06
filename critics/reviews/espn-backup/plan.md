# ESPN odds backup: what changed (PR #3)

**Why:** On Dec 6 The Odds API ran out of usage credits. Every game's spread, total and moneyline froze at last night's numbers (about 17 hours stale), and new days' games couldn't be created. Sports Game Odds, the player-props feed, also hit its 2,500-a-month cap, so player props are off until it resets. This change doesn't touch props.

**What changed:**
- **When the lines come from ESPN:** whenever The Odds API errors, the board takes DraftKings' current pregame spread, total and moneyline from ESPN's free scoreboard. ESPN shows the same DraftKings numbers a bettor sees.
- **Matching games:**
  - A board game matches an ESPN game when both teams and the kickoff match. A team matches by full name or mascot ("LA Clippers" = "Los Angeles Clippers").
  - A match only counts when there's exactly one candidate.
  - Our team names are kept, so slips and tickets read the same.
- **New games:** games we don't have yet (tomorrow's NBA and NHL slates) are added straight from ESPN.
- **Refresh:** while on the backup, lines refresh every 15 minutes instead of every hour.
- **When The Odds API comes back:**
  - An ESPN-made game nobody used is swapped for The Odds API's version.
  - One with bets keeps its id and takes the new lines.
- **Limit, pregame only:** ESPN removes a game's odds at kickoff, so in-game (live) lines still need The Odds API. Games already under way keep their last pregame numbers, and those bets are closed at kickoff anyway.

**Checked on the PR #3 preview against the real database:**
- 6 NFL, 7 NBA, 6 NHL and 23 college basketball games got DraftKings' current lines.
- 6 new NBA/NHL games were added.
- Example: Dolphins @ Broncos was +880/−1520 (last night) and is now +1040/−2000 (DraftKings now). Every price matches ESPN's DraftKings line.

The tour is in critics/shots/espn-backup. The board in the tour shows the refreshed lines.
