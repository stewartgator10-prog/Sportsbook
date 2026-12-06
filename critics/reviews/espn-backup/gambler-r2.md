# Gambler: ESPN odds backup (PR #3), round 2

They fixed what I asked for. The board is still DraftKings to the cent: at 22:53 UTC the preview had every pregame NFL and NBA line on ESPN's scoreboard exactly right, 9 of 9 games, sides and juice included (HOU -2.5 -104 / PIT +2.5 -115 o36.5 -111/-108, DAL @ SEA +7 -112, SAC +620 / DEN -930, plus the two `espn-` games on Tuesday, BOS @ ATL and SA @ MEM). Payouts on the board are right too: Texans -131 shows 10 → 18 and Kings +620 shows 10 → 72. In-progress NFL games now say "picks closed" with no Go live button. Tests pass (20/20).

## Round 1, checked in the code

- **Soccer free roll: fixed.** The moneyline only goes up with ESPN's `moneyline.draw`, and I confirmed that field is on this weekend's EPL card (Brentford +140 / Draw +250 / Fulham +180). With a Draw outcome in the odds, `bbc_leg_result` grades a draw as a loss for both sides, which is correct.
- **Stale lines open for bets: partly fixed.** There's now a 3-hour lock on the board and in `bbc_place_bet`. The Rams @ 49ers line from Dec 4 and next week's slate would lock. But one hole is left (see below). Also, the server half of the lock is only in the migration: on the preview today, only the board enforces it.
- **Go live on ESPN games: fixed.** The button is hidden while a sport is on the backup. Once The Odds API is back, `odds_api_id` is used for live lines, props and the grading lookup, and The Odds API's live prices are mapped to the ESPN row's team names.
- **"15 minutes" is really 20: partly fixed.** The server TTL on the backup is 5 minutes, but a phone only polls every 10 (`useGames`). With one phone in the room a line can be about 10 minutes old, not 5. The server only rejects at 3 hours, not 20 minutes.
- **Flipped home/away and kickoff time: fixed**, with one edge case below. Prices land on the right team, and moved kickoffs follow ESPN.
- **Opener fallback: fixed.** It reads close/current only.
- **Delete race: fixed.** Nothing is deleted any more; the ESPN row keeps its id.

## What's still wrong

**1. A game ESPN takes fully OFF keeps its old line, bettable, for up to 3 hours (major).** When every market comes back OFF, `oddsFromCompetition` returns null and `syncEspnOdds` skips the game with `continue`. The row isn't touched, so the pre-OFF prices stay up and `odds_updated_at` keeps them unlocked until the 3-hour mark. I checked it: an all-OFF competition gives `null`, and no update happens. DK takes a whole game OFF for exactly one reason: news. A star gets ruled out 40 minutes before tip, the book goes dark, and our board keeps taking the old number with the server price check passing, because the stored price is that old number. The friend with injury alerts on cleans out the room. One market going OFF already drops that market. All of them going OFF should do the same: clear `odds` (or null out `odds_updated_at`) when ESPN has the event but no lines.

**2. Same-mascot matchups at a neutral site swap prices on reconcile (minor).** `reconcileEspnGames` checks the "same orientation" match first using `sameTeam`, and `sameTeam` accepts a mascot-only match. For Auburn Tigers vs LSU Tigers with home and away listed the other way round, it treats the row as not flipped. Result I reproduced: LSU gets Auburn's +250 and Auburn gets -300. The same mascot loophole sits in the live name mapping in `live.mjs`. Prefer exact full names first, and only fall back to mascots when the mascots differ.

**3. Whether a draw is a loss or a push depends on the odds at grading time, not when the bet was placed (minor).** `bbc_leg_result` decides three-way by looking for a Draw in the game's current `odds.h2h`. Every backup sync replaces the whole odds object. If DK pulls the soccer moneyline (or posts it without the draw) on the last sync before kickoff, `h2h` disappears, and a draw then refunds moneyline bets that were placed at three-way prices. Keep the Draw sticky on the game, or record three-way on the leg.

