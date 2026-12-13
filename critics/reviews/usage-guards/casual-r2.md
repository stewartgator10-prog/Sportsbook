# Casual (Priya): usage guards, PR #4, round 2

I opened two rooms on the preview at about 10:35 PM Eastern on Saturday, both named "Critic Priya": a UFC-only room (Q25DG) and a default NFL / College / NBA room (LH6Z8).

**UFC night (Q25DG):** this is better. The two fights left, Pereira @ Pavlovich and the main event Lopes @ Oliveira, now say **"No picks on this one today"** in a yellow tag. That's plain English and it doesn't make me sit there waiting for something to "update". The buttons on those cards are greyed and dark, and they look even more "off" than the live fights. I tapped one anyway and nothing happened: no bet slip, and the button is disabled. Both of my round-1 findings are fixed.

What's still off is that the room as a whole has nothing for me to do. All 12 fights are either "Live · picks closed" or "No picks on this one today", so a friend who texts me this link gets a whole page of grey. Nothing at the top says "UFC picks are off until Jan 1", so I'd scroll through all 12 to find that out. The banner still says **"Ends when Diego Lopes @ Charles Oliveira goes final"**, which is a fight nobody can pick. My round-1 fix asked for this ("don't set the room's end on a locked game"), and it wasn't in the round-2 changes. The host could also pick UFC on the home page with no hint that it's empty right now.

**Default night (LH6Z8):** the only game left tonight is Hawks @ Trail Blazers. It's already on and says "Live · live picks off today", which is clear, so tonight just ran out of games. That's normal late on a Saturday and not this PR's fault. The new note above it says "🏈 Player picks (who scores, yards, points) are back Jan 1. Pick who wins, by how much, or the total for now." Giving a date is good, because now I know it's not broken. But it has a football and "yards" on a basketball-only board, and it tells me to "pick who wins… for now" when the only game is closed. That sends me looking for a button that isn't there. "The total" is also a betting word I wouldn't know.

**For the dev (not a Priya thing):** `src/components/Board.jsx` passes `frozen={frozen.includes(g.sport_key)}` twice to `SimpleCard` (lines ~466–467). It's harmless because the last one wins, but a linter will flag it.

**Would I play?** Yes, on a football or basketball night when games haven't started yet. On a UFC night it no longer looks broken, it just looks empty. That's an honest answer, but it's still nothing to do.

Rooms created: Q25DG, LH6Z8. I couldn't close them because my browser seats were gone, so they need cleanup.

```json
{
  "critic": "casual",
  "approve": true,
  "would_play": true,
  "would_share": true,
  "score": 7,
  "one_liner": "Tap a team, see what you'd win. When something's off it now says so in plain words, but don't bother with UFC until January.",
  "loved": ["'No picks on this one today' is plain and honest, no more waiting for odds to 'update'", "Paused fight buttons are greyed and actually do nothing when tapped", "'Player picks are back Jan 1' gives me a date, so I know it's not broken", "'Live picks off today' is clearer than just 'closed'"],
  "issues": [
    { "severity": "major", "where": "UFC room: banner and top of board", "issue": "Every fight is closed or 'No picks on this one today', so the whole room has nothing to do. The banner still says the night ends on Lopes @ Oliveira, a fight nobody can pick. I'd have to scroll all 12 cards to work out that UFC is just off.", "fix": "Put one notice at the top like 'UFC picks are off until Jan 1', don't end the room on a fight with no picks, and warn the host (or grey the UFC chip) on the home page while it's off" },
    { "severity": "minor", "where": "Board, player-picks notice", "issue": "It has a football and 'yards' on a basketball-only board, and says 'pick who wins… for now' when the only game is already closed. 'The total' is also betting jargon.", "fix": "Match the emoji and examples to the sports on the board, say 'high or low scoring' instead of 'the total', and leave out the 'pick … for now' line when nothing is open" },
    { "severity": "minor", "where": "src/components/Board.jsx, SimpleCard props", "issue": "The frozen prop is passed twice (copy-paste leftover)", "fix": "Delete the duplicate line" }
  ],
  "previous_issues": [
    { "issue": "UFC fights said 'Picks paused while the odds update' forever, and the room ends on a fight nobody can pick", "status": "partly" },
    { "issue": "Paused cards looked brighter than closed ones, so they looked tappable", "status": "fixed" }
  ],
  "rooms_created": ["Q25DG", "LH6Z8"]
}
```
