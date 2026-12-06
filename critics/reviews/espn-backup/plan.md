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

## Round 2 changes (after Gambler 6 / Fan 7 / Casual 7)

- **Player-pick buttons:** when both prop feeds are out of credits, "Who scores today?" and "Big nights" are hidden. If someone opens a game's picks anyway, it says "Player picks are taking the day off. Pick who wins, by how much, or the total instead." (Fan major, Casual minor.)
- **Soccer:** the ESPN moneyline is only posted with its draw price, so it's three-way (home, draw, away). With no draw price there's no moneyline at all.
- **Stale lines can't be bet:** a game whose pregame lines are over 3 hours old shows "⏸ Lines updating" and its picks are locked. The server enforces the same rule.
- **Go live is hidden while a sport is on the backup.** ESPN has no in-game lines, so there's no button that fails.
- **No deletes:** an ESPN-made game is never deleted when The Odds API comes back. It keeps its id, so a bet placed a moment earlier is safe. It takes The Odds API's lines and remembers its id for live lines, props and grading.
- **Home/away flipped** (neutral sites): still matched, with each price on the right team.
- **Kickoff times** follow ESPN's when they differ.
- **Current prices only:** an opening number is never used.
- **Refresh:** every 5 minutes while on the backup.

## Round 3 changes (after Gambler 8 / Fan 8 / Casual 7, all approved)

- **Book pulls a game (Gambler major):** when ESPN has the game but DraftKings shows no lines, the game locks right away (`odds_updated_at` cleared → "⏸ Lines updating", and the server rejects it). The old numbers stay on the card. Picks reopen when lines come back.
- **Same mascot at a neutral site:** full names now beat mascots when deciding which way round a game is listed (LSU Tigers vs Auburn Tigers), in ESPN matching, the hand-back to The Odds API, and live lines.
- **Grading fallback:** The Odds API's score check skips ESPN-made games it doesn't know (no wasted credits) and matches its team names to ours ("Los Angeles Clippers" → "LA Clippers").
- **Player picks button** stays hidden while the feeds are out and re-checks in the background every 30 minutes (Fan). The empty state reads "No player picks for this game yet. Pick who wins, by how much, or the total instead." (Casual).
- Not changed: soccer draw grading reads the current odds (only matters if a three-way line is pulled before kickoff); phones poll every 10 minutes.

## Round 4 changes (after Gambler r3: approved 8, one major)

- **Mascots alone never merge two games:** a match now needs both teams and at least one full name (Mizzou Tigers @ Miss St Bulldogs is never Auburn Tigers @ Georgia Bulldogs). Among candidates, the single best match wins; a tie means no match. If two Odds API games claim the same ESPN game, neither takes it (no duplicate id in the upsert).
- **Which way round:** the two teams' scores now add up (not the minimum), and "St" reads as "State", so Kansas St vs Kansas State and App State cases come out right.
- **Team names in live lines and grading** are mapped game-to-game, so "Connecticut Huskies" finds "UConn Huskies" next to "Washington Huskies".
- An ESPN game that might be one of ours but can't be confirmed isn't added as a second copy.
- `odds: [null]` no longer throws.

## Round 5 changes (after Gambler r4: approved 8, one major)

- **Duplicate guard only looks at unmatched rows:** a new ESPN game next to a same-mascot game we already matched (Mizzou @ Miss St next to Auburn @ Georgia) is added again.
- **Ties broken by kickoff:** the nearest kickoff wins (doubleheaders); two equally good candidates within 15 minutes still don't match. When two Odds API games claim one ESPN game, the clearly better one takes it.
- Left for later: names that differ on both sides between feeds (CSU vs Cal State) can show twice once The Odds API is back (never a wrong price).
