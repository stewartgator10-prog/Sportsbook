# Marcus (the Gambler): Round 4 review (PR deploy preview)

Score 8/10. Approves: yes, no blockers.

> "Play-money book that gets the numbers right: real lines on NFL and now NBA, player points/boards/threes and receptions, SGPs that pay exactly the price on the ticket. A few NBA prop lines are free money right now, and the NBA live rule needs to tighten up late in games, but I'm bringing it to the next watch party."

## What he verified
- **Simple board:** the math is exact.
- **Pro grid:** 4.1–4.2% hold.
- **NBA props:** mostly 5–8% hold.
- **NFL receptions.**
- **Multi-leg tickets:** they pay the shown price exactly (+198 pays 74.50; SGP +1707 pays 451.75), with correlated SGP pricing.
- **Earlier items:** return voids, ladder steps and the props cache are all fixed. Bot chat is clean.

## Found (fixed in the hotfix after merge)
- **Major:** some NBA prop pairs had no house edge. The odds feed's +100 placeholder made Grant Williams threes O +125 / U +100 a both-ways profit. **Fix:** parseOuProps drops any pair whose implied probabilities add up to under 102%. Cached props are refreshed.
- **Major:** a lone late three slipped under the NBA void rule in crunch time. **Fix:** in the last 5 minutes of the 4th and in overtime, any score voids the leg.
- **Minor:** NBA cards in Pro view had a football emoji. **Fix:** basketball emoji.

Rooms created: BPTCD.
