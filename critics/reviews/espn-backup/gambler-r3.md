# Gambler: ESPN odds backup (PR #3), round 3

Short check on ab3526c. `npm test` is green, 87/87. My major is fixed and grading is cleaner. The mascot fix only covers part of the problem, and my scripts turned up one hole in the hand-back that's worth closing.

## 1. Book pulls a game: fixed

- When ESPN still lists the game but `oddsFromCompetition` comes back null, `syncEspnOdds` now writes `odds_updated_at: null` and leaves the old numbers on the card. I checked every way ESPN can show a pulled game: `odds: []`, no `odds` key at all, and every market `OFF`. All three return null, so all three lock.
- The board: `linesStale` treats null as stale, and `Board.jsx` shows "Lines updating" for a game that hasn't started.
- The server: the migration's `bbc_place_bet` patch rejects `odds_updated_at is null` for pregame h2h/spreads/totals, and that covers parlay legs too. The anchor (`elsif v_mkt in ('h2h', 'spreads', 'totals') then` at 6 spaces) is in the current function, and the migration fails loudly if it isn't. You can't get the old number with a leg already sitting in the slip, and the live path can't be used either, because `bbc_open_live_window` refuses a game before kickoff.
- **Can a later ESPN sync reopen it wrongly?** No. It only reopens with a fresh DK number. If ESPN stays dark, or drops the event (it has started, or it's gone), the row isn't touched and stays locked.
- **Can a later Odds API sync reopen it wrongly?** Usually no. `syncOdds` throws out events with no markets, so a game every book has pulled is never upserted. If another book still has a price, it reopens at that real price, which is fair. There's one exception, the mascot hole in item 2 below.
- Side effect: as soon as the backup kicks in, Odds API games ESPN hasn't priced yet lock too. ESPN has no `odds` key for tomorrow's NBA, Tuesday's NHL, or most of this week's NCAAB. That's the safe side, and they would have locked at 3 hours anyway. Fine by me.

## 2. Same-mascot orientation: partly fixed

LSU Tigers vs Auburn Tigers is right now, both in `findEspnGame` and in the hand-back. But `pairOrder` scores each orientation by its *weaker* team (`Math.min`). When one school's name differs between the feeds ("Kansas St" from The Odds API vs ESPN's "Kansas State", "Mississippi St", "Appalachian St" vs "App State", "Connecticut" vs "UConn"), both orientations come out as mascot-only (1 vs 1). The tie is then read as "not flipped". I reproduced it on 5 neutral-site pairs: Kansas State/Arizona, Washington State/Houston, App State/WVU, Mississippi State/Georgia, UConn/Washington. Each one comes back the wrong way round, and in the hand-back K-State gets Arizona's -250. ESPN spells out "State" for every school in this week's NCAAB data, and the code's own comment mentions "Indiana St". `ourName` ties the same way, so live prices and Odds API scores for those teams stay under The Odds API's name. That doesn't misgrade (`saveScore` ignores NaN), but nothing gets graded or shown. Fix: add the two teams' scores instead of taking the minimum (it's 3 vs 2 in every case above).

A bigger problem in the same code: `reconcileEspnGames` picks the *first* ESPN-made game within 3 hours whose mascots line up either way round. It doesn't check whether another game is a better match. I simulated "Missouri Tigers @ Mississippi St Bulldogs" (+140/-165) and "Auburn Tigers @ Georgia Bulldogs" (+600/-900), both with ESPN-made rows. **Both** Odds API rows fold into `espn-401` (Auburn @ Georgia). There are two possible results:
- Both rows come back: the upsert has the same id twice, Postgres rejects it, and the whole sport stays on the backup.
- Georgia's lines are pulled (round 2's injury scenario, so The Odds API doesn't return it): Mizzou's lines land on Auburn @ Georgia with a fresh timestamp. The game you just locked reopens with **Auburn at +140**.

This didn't start this round; `sameTeam` did the same thing before. But Tigers, Bulldogs and Wildcats on the same Saturday window is normal college scheduling, and round 3 says the hand-back is fixed. Fix: only accept a stand-in when at least one team matches on full name, pick the best-scoring one, and never fold two Odds API rows into one id.

## 3. Grading fallback: fixed

`oddsApiPass` now skips rows with no `oddsApiId`, so ESPN-made games it can't find no longer cost credits, and the test's "Los Angeles Clippers" maps to "LA Clippers". Same-mascot pairs with a name variant still don't grade here (see above), but that fails safe, and ESPN grades first anyway.

Still open from round 2, as the plan says: the draw is read from the current odds, phones poll every 10 minutes, and the `odds: [null]` guard is missing. I checked that last one: `oddsFromCompetition({ odds: [null] })` still throws.

```json
{
  "critic": "gambler",
  "approve": true,
  "would_play": true,
  "would_share": true,
  "score": 8,
  "one_liner": "Book goes dark, our board goes dark. That snipe is dead. Just don't let a Mizzou line wander onto the Georgia game when The Odds API comes back.",
  "loved": ["Pulled game locks right away in the client and on the server, old numbers stay visible", "All three ways ESPN shows a pulled game (empty odds, no odds key, all OFF) lock", "Only a fresh DK line reopens it", "LSU vs Auburn the wrong way round now gets the right prices", "Odds API grading fallback stops wasting credits on games it doesn't know"],
  "issues": [
    { "severity": "major", "where": "reconcileEspnGames (Odds API hand-back)", "issue": "First ESPN-made game within 3 hours with matching mascots wins. Missouri @ Mississippi St folds into Auburn @ Georgia: two rows with the same id block the hand-back for the whole sport, or, if Georgia's line is pulled, Auburn reopens at Mizzou's +140", "fix": "Require a full-name match on at least one team, pick the best-scoring stand-in, never map two Odds API rows to one id" },
    { "severity": "minor", "where": "pairOrder / ourName", "issue": "Math.min makes a same-mascot pair tie when one name is a variant (Kansas St vs Kansas State, App State, UConn); the tie reads as 'not flipped', which swaps prices (K-State gets Arizona's -250), and ourName leaves the name unmapped", "fix": "Add the two teams' scores instead of taking the minimum (3 vs 2 in every case I tried)" },
    { "severity": "minor", "where": "oddsFromCompetition", "issue": "odds: [null] still throws and would kill the whole sport's backup sync", "fix": "(c?.odds || []).filter(Boolean)" }
  ],
  "previous_issues": [
    { "issue": "Game ESPN takes fully OFF keeps its old line, bettable, for up to 3 hours", "status": "fixed" },
    { "issue": "Same-mascot neutral-site matchups swap prices on reconcile and live mapping", "status": "partly" },
    { "issue": "Draw loss/push depends on odds at grading time", "status": "not fixed" },
    { "issue": "Odds API grading fallback can't match ESPN names and wastes credits", "status": "fixed" },
    { "issue": "Phones poll every 10 minutes on the backup", "status": "not fixed" },
    { "issue": "odds: [null] nit", "status": "not fixed" }
  ],
  "rooms_created": []
}
```
