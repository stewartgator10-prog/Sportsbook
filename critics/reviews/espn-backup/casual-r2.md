# Casual (Priya): ESPN backup, PR #3, round 2

**My note from last time:** Fixed in what I can see. In the new tour, and in my own room, no game has a "Who scores today?" row, so there's no empty jargon message to tap into. If someone does open player picks while the feeds are down, the new line is "Player picks are taking the day off. Pick who wins, by how much, or the total instead." That's friendly, it doesn't blame the host, and it tells me what to do instead. The other case, "No player picks posted for this game yet. Check back closer to kickoff.", is fine too. One leftover: the old line "No lines posted yet for the props the host picked." is still in the app as a fallback (PlayerProps.jsx, line 196). It just shows up less often now. I'd swap it for the new wording so I never see it again.

**The pause tag ("⏸ Picks paused while the odds update"):** I didn't see one. Every game in the tour had fresh lines, so I'm going by the wording. It works for me. "Picks paused" is the important part, and I get it right away: not this one, not right now. Nobody thinks I broke something. I sort of know "odds" means the numbers. The pause symbol matches the greyed-out buttons. Two small things:
- It doesn't say when picks come back. If I'm on the couch, I want "back soon" or "try another game". Otherwise I keep tapping a grey button and feel dumb.
- If the backup goes stale for everything, the whole board could turn into grey, paused cards. I'd also be scrolling past a stack of live, closed games before I find anything I can tap. The cards I can actually pick should go first.
- Pro odds says "⏸ Lines updating" instead. I'd never use Pro, so that's fine.

**Still bugging me from round 1:** The board still opens with a big yellow Quick Call card on top, then three greyed-out live games, then something I can actually pick (Texans @ Steelers). The tour's "pick + slip" step got skipped this time because the card was in the way of the first pick button. That's my round 1 complaint again. It's not this PR's fault, but it's the first thing a new friend sees.

**Would I play?** Yes. Tapping a team and seeing "10 → 18" is still all I need. I still can't tell anything about the backup changed, and that's the point.

Rooms: DN2WJ ("Critic Priya").

```json
{
  "critic": "casual",
  "approve": true,
  "would_play": true,
  "would_share": true,
  "score": 7,
  "one_liner": "Tap a team, see what you'd win, root for your long shot. When a game can't be picked it just says 'paused', no scary stuff.",
  "loved": ["Player picks hide instead of showing an empty, jargony box", "'Taking the day off' message says what to do instead", "'Picks paused' is plain and doesn't blame anyone", "10 → 18 payouts", "Nothing about the backup is visible to me"],
  "issues": [
    { "severity": "minor", "where": "Player picks panel (PlayerProps fallback text)", "issue": "Old line 'No lines posted yet for the props the host picked.' is still the fallback when a game has no player lines; it's jargon and sounds like the host's fault", "fix": "Use the new wording there too: 'No player picks for this game yet. Pick who wins instead.'" },
    { "severity": "minor", "where": "Board, paused game tag", "issue": "'Picks paused while the odds update' doesn't say when they come back, and paused cards look just like closed live games", "fix": "Add 'back soon', and sort cards you can pick above paused and live ones" },
    { "severity": "minor", "where": "Board on arrival", "issue": "Quick Call card and greyed-out live games come before anything you can pick; the tour's pick step got blocked again", "fix": "Show games you can pick first; start Quick Call collapsed" }
  ],
  "previous_issues": [
    { "issue": "Who scores today? row showed an empty, jargony message that blamed the host", "status": "fixed" },
    { "issue": "Locked live games first; Quick Call card covers picks", "status": "not fixed" }
  ],
  "rooms_created": ["DN2WJ"]
}
```
