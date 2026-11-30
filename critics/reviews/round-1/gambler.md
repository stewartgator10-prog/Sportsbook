# Marcus (the Gambler): Round 1 review

Score 7/10. Approves: yes (would play, would share).

> "Play-money book that actually gets the math right: real lines, honest SGP pricing, your buddies' tickets in the feed with bots roasting them. Just set the clock yourself and don't expect live hoops."

## What he verified
- **Payouts:** every payout he checked was right to the cent: singles, parlays, decimal stakes and -700 favorites.
- **SGP pricing:** it handles correlation like a real book (ML+spread count as one leg, correlated TD props are trimmed). Taking the opposite side swaps the leg, and the ticket shows the combined American price.
- **Speed:** a 3-leg ticket takes about 4 seconds.
- **Props:** real MNF TD and yardage props, with injury filtering and box-score grading.
- **Feed:** everyone's tickets show with reactions, and the bots roast your actual bet.

## Major
- **Game clock:** it starts when the room is created, not at the games. An afternoon room ends before tip-off, and a room opened at 7 ends mid-MNF and refunds the tickets that matter.
  *Fix:* default to ending when the last game goes final, or start the clock at first kickoff. Show the end time and warn when it cuts off a game.
- **NBA live betting:** there isn't any.
  *Fix:* add live windows for NBA/NCAAB.
- **Player props:** NFL only, with no NBA points/rebounds/assists/3PM and no NFL receptions.
- **Frozen live price:** it can be exploited. A big gain that isn't a score or turnover inside the 90-second window lets the fastest stream bet a stale price.
  *Fix:* re-pull or suspend on big plays, or shorten the window.

## Minor
- **Prop prices:** odd numbers like +1074 and +5739 look averaged.
  *Fix:* round to standard ladder steps.
- **Track:** a pending stake shows as a red -50 and ranks the player below someone who hasn't bet.
  *Fix:* show the amount at risk neutrally.
- **Board lines:** some moneylines look short for their spreads, as if spread and ML come from different snapshots.
- **Props panel:** it opens below the fold without scrolling into view.
- **Filter chips:** the NCAAF chip shows with no games.

Rooms created: 9L4JE. Joined PB8MD as "Marcus".
