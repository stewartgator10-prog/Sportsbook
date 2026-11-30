# Marcus (the Gambler): Round 3 (confirmation) review

Score 8/10. Approves: yes (would play, would share). No regressions.

> "Play-money book that actually gets the numbers right: real DraftKings lines, correlated SGP pricing, props rounded the house's way like a real book, payouts right on every ticket. My friends tap 'who wins', I flip to Pro. Still waiting on NBA live and NBA props."

## What he verified
- **"10 → X" math:** every value on the board and every payout in the feed checks out.
- **Pro grid:** a real two-way grid (about 4.5% hold) that survives a reload, with taps in about 100 ms.
- **SGP pricing:** correlated (+732 against +904 independent).
- **Header vs race:** they match ("975 + 25 in play" and 1,000). Ties show T-1st.
- **Ladder:** always toward the house across the full sweep, with +2200 and +2800 present.
- **Live voids:** cover missed FGs, turnover on downs and 20+ yard penalties (tests pass, 52/52).

## Major (deferred)
- **NBA live betting.**
- **NBA player props and NFL receptions.**

## Minor
- **Live voids:** big kick and punt returns are still excluded.
- **Header:** "+25 in play" wraps on an iPhone 13.
- **SGP ticket:** shows +732 but pays 208.12; the payout uses the unrounded price.
- **Ladder long end:** missing +5500, +6500 and +30000 to +40000.
- **Props cache:** cached props keep the raw prices for up to 2 hours after deploy.
- **For the table:** bot chat still has jargon on the preview, because the prompt fix is server-side. A client-side filter is suggested.

Rooms created: WWATF.
