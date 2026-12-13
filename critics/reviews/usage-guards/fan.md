# Fan review: usage guards (PR #4)

**Jordan, the Fan.** I don't care how the credits get counted. I care whether my Sunday board still works. No tour this round, so I hosted rooms on the preview, read the Sunday NFL slate straight from the shared games table, and read the parts of the diff that show up on screen.

## What I'd notice on a Sunday

**The board itself: good.** All 14 Sunday games (Bucs-Ravens through Bills-Packers, plus Steelers-Jags on Monday) have fresh lines from ESPN/DraftKings, updated within the last few minutes. Each one has who wins, win by how much, and high or low scoring. Picking the Panthers or the Bills works the same as last week. I'd never know the lines came from a different place, and I shouldn't have to.

**Next week's games locking at 12 hours instead of 3:** I never see this. A room only shows today's games, and next week's slate isn't on the board at all right now because the paid feed is empty. It doesn't hurt anything.

**Player picks ("Who scores today?") are just gone.** This is the one that stings. Anytime TD scorer is my favorite thing in the app: I know Bijan's going to punch one in. The board checks props for every game as soon as it loads. When the feeds are out, the "Who scores" button quietly disappears. I never saw the "taking the day off" message because the button was already gone before I could tap it. So there's no explanation. The thing I came for just isn't there, and I'd assume the app is broken or that props are for some other sport. Also, `/api/health` says both feeds reset on **January 1**. That's three more NFL Sundays, and it's fantasy playoffs. "Taking the day off" is the wrong wording when it's really "off until New Year's".

**"Go live" is gone too, with no reason given.** Once the 1:00 games kick off they read "Live: Q2 · picks closed" until the final. Hiding the button is better than one that spins and fails. But last week I could re-open picks mid-game, and now the board goes dead at kickoff with no word about why. From 1:00 until the Sunday night game ends, the board is just scores and nothing to tap. Quick Calls, items and the race still carry the afternoon. That's fine, but I'd want to be told.

## Verdict
The plumbing is right, and the board still makes sense to someone who watches every week. The fan-facing gap is the silence: the two most "football" parts of the app (TD scorers and live picks) vanish without a word for the rest of the regular season. One honest line on the board would fix most of that.

Rooms I created (all named "Critic Jordan", please delete): CXRYK, N4E2Y, THB8J, HB3JH. N4E2Y and THB8J came from attempts to open a Sunday room early that never reached the board. The server correctly refused to set a Sunday game day on Saturday night.

```json
{
  "critic": "fan",
  "approve": true,
  "would_play": true,
  "would_share": true,
  "score": 7,
  "one_liner": "Sunday board still works fine, every game priced and easy to pick. Just don't expect TD scorer picks or live picks until New Year's, and the app won't tell you why.",
  "loved": [
    "All 14 Sunday NFL games priced fresh from ESPN/DraftKings with who wins, by how much, and high/low scoring, same as before",
    "Hiding 'Go live' beats a button that spins and fails",
    "The 12-hour lock for far-off games never touches a one-night room"
  ],
  "issues": [
    { "severity": "major", "where": "Board, NFL game cards (player picks)", "issue": "When the feeds are out, the 'Who scores today?' button disappears from every game as soon as the board loads, so the 'taking the day off' message is never seen. With both feeds reset on Jan 1, TD scorer picks are gone for three NFL Sundays (fantasy playoffs) with no explanation.", "fix": "Leave one line on the board or a greyed button on NFL cards, e.g. 'TD scorer picks are back Jan 1. Pick who wins or by how much for now.' Use the real reset date instead of 'the day off'." },
    { "severity": "minor", "where": "Board, games in progress", "issue": "With 'Go live' hidden, live NFL games just say 'picks closed' from kickoff to the final, with no hint that live picks were turned off for today rather than broken.", "fix": "Add a short note on the live strip, e.g. 'Live picks are off today. Quick Calls and items are still on.'" }
  ],
  "previous_issues": [],
  "rooms_created": ["CXRYK", "N4E2Y", "THB8J", "HB3JH"]
}
```
