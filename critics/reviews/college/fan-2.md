# Fan review, round 2 (college player props)

Checked the new tour (17, 19, 14/15, board, tickets, feed) and the live props for Texas @ Georgia and Wake Forest @ Miami.

**Fixed.** It's **Arch Manning** and **Gio Lopez** now, the names from TV and my fantasy app. Rosters and sides check out: Stockton, Frazier, Luckie for Georgia; Wingo, Cam Coleman, Raleek Brown for Texas; Mensah, Toney for Miami. The host tab says "North Texas @ UTSA", not "Green @ Roadrunners". The Simple slip is "Toledo win / Toledo Rockets @ Buffalo Bulls" with no "-105", then "Put in 25 → get 33 back". Positions are full words. Noon games say "Who scores today?" and 8 PM games say "tonight". It feels like it was made by someone who watches.

**Still off:**
- The Simple board still has "-305 / +245" in the corner of each team button. "10 → 13" already says it. That number is the last bit of gambler talk on my screen.
- The feed line "Carlos Hernandez 99+ receiving yards" has no school. With seven games on, I don't know whose guy that is. The props list does the opposite and repeats "North Texas" under every player, right below the North Texas header.
- Texas @ Georgia and Wake @ Miami are conference title games at neutral sites, so "@" is wrong. I know this was deferred. It's the one thing a Saturday fan would notice.

Nothing here would make me leave.

```json
{
  "critic": "fan",
  "approve": true,
  "would_play": true,
  "would_share": true,
  "score": 9,
  "one_liner": "A Saturday group chat where you pick who scores, Arch, Stockton, whoever, and it talks football, not sportsbook.",
  "loved": ["Real broadcast names (Arch Manning, Gio Lopez)", "Correct rosters and sides", "School names on the host tab", "Simple slip with no odds", "Positions in full words", "today/tonight matches kickoff"],
  "issues": [
    { "severity": "minor", "where": "Board (Simple)", "issue": "Team buttons still show '-305 / +245'", "fix": "Hide odds in Simple; keep them in Pro odds" },
    { "severity": "minor", "where": "Track feed", "issue": "Prop picks show no school/position ('Carlos Hernandez 99+ receiving yards')", "fix": "'Carlos Hernandez (Wake Forest WR)'" },
    { "severity": "minor", "where": "Player props", "issue": "School repeated under each player beneath the team header", "fix": "Show only the position there" },
    { "severity": "minor", "where": "Board", "issue": "Neutral-site title games shown as 'Texas @ Georgia' (deferred)", "fix": "'vs' plus an 'SEC Championship' tag" }
  ],
  "previous_issues": [
    { "issue": "Names didn't match ESPN/TV ('Archibald Manning')", "status": "fixed" },
    { "issue": "Host tab mascot fragments ('Green @ Roadrunners')", "status": "fixed" },
    { "issue": "Simple slip showed '· -105'", "status": "fixed" },
    { "issue": "Championship/rank tags", "status": "not fixed" },
    { "issue": "Bots reacting to fresh picks", "status": "not fixed" }
  ],
  "rooms_created": []
}
```
