# Fan review: ESPN odds backup (PR #3)

**Games look right.** It's a real Sunday: the 1:00 games are live with scores and clocks, the 4:05 and 4:25 games follow, and Texans @ Steelers is tagged Sunday Night at 8:20. The NBA runs into the evening. The favorites match my gut (Broncos, Bills, Vikings, Knicks, Nuggets), and "10 → 45 if the Patriots win" still needs zero jargon.

Odd one: Dolphins 10 → 114 against Broncos -2000. Twenty to one in the NFL looks like a typo. If it's real, give me one line of why (QB out?).

**Off without props:** every NFL game still shows a bright "Who scores today?" button, and every NBA game shows "Big nights". Tap one and it says "No lines posted yet." That sounds like later, but the picks aren't coming today. Picking the TD scorer is my favorite part, so it feels like a broken promise. Hide the buttons or say "Player picks are off today."

The 1:00 games show "Go live". The plan says live lines need the paid feed, which is down. If so, the button shouldn't lead to an empty screen.

**Would I play?** Yes. Picking winners and the race still work, and the lines are fresh.

```json
{
  "critic": "fan",
  "approve": true,
  "would_play": true,
  "would_share": true,
  "score": 7,
  "one_liner": "Pick who wins tonight's real games and race your buddies. No scorer picks today though.",
  "loved": ["Real Sunday slate, right times, SNF tag", "Favorites make football sense", "Plain '10 → 45' payouts"],
  "issues": [
    { "severity": "major", "where": "Board: 'Who scores today?' / 'Big nights'", "issue": "Promises player picks, then shows 'no lines posted yet' when props are off", "fix": "Hide them or say 'Player picks are off today'" },
    { "severity": "minor", "where": "Live games: 'Go live'", "issue": "Live lines need the paid feed, which is down", "fix": "Disable or label the button when live lines are unavailable" },
    { "severity": "minor", "where": "Dolphins @ Broncos", "issue": "10 → 114 looks like a typo", "fix": "Short reason for huge favorites" }
  ],
  "previous_issues": [],
  "rooms_created": []
}
```
