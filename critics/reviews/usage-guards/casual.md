# Casual (Priya): usage guards, PR #4

**Normal night (NFL / College / NBA, the default):** I hosted "Critic Priya" (7KY4H). The board is one game, Hawks @ Trail Blazers, with two big buttons: "Hawks 10 → 20" and "Trail Blazers 10 → 19". I can play it right away and nothing looks broken. Tomorrow's 14 NFL games and the NBA games all have fresh lines, so Sunday looks fine. I didn't see any "Go live" button because nothing was on yet, and I didn't see "taking the day off" either, because the NBA game has no player-picks row. That copy reads friendly and it tells me what to do instead. That's the right idea.

**UFC night:** this is where it reads as broken. I turned on UFC (ZRASP). Nine fights are "Live · picks closed". The three that are left, including the main event, all say "⏸ Picks paused while the odds update". Their lines are 7 days old, The Odds API is out until Jan 1, and ESPN doesn't cover MMA. So the odds aren't going to update tonight. "While the odds update" sounds like it'll be back in a minute. I'd keep refreshing, then ask my partner why the app is broken. The room banner also says "Ends when Diego Lopes @ Charles Oliveira goes final", which is a fight I can't pick. The paused cards also look brighter than the closed ones, so they look tappable when they're not. This didn't start with this PR, because the feed was already dry. But this PR is the one that decides what "out" looks like, so it owns the wording.

**Would I play?** Yes, on a football or basketball night. On a UFC night with a dry feed, there's nothing for me to do.

Rooms: 7KY4H, ZRASP. I couldn't close these myself because the browser seats were gone, so they need cleanup.

```json
{
  "critic": "casual",
  "approve": true,
  "would_play": true,
  "would_share": true,
  "score": 7,
  "one_liner": "Football and basketball nights still work: tap a team and see what you'd win. Just don't pick UFC tonight.",
  "loved": ["Default board is still one tap per team with 10 → 20 payouts", "'Player picks are taking the day off… pick who wins instead' is friendly and tells me what to do", "Sunday NFL lines are all fresh, so nothing looks broken"],
  "issues": [
    { "severity": "major", "where": "Board, UFC room tonight", "issue": "Every fight I can still pick says 'Picks paused while the odds update', but nothing will update until the feed resets Jan 1. It reads as broken and leaves me nothing to do. The room also 'ends' on a fight nobody can pick.", "fix": "When a provider is paused, say 'No picks for this fight tonight' (or hide those games and the UFC chip), and don't set the room's end on a locked game" },
    { "severity": "minor", "where": "Board, paused cards", "issue": "Paused cards look brighter than the closed ones, so the team buttons look tappable when they're not", "fix": "Grey paused buttons the same way as closed ones" }
  ],
  "previous_issues": [
    { "issue": "Empty, jargony 'No lines posted yet for the props the host picked' message", "status": "partly" }
  ],
  "rooms_created": ["7KY4H", "ZRASP"]
}
```
