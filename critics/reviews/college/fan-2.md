# Fan review, round 2 (college player props)

Checked the new tour (17 props, 19 host tab, 14/15 slip, plus board, tickets, feed) and pulled live props for Texas @ Georgia and Wake Forest @ Miami.

**What's fixed.** It's **Arch Manning** now, and **Gio Lopez** for Wake. Those are the names on the broadcast and in my fantasy app, so the "who is this?" moment is gone. Rosters look right too: Stockton, Frazier, Bo Walker, Luckie for Georgia; Wingo, Cam Coleman, Raleek Brown for Texas; Mensah, Toney, Fletcher for Miami. Teams are on the correct side. The host tab lists "North Texas @ UTSA", "Wake Forest @ Miami", "Texas @ Georgia". No more "Green @ Roadrunners". The Simple slip says "Toledo win / Toledo Rockets @ Buffalo Bulls" with nothing like "-105" under it, and the payout is just "Put in 25 → get 33 back". Positions are spelled out ("Running back · North Texas", "Tight end"). Noon games say "Who scores today?" and 8 PM games say "Who scores tonight?". Small things, but they make it feel like it was built by someone who watches.

**Still a bit off:**
- On the Simple board, every team button still has a small "-305 / +245" in the corner. "10 → 13" already tells me everything. That number is the one piece of gambler talk left on the screen I'm supposed to be comfortable on.
- In props, every player row repeats the school ("Running back · North Texas") right under a big "North Texas" header. That's extra noise. The opposite problem shows up in the feed: "Vibes Vince: Carlos Hernandez 99+ receiving yards" has no school at all. With seven games on, I'd like "Carlos Hernandez (Wake Forest WR)" in the feed, and no repeated school in the props list.
- Texas @ Georgia is the SEC title game in Atlanta, and Wake @ Miami is the ACC title game. "@" makes it look like a home game. I know championship tags were pushed to later. I'm mentioning it because Saturday is the day it matters.

Nothing here makes me bounce. The names were what would have made the props feel fake, and that's fixed.

```json
{
  "critic": "fan",
  "approve": true,
  "would_play": true,
  "would_share": true,
  "score": 9,
  "one_liner": "It's a group chat for Saturday where you pick who scores, Arch, Stockton, whoever, and it talks like a football fan, not a sportsbook.",
  "loved": ["Real broadcast names: Arch Manning, Gio Lopez", "Rosters and home/away sides are correct for Texas-Georgia and Wake-Miami", "Host tab uses school names", "Simple slip shows just 'Put in 25, get 33 back'", "Positions in full words", "'today' vs 'tonight' matches kickoff time"],
  "issues": [
    { "severity": "minor", "where": "Board (Simple)", "issue": "Team buttons still show '-305 / +245' in the corner next to '10 → 13'", "fix": "Hide the odds number in Simple mode; leave it in Pro odds" },
    { "severity": "minor", "where": "Track feed", "issue": "Bot/friend prop picks show the player name with no school or position ('Carlos Hernandez 99+ receiving yards')", "fix": "Add school and position to feed lines, e.g. 'Carlos Hernandez (Wake Forest WR)'" },
    { "severity": "minor", "where": "Player props list", "issue": "Each player repeats the school right under the team header", "fix": "Show just the position under a team header" },
    { "severity": "minor", "where": "Board", "issue": "Conference title games show as 'Texas @ Georgia' as if one team is home (deferred, noted again)", "fix": "Neutral-site 'vs' plus an 'SEC Championship' tag" }
  ],
  "previous_issues": [
    { "issue": "Player names didn't match ESPN/TV ('Archibald Manning')", "status": "fixed" },
    { "issue": "Host tab game names used mascot fragments ('Green @ Roadrunners')", "status": "fixed" },
    { "issue": "Simple slip subtitle showed odds ('· -105')", "status": "fixed" },
    { "issue": "Championship/rank tags", "status": "not fixed" },
    { "issue": "Bots reacting to fresh picks", "status": "not fixed" }
  ],
  "rooms_created": []
}
```
