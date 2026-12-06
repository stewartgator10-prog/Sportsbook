# Gambler: ESPN odds backup (PR #3)

The core numbers are right. I checked the preview against ESPN's DraftKings feed at 18:30 UTC, and every pregame NFL and NBA price matched, sides and signs included (DEN -16.5 -121, o36.5 -120/+100, Dolphins +1040). OFF drops the market, started games aren't touched, and the matcher made zero wrong matches on four real college hoops slates (410 games).

Where it leaks:

- **Soccer free roll.** ESPN's moneyline is three-way, but the code builds a two-way h2h with no Draw, and grading pushes a draw. That gives Brentford +140 / Fulham +180: bet both sides and you can't lose.
- **Stale lines still open for bets.** Next week's NFL slate and Army-Navy are still on last night's numbers (Rams @ 49ers is from Dec 4). ESPN has them OFF, so they never refresh, and nothing on the board flags them.
- **Live is dead, but "Go live" still shows.** ESPN-made games can never go live: their `espn-` id gets sent to The Odds API, and that's still true after the hand-back.
- **"15 minutes" is really up to 20** (10-minute poll against a 15-minute TTL). Plenty of time to snipe a stale number after inactives come out.

```json
{
  "critic": "gambler",
  "approve": false,
  "would_play": true,
  "would_share": false,
  "score": 6,
  "one_liner": "Today's lines are DraftKings to the cent, but soccer is a free arb and next week's board is stale.",
  "loved": ["Pregame prices match DK on ESPN exactly", "OFF kills the market instead of guessing", "Started games stay closed", "No wrong-game matches on real slates"],
  "issues": [
    { "severity": "blocker", "where": "oddsFromCompetition, soccer", "issue": "Two-way ML at three-way prices with no Draw; a draw pushes, so betting both sides is risk-free", "fix": "Add Draw from moneyline.draw, or skip soccer h2h" },
    { "severity": "major", "where": "Board, games ESPN doesn't price", "issue": "Lines from last night or Dec 4 can still be bet, with no marker", "fix": "On the backup, lock markets older than about 2h in bbc_place_bet" },
    { "severity": "major", "where": "Live, espn- games", "issue": "Go live is shown but always fails; espn- ids never get live odds, even after the hand-back", "fix": "Hide Go live on the backup; store the Odds API id on kept rows" },
    { "severity": "minor", "where": "Refresh", "issue": "Up to 20 min stale, enough to snipe a moved line", "fix": "5-min TTL; reject pregame lines older than 20 min" },
    { "severity": "minor", "where": "findEspnGame / reconcile", "issue": "Home and away listed the other way round makes a duplicate row, and the original stays stale and open for bets; commence_time never refreshed", "fix": "Match either orientation; update commence_time" },
    { "severity": "minor", "where": "cur()", "issue": "Falls back to the open price (DEN -9.5 vs -16.5)", "fix": "close/current only" },
    { "severity": "minor", "where": "reconcileEspnGames", "issue": "A bet placed between the bet count and the delete is left with game_id null and never grades", "fix": "One conditional delete statement" }
  ],
  "previous_issues": [],
  "rooms_created": []
}
```
