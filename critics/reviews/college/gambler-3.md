# Gambler, round 3: college props

I checked dc09903 against real ESPN finals: GT @ UGA (401856760) and NBA 401910086. All 74 tests pass. I created no rooms.

**Round 2 issues**
- **No-stats voids: fixed.** Allen, Corbo, Gatling and Plummer were targeted with no catch and now grade as played: "no catches" wins, the over loses. Plummer's 32-yard catch wiped out by penalty grades as 0, which is correct. Scratched QB Haynes King goes to the host instead of a refund.
- **Wrong-player fallback: fixed.** An absent "Jordan Williams" now goes to the host.
- **QB names and the slip note: fixed.**

**Trying to break it**
- **Can a mention mark a scratched player as played?** Only through an unlisted namesake. Example: a scratched "Chris Corbo" on either team would ride GT's targeted "C.Corbo". The guard checks the box score, not the rosters. Rare.
- **Do no-trace legs get stuck?** No. The host sees them pre-marked 0, and room end refunds whatever is still pending.
- **TD props for mentioned players:** graded from the play-by-play as before. That's fine.
- **Penalties:** ESPN college puts the penalized player in parentheses, and those get stripped, so penalties never count as a mention. Nothing grades wrong; the host just gets more of these to decide.
- **NBA:** ESPN marks a suspended player "Suspension", but the regex only accepts "suspended", so that bet goes to the host. An inactive player who isn't on the injury report now needs the host too; before, both auto-refunded.

Nothing I found can be farmed.

```json
{
  "critic": "gambler",
  "approve": true,
  "would_play": true,
  "would_share": true,
  "score": 8,
  "one_liner": "College props grade like a real book now: shut-out guys lose, scratches go to the host.",
  "loved": ["Targeted-no-catch counts as played", "Namesake guard", "No-trace legs pre-marked for the host"],
  "issues": [
    { "severity": "minor", "where": "playMentions guard", "issue": "Namesakes off the box score can mark a scratched player as played", "fix": "Check both rosters too" },
    { "severity": "minor", "where": "participation", "issue": "'Suspension' isn't refunded", "fix": "Match /^suspen/" },
    { "severity": "minor", "where": "NBA grading", "issue": "Inactive players not on the injury report now need the host", "fix": "For NBA, treat missing from the box score as did not play" },
    { "severity": "minor", "where": "playMentions", "issue": "Penalized players are in parentheses, so penalties never count", "fix": "Keep the name after PENALTY" }
  ],
  "previous_issues": [
    { "issue": "No-stats auto-voids", "status": "fixed" },
    { "issue": "Wrong-player fallback", "status": "fixed" },
    { "issue": "Feed QB names", "status": "fixed" },
    { "issue": "Same-player slip note", "status": "fixed" },
    { "issue": "-115 juice", "status": "not fixed" }
  ],
  "rooms_created": []
}
```
