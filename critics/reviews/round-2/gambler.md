# Marcus (the Gambler): Round 2 review

Score 8/10. Approves: yes (would play, would share).

> "Play-money book with real DraftKings lines, honest SGP pricing and correct payouts. Your friends who don't bet get a 'who wins?' button, you flip to Pro and get the real grid. Football's the only live action, though, and there are no NBA props yet."

## What he verified
- **Pro odds:** one tap, it survives a reload, and it's the full grid plus the props price grid. Three taps in about 150 ms.
- **Simple view:** the plain words are correct, the small odds stay visible, and every "10 → X" is right.
- **Payouts:** correct to the cent in the slip, tickets and feed. The SGP prices with correlation (+1037), and the server reprices stale slips.
- **Board lines:** all from the same DraftKings snapshot. The round 1 "short ML" was just DraftKings' own number.

## Major (deferred)
- **NBA live betting.**
- **NBA player props (pts/reb/ast/3PM) and NFL receptions.**

## Minor
- **Live void check:** covers turnovers but not every change of possession. Missed FGs, turnover on downs, big returns and big penalties get through.
- **Prop ladder:** it rounds to the nearest step, sometimes in the bettor's favor, and the 500 step drops standard prices like +2200 and +2800.
  *Fix:* use a real ladder table and round toward the house.
- **Feed:** "Bucks win · 50 → 302" clashes with the currency.
- **Tutorial step 5:** says "featured game" while the banner names the last game.
- **Explainer:** missing space before "(Bucs".

## Previous issues
- **Fixed:** the clock, the Track, the board-lines snapshot, the props panel, the NCAAF chip.
- **Partly fixed:** the live void check and the prop ladder.
- **Not fixed (deferred):** NBA live and NBA props.

Rooms created: ECND7 (Marcus, Marcus2, Marcus3).
