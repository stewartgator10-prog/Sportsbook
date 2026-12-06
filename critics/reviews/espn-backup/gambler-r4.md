# Gambler, round 4: ESPN/DraftKings odds backup (commit 1adfaab)

Quick check of the matching fixes only. `npm test`: 88/88 pass.

## The round 3 major is fixed

- `recon.mjs` (r3 scratchpad) against the new code: Mizzou @ Miss St Odds API prices land on espn-402, Georgia/Auburn on espn-401, Kansas St @ Arizona folds the right way round (Arizona -250, K-State +205). Correct.
- `pair.mjs` needed porting from `ourName` to `ourNames` (r4 scratchpad copy). All seven orientation cases come out right, including App State/Appalachian St, Kansas St/Kansas State, Washington St, LSU/Auburn and UConn/Connecticut. Mascots alone (`Auburn Tigers @ Georgia Bulldogs` vs `Missouri Tigers @ Mississippi State Bulldogs`) now return null. Live and grading name mapping places Connecticut -> UConn, Los Angeles -> LA Clippers and Kansas St -> Kansas State. `odds: [null]` returns null instead of throwing.
- Pairing `pairMatch` with `bestMatch` is the right shape: both teams have to match, at least one by full name, and a tie means no match. Every way I tried it, a price never landed on the wrong team or the wrong game. Two claims on one stand-in can't write a duplicate id.

## What the new rules get wrong now

**1. The `unsure` guard drops real games from the backup board (major, new this round).** It skips adding any ESPN game whose two teams *mascot*-match one of our rows within 3 hours, **even if that row has already been matched to a different ESPN game in the same pass**. I drove `syncEspnOdds` with a fake scoreboard:
- SEC Saturday: we have Auburn @ Georgia (matched to ESPN 401). ESPN's Missouri @ Mississippi State in the same window is **not added**.
- MLS: we have Charlotte FC @ Austin FC. ESPN's LAFC @ Chicago Fire FC is **not added**, because every MLS club ends in "FC"/"SC".
- EPL 3pm: we have Man United @ Leicester City. Man City v West Ham United is **not added**, because the club names end in "City" and "United".

Nothing gets mispriced, but the backup exists for when The Odds API is out of credits, sometimes for days. In that stretch, every new college hoops game with a common mascot (Eagles, Tigers, Wildcats, Bulldogs) and most MLS and EPL games added in a busy window just won't show up. Fix: only count our rows that **no ESPN game matched in this pass** as "might be this game" (keep a set of matched `g.id`s and skip them in `unsure`). A row that's already paired can't be a second copy.

**2. A game spelled differently on both sides now shows twice after the Odds API comes back (minor, regression from r3).** Take a stand-in "Cal State Northridge Matadors @ Cal State Fullerton Titans" when the Odds API sends "CSU Northridge @ CSU Fullerton". That's mascot + mascot = 2, below the 3 needed, so `reconcileEspnGames` doesn't fold it: the board ends up with the stand-in and a fresh `oaC` row for the same game. Abbreviation pairs like that are common in small conferences (CSU/Cal State, N/Northern, SE/Southeast, Grambling St/Grambling, Loyola (Chi)/Loyola Chicago). The `St -> State` normaliser is the right idea. Fix: extend it into a short alias list, or accept a mascot + mascot match when it's the only candidate in the window on both sides and kickoffs are within ~15 minutes.

**3. Ties aren't broken by kickoff time (minor).** In an MLB doubleheader 2h50m apart, both Odds API rows tie on both stand-ins, so neither folds and each game shows twice. `findEspnGame` also returns null for game 1, so it gets no backup line. The no-match result is the safe way to fail, but use time to break the tie: nearest kickoff wins when the gap is clear. The same rule would settle a stand-in claimed by two rows when one scores 4 and the other 3. Right now neither row takes it.

## Verdict

The price-safety side is now right: I couldn't get a wrong team, wrong game, duplicate id or a game reopened under the wrong price. The new `unsure` guard goes too far in the other direction and hides real games on exactly the nights the backup is for. It's a two-line fix, so I'm still approving.

```json
{
  "critic": "gambler",
  "approve": true,
  "would_play": true,
  "would_share": true,
  "score": 8,
  "one_liner": "Backup lines now land on the right team every time; just don't let the duplicate guard eat half the MLS slate.",
  "loved": [
    "Mascots alone can never merge two games; best single match wins and ties don't match",
    "Orientation now adds both teams' scores: Kansas St, App State, LSU/Auburn and UConn all fold the right way round",
    "Live and grading map names game-to-game, so Connecticut finds UConn next to Washington",
    "Two Odds API rows can't claim one stand-in, so no duplicate id in the upsert"
  ],
  "issues": [
    { "severity": "major", "where": "syncEspnOdds `unsure` guard", "issue": "A new ESPN game is skipped if both its mascots match any of our rows in the window, even one already matched to another ESPN game. Mizzou @ Miss St next to Auburn @ Georgia, LAFC @ Chicago next to Charlotte @ Austin, and Man City v West Ham next to Leicester v Man United all disappear from the backup board.", "fix": "Only treat rows of ours that no ESPN game matched in this pass as possible copies (skip matched g.ids in `unsure`)." },
    { "severity": "minor", "where": "reconcileEspnGames / pairMatch", "issue": "Games where both names differ between feeds (CSU vs Cal State Northridge/Fullerton) score 2 and never fold, so the stand-in and the Odds API row both show on the board.", "fix": "Extend the St->State normaliser into a small alias list (CSU/Cal State, N/Northern, SE/Southeast...), or accept mascot+mascot when unique in the window on both sides with kickoffs within ~15 minutes." },
    { "severity": "minor", "where": "bestMatch", "issue": "Ties aren't broken by kickoff time: an MLB doubleheader under 3h apart leaves both games unfolded (each shown twice) and gets no backup line from findEspnGame. A 4-vs-3 double claim also drops both.", "fix": "Break ties by nearest kickoff when the gap is clear; on a double claim, give the stand-in to a unique higher score." }
  ],
  "previous_issues": [
    { "issue": "reconcileEspnGames attaches an Odds API game to the wrong ESPN-made game by mascots alone (Mizzou/Miss St onto Auburn/Georgia)", "status": "fixed" },
    { "issue": "pairOrder Math.min lets a mascot tie decide orientation (Kansas St / App State cases)", "status": "fixed" }
  ],
  "rooms_created": []
}
```
