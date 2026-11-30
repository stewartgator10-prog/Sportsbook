# Round 1 → Round 2 plan

| Critic | Score | Approves |
|---|---|---|
| Gambler (Marcus) | 7 | yes |
| Fan (Jordan) | 5 | no |
| Casual (Priya) | 4 | no |

**The common thread:** the brand, characters, items and join flow land with everyone. The
moment you have to *play*, the app speaks sportsbook. The fix is layers: plain words and
"who wins?" up front for the Fan and Casual, with the real numbers kept visible (small) and a
**Pro view** one tap away so the Gambler loses nothing.

## Build in round 2
1. **Plain-words board (Fan/Casual blocker).** Each game opens with a matchup header and a big
   "Who wins?" pair of team buttons that say "Bet 10 → win 23". "With the points" and "Total
   points" follow in plain sentences ("Panthers win, or lose by 3 or less"; "44+ total points").
   Odds stay as small text. A **Simple / Pro** toggle remembers the choice; Pro is the current
   dense grid.
2. **Plain-words labels everywhere** (slip, tickets, feed): "Rockets to win", "Wizards +3.5
   (win or lose by 3 or less)", "Over 213.5 total points", "Mayfield throws 2+ TDs".
3. **Slip:** "You picked … Bet 25 → get back 64 if it hits", whole Bucks, no pre-filled
   stake, "All in" becomes "Max".
4. **Race:** rank by Bucks plus what's riding, show riding Bucks as neutral "in play", lanes in
   rank order, your own lane highlighted.
5. **First step:** after the tutorial, a "Make your first pick" call to action until you've
   made one.
6. **Tutorial rewrite:** short plain cards; parlays and live betting become tips for pros.
7. **"What do these numbers mean?"** sheet from the board and the "?" button.
8. **Player props:** a big "Who scores tonight?" entry that opens in view, grouped by team,
   position shown when the feed has it, injury tag spaced, plain phrasing, prices rounded to
   ladder steps (Gambler).
9. **Quick Calls on by default** when hosting.
10. **Party wording:** "opened the book" → "started game night", "Bad beat incoming" chip →
    "Sweating it", and no "bankroll" / "cash window" in the UI.
11. **Feed:** compact one-line bot tickets, so chat, items and reactions stand out.
12. **Gambler fixes:**
    - The clock defaults to "until tonight's last game ends".
    - Live legs void on any big play (20+ yard gain or a change of possession), not just
      scores and turnovers.
    - Prop prices are rounded to standard ladder steps.
13. **Small fixes:**
    - Hide sport chips with no games.
    - A neutral calendar icon (no stray date).
    - Label the item slot.
    - "Today" is the US day even on a UTC browser.

## Deferred (bigger features, after the experience works for all three)
- NBA live windows and NBA player props (Gambler).
