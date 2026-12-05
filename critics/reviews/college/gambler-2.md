# Gambler, round 2: college props

I checked live props for all five college games, the grading code, a real ESPN box score (GT @ UGA, 401856760) and the tests (14/14 pass). I created no rooms.

**Round 1 issues**
- **Names: fixed.** Props show "Arch Manning" and "Gio Lopez", with the feed name kept. Grading tries the exact name, then last name + initial ("Dwight Phillips" found "Dwight Phillips Jr.").
- **Same-player SGP: fixed.** Loftin no catches (+140) + under 4.5 yds (-110) pays 2.4. Client and SQL agree, and Vikings ML/-10.5/Over is still +252.
- **+100 placeholders: filtered.** Every +100 left (Loftin 4.5 yds +100/-110) has a juiced price on the other side, so none is free money.

**New**

1. **BLOCKER: "No stats in the box score" counts as did-not-play and refunds the bet.** ESPN's college box score only lists a player in a category where he recorded a stat. In GT @ UGA, Georgia Tech has two receivers listed. A TE who plays and catches nothing doesn't show up, so the bet auto-voids. Loftin no catches almost never cashes; it refunds. Loftin over 4.5 rec yds at +100 refunds if he's shut out and wins on nearly any catch. Every fringe-guy over and TD longshot becomes a freeroll, and a sharp will farm it.

2. **MAJOR: The initial fallback grades the wrong player.** `rowsFor` doesn't check team, and it searches defensive rows too. An absent "Jordan Williams" matched Georgia LB Justin Williams, and his under 0.5 rec graded **won**, with the reason "finished with 0 receptions". That bet should void.

3. **MINOR:** The game card still says "Archibald Manning" and "Giovanni Lopez". `qb()` in `withMatchup` reads `props`, not the renamed `out`.

4. **MINOR:** Same-player combos that aren't implied pay only the riskier leg. "Frazier TD + 50.5 rush yds" pays the +150 TD price for extra risk, and the slip never says so.

5. **MINOR:** Yardage props are -115/-115 nearly everywhere. That's heavy juice.

Both round-1 fixes are real. The void rule is the bigger hole, and I missed it last time.

```json
{
  "critic": "gambler",
  "approve": false,
  "would_play": true,
  "would_share": true,
  "score": 7,
  "one_liner": "Real college prices, right names now, and SGPs that don't print money. But a shut-out guy refunds your over, so someone will farm it.",
  "loved": ["ESPN names on props", "Implied same-player legs priced as one, client and server agree", "Hold check removes the placeholder +100s", "Slip and ticket totals match"],
  "issues": [
    { "severity": "blocker", "where": "Grading: didNotPlay / statPass", "issue": "A player who played with no box-score stats is auto-voided: fringe overs and TD longshots freeroll, and 'no catches' rarely cashes", "fix": "Not in the box score and not listed Out means zero stats (or ask the host); void only when he's Out or inactive" },
    { "severity": "major", "where": "Grading: rowsFor", "issue": "Last name + initial matches across teams and defensive rows, so it grades the wrong player", "fix": "Limit the fallback to the bet's team and offensive categories" },
    { "severity": "minor", "where": "Game card matchup", "issue": "Feed QB names still shown", "fix": "Use the renamed props (out) in qb()" },
    { "severity": "minor", "where": "Same-player SGP", "issue": "Non-implied combos pay only the riskier leg, and the slip doesn't say so", "fix": "Correlation-adjust these, or label them on the slip" },
    { "severity": "minor", "where": "Yardage props", "issue": "-115/-115 juice", "fix": "Snap to -110 when that's the market" }
  ],
  "previous_issues": [
    { "issue": "Feed names void at grading", "status": "fixed" },
    { "issue": "Same-player SGP stacking", "status": "fixed" }
  ],
  "rooms_created": []
}
```