**4. Deploy order, plus The Odds API grading fallback (minor).** The preview shares a database that has no `odds_api_id` column yet (I checked: `column bbc_games.odds_api_id does not exist`). If the code goes live before the migration, the first time The Odds API comes back and `reconcileEspnGames` adds `odds_api_id`, the upsert fails, the sport falls back to ESPN, and it never hands back. Apply the migration first. Separately, `oddsApiPass` looks up scores by exact team name, and ESPN-made rows use ESPN's names ("LA Clippers"), so that fallback never grades them. It also counts unmatched `espn-` rows as "finished" and spends 2 credits each time. ESPN grades first, so this only matters when ESPN misses a final.

Nits: ESPN's soccer feed has `odds: [null]` on finished games. Only pre-game events reach the parser, so nothing breaks today, but `x.provider` on a null entry would throw for the whole sport. Guard it.

```json
{
  "critic": "gambler",
  "approve": true,
  "would_play": true,
  "would_share": true,
  "score": 8,
  "one_liner": "Backup lines are DraftKings to the cent, soccer has a real draw now, and dead lines lock. Just plug the 'book went dark' hole before a sharp friend finds it.",
  "loved": ["Pregame NFL/NBA prices matched ESPN's DraftKings line exactly again, 9 of 9", "Three-way soccer moneyline with the draw, graded correctly", "Go live hidden instead of failing; odds_api_id handed back for live, props and grading", "No more deletes; ESPN rows keep their id", "Current prices only, kickoff times follow ESPN", "Board payouts compute right (-131 → 18, +620 → 72 on 10)"],
  "issues": [
    { "severity": "major", "where": "syncEspnOdds, game with every market OFF", "issue": "When ESPN posts no lines, the game is skipped, so the pre-news line stays bettable for up to 3 hours; an easy injury-news snipe", "fix": "If ESPN has the event but no lines, clear odds or null out odds_updated_at so it locks right away" },
    { "severity": "minor", "where": "reconcileEspnGames / live.mjs name mapping", "issue": "Same-mascot matchups (Auburn vs LSU) listed the other way round get each other's prices because a mascot-only match counts as the same orientation", "fix": "Match exact full names first; use the mascot only when the two mascots differ" },
    { "severity": "minor", "where": "bbc_leg_result, soccer h2h", "issue": "Three-way is decided from the current odds; if a pre-kickoff sync drops h2h, a draw pushes bets placed at three-way prices", "fix": "Keep the Draw sticky or record three-way on the leg" },
    { "severity": "minor", "where": "Refresh cadence", "issue": "Phones poll every 10 minutes, so the backup line can be about 10 minutes old, not 5; the server only rejects at 3 hours", "fix": "Poll every 5 minutes while on the backup, or have placement reject backup lines older than about 15 minutes" },
    { "severity": "minor", "where": "Deploy / oddsApiPass", "issue": "odds_api_id isn't in the database yet; deploying before the migration blocks the hand-back. The Odds API score fallback can't find ESPN-named rows and wastes credits", "fix": "Apply the migration first; match scores with sameTeam on odds_api_id rows and skip espn- rows that have no odds_api_id" }
  ],
  "previous_issues": [
    { "issue": "Soccer two-way ML with no Draw: free roll", "status": "fixed" },
    { "issue": "Stale lines from last night / Dec 4 still bettable", "status": "partly" },
    { "issue": "Go live shown on espn- games, never works", "status": "fixed" },
    { "issue": "Up to 20 minutes stale, snipeable", "status": "partly" },
    { "issue": "Flipped home/away makes a duplicate; commence_time never refreshed", "status": "fixed" },
    { "issue": "cur() falls back to the open price", "status": "fixed" },
    { "issue": "Delete race strands a bet with game_id null", "status": "fixed" }
  ],
  "rooms_created": []
}
```
