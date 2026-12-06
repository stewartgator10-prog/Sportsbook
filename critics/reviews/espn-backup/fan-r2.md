# Fan review, round 2: ESPN odds backup (PR #3)

**My major is fixed.** No game on the board shows "Who scores tonight?" or "Big nights" anymore, in Simple or in Pro odds. I checked the tour shots and then opened my own room (Critic Jordan, JX9NQ). Behind the scenes every NFL and NBA game got the "Player picks are taking the day off. Pick who wins, by how much, or the total instead." answer, so the buttons stayed hidden. If someone does get into the player panel, that message is the right one: it's honest that it's today, and it points me to what I can still do. No more "no lines posted yet" making me wait for something that isn't coming.

What's still there reads like football. Texans @ Steelers (SNF tag, 8:20) opens to "Texans win by 3+" / "Steelers win, or lose by 2 or less" and "37+ total points" / "36 or fewer". I don't need to know what -2.5 means. "Milwaukee @ Jazz" instead of "Bucks" made me blink, but I get why: the money in this app is called Bucks.

**Go live is gone, and that's better.** The 1:00 games just say "🔴 Live: 1:27 - 2nd · picks closed" with the score. No button leading to an empty screen. During the early window the Quick Calls ("Who scored the most recent touchdown?", "Saquon rushing yards: over or under 141.5?") are what keep me in it, and they still work.

**The pause tag.** I never saw it live today because the lines were fresh. From the code, Simple mode says "⏸ Picks paused while the odds update" and greys out the buttons. That's plain and I'd get it. "⏸ Lines updating" on the Pro side is fine for the line guy. If the feeds stay down all night, "while the odds update" sounds like it'll be back in a minute when it might not. Small thing.

**Small catches:**
- The hidden player-picks button only stays hidden for 30 minutes. After that it comes back on a phone that's been on the Board the whole time, until somebody taps it, gets "taking the day off" again, and it disappears for everyone. Over a three-hour Sunday, "Who scores tonight?" would keep popping back up every half hour and then vanish. That's the same tease I complained about, just less often.
- Hiding the button means a regular who played last week gets no explanation for why scorer picks are gone. One line at the top of the NFL board ("Player picks are off today, back next time") would answer it before anyone asks.
- Dolphins 10 → 114 vs Broncos -2000 still has no "why". Not touched this round.
- Live games still show the old pregame prices, faded: Patriots "10 → 45" while they're up 20-7. It's closed so it doesn't matter much, but a "pregame" label would stop a buddy asking "why's the team that's winning paying 45?"

**Would I play?** Yes. Picking winners, margins and totals, the Quick Calls during the game, and the race all work. Nothing on the screen promises something it can't deliver, except the button coming back every 30 minutes.

Room created: Critic Jordan, code JX9NQ.

```json
{
  "critic": "fan",
  "approve": true,
  "would_play": true,
  "would_share": true,
  "score": 8,
  "one_liner": "Pick who wins tonight's real games, by how much, high or low scoring, and race your buddies. Scorer picks are off today, but at least it doesn't pretend otherwise now.",
  "loved": [
    "No more dead 'Who scores tonight?' buttons when player picks are off",
    "'Player picks are taking the day off. Pick who wins, by how much, or the total instead.' is honest and tells me what to do",
    "Live games say 'picks closed' with the score instead of a Go live button that goes nowhere",
    "Spreads and totals in football words: 'Texans win by 3+', '37+ total points'",
    "Quick Calls keep the 1:00 games fun while the board is closed"
  ],
  "issues": [
    { "severity": "minor", "where": "Board: player-pick buttons (propsOff, 30-minute window)", "issue": "On a phone left on the Board, 'Who scores tonight?' / 'Big nights' comes back after 30 minutes and stays until someone taps it and gets 'taking the day off' again. Over a long Sunday it keeps teasing.", "fix": "Keep it hidden until a later check actually finds lines (re-check in the background), instead of showing it again when the timer runs out" },
    { "severity": "minor", "where": "Board header (NFL/NBA)", "issue": "With the buttons hidden, a regular gets no reason why scorer picks are missing tonight", "fix": "One line on the board: 'Player picks are off today. Pick winners, margins and totals.'" },
    { "severity": "minor", "where": "Stale tag: '⏸ Picks paused while the odds update'", "issue": "Sounds like it's back in a minute, even if the feeds stay down for hours", "fix": "Fine as is. If it has been paused a long time, maybe 'Picks paused: waiting on fresh odds'" },
    { "severity": "minor", "where": "Dolphins @ Broncos", "issue": "10 → 114 still looks like a typo with no reason given", "fix": "Short reason for huge favorites (QB out, etc.)" },
    { "severity": "minor", "where": "Live game cards", "issue": "Faded pregame payouts (Patriots 10 → 45 while up 20-7) look odd next to the score", "fix": "Label them 'pregame'" }
  ],
  "previous_issues": [
    { "issue": "Board: 'Who scores today?' / 'Big nights' promise player picks, then show 'no lines posted yet' when props are off", "status": "fixed" },
    { "issue": "Live games: 'Go live' button while live lines are unavailable", "status": "fixed" },
    { "issue": "Dolphins @ Broncos 10 → 114 looks like a typo", "status": "not fixed" }
  ],
  "rooms_created": ["JX9NQ"]
}
```
