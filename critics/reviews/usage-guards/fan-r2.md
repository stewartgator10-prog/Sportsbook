# Fan review, round 2: usage guards (PR #4)

**Jordan, the Fan.** Last round I said the two most "football" parts of the app, TD scorer picks and live picks, vanished without a word. This round I checked whether the board says something now. It's Saturday night, 10:30 ET. I hosted a room on the preview ("Critic Jordan", code **M7LQ3**) with the default sports plus UFC, on an iPhone-sized screen in New York time. I looked at Simple and Pro odds, and I read the board code that puts those words on screen. No NFL today, so I couldn't sit on a Sunday board. I checked in the code that NFL gets the same treatment.

## Were my two complaints fixed?

**Player picks: fixed.** Right under "Tonight's games" there's a dashed gold box: "🏈 Player picks (who scores, yards, points) are back Jan 1. Pick who wins, by how much, or the total for now." That's what I asked for. It gives the real date, not "taking the day off", and it tells me what I *can* do. I'd read it, shrug, and pick the Panthers to cover instead of thinking the app is broken. It shows in Pro odds too. It's still three Sundays of fantasy playoffs without TD scorer picks, but now I know, and Jan 1 is right there.

**Live games: fixed.** The Hawks @ Trail Blazers game, live right now, reads "🔴 Live · live picks off today" (Pro odds says "live betting off today"). The UFC fights still say "picks closed", which is right because fights never had live picks. NFL is in the same live list as NBA, so tomorrow at 1:00 it'll read "Live: Q2 · live picks off today". That tells me it was turned off on purpose, not broken. I'd have liked "Quick Calls are still on" next to it, but that's me being greedy.

## New things I noticed

- **Football emoji and "yards" on a night with no football.** Tonight's board is NBA and UFC only, but the box leads with 🏈 and "yards". Tomorrow it'll be perfect. Tonight it reads like it was written for a different board. Small, but a fan notices.
- **"or the total"** is the one bit of betting talk in the box. On the card itself that pick is called "High scoring or low scoring?", so the box should use the same words.
- **The UFC main card is greyed out.** Pereira vs Pavlovich (10:45) and the main event, Lopes vs Oliveira (11:15), say "No picks on this one today". They still show prices on greyed buttons, and the room banner says it ends when Lopes-Oliveira goes final. So the fight the whole night is built around is the one I can't pick, and unlike player picks there's no "back on ___". The greying does read as "don't tap", which is better than a button that looks live. I'm a football guy, so it's not my hill, but my UFC buddy would ask why.
- From reading the code: in `src/components/Board.jsx` around lines 466-467, the Simple card gets `frozen={...}` twice, one line badly indented. It does nothing on screen. Someone just pasted it twice.

## Verdict
Both of my round-1 problems are fixed, and the wording is plain football talk with a real date. The board tells me what's off and what I can still do. The remaining stuff is polish: the notice wording for non-football nights, and the UFC main card having no explanation.

Room I created (named "Critic Jordan", please delete): **M7LQ3**.

```json
{
  "critic": "fan",
  "approve": true,
  "would_play": true,
  "would_share": true,
  "score": 8,
  "one_liner": "Board still works and now it's straight with you: TD scorer picks are back Jan 1, live picks are off for now, so go pick who wins and who covers.",
  "loved": [
    "The 'Player picks are back Jan 1' box: real date, plain words, and it tells me what I can still pick",
    "'Live · live picks off today' on games in progress, so a dead board at kickoff reads as on purpose instead of broken",
    "UFC fights still say 'picks closed', not 'live picks off', so it's not pretending fights ever had live picks",
    "Paused cards are greyed, so I don't tap a dead button"
  ],
  "issues": [
    { "severity": "minor", "where": "Board, player picks notice", "issue": "On a night with no football (NBA + UFC tonight) the notice still leads with a football emoji and mentions 'yards', so it reads like it was written for a different board.", "fix": "Base the emoji and examples on what's on the slate: football on NFL/college nights, basketball and 'points, rebounds, 3s' on NBA-only nights." },
    { "severity": "minor", "where": "Board, player picks notice", "issue": "'or the total' is betting talk. The card itself calls that pick 'High scoring or low scoring?'.", "fix": "Say 'Pick who wins, by how much, or high/low scoring for now.'" },
    { "severity": "minor", "where": "Board, UFC main card", "issue": "Pereira-Pavlovich and the main event Lopes-Oliveira say 'No picks on this one today' with prices still showing on greyed buttons. The room ends on that main event, and unlike player picks there's no 'back on ___' or reason.", "fix": "Give fights with no lines the same kind of honest line as player picks (why, and when they're back), and hide the dead prices." },
    { "severity": "minor", "where": "src/components/Board.jsx ~466-467 (SimpleCard props)", "issue": "The frozen prop is passed twice to SimpleCard, one copy badly indented. It doesn't show on screen but it's a copy-paste leftover.", "fix": "Delete the duplicate line." }
  ],
  "previous_issues": [
    { "issue": "Player picks ('Who scores today?') vanished silently when the feeds were out, with no date for when they'd be back", "status": "fixed" },
    { "issue": "Live games just said 'picks closed' with no hint that live picks were turned off rather than broken", "status": "fixed" }
  ],
  "rooms_created": ["M7LQ3"]
}
```
