# Critic loop results: fun-for-everyone

All three critics approve the final build (round 3): they'd play it with their group and share it.

| Critic | Round 1 | Round 2 | Round 3 (final) |
|---|---|---|---|
| The Gambler (Marcus) | 7 ✅ | 8 ✅ | 8 ✅ |
| The Fan (Jordan) | 5 ❌ | 8 ✅ | 8 ✅ |
| The Casual (Priya) | 4 ❌ | 8 ✅ | 9 ✅ |

Reviews and plans for every round are in `critics/reviews/round-N/`.

## Open items (all minor, or deferred by design)
- **Bot chat jargon (all three noticed):**
  - The bots' menu still labels picks "ML".
  - Add a post-filter that rewrites or drops lines containing ML, moneyline, cover, chalk, fade or juice.
  - The prompt fix is in the branch but only goes live when the functions deploy.
- **Small UI fixes:**
  - "+X in play" wraps on iPhone.
  - Track keeps the Board's scroll position.
  - The sleepy "z z Z" overlaps lane text.
  - Hide odds on tickets in Simple mode.
- **Intro video:** its banner still says "THE PARTY SPORTSBOOK" (it needs a re-render).
- **Gambler:**
  - Live voids for big kick and punt returns.
  - SGP payout off the displayed (rounded) price.
  - Longer ladder steps (+5500, +6500, +30000 to +40000).
  - Refresh cached props after deploy so the ladder shows right away.
- **Fan:** real positions (WR vs TE) and matchup context (records, starting QBs), which need a roster source.
- **Deferred features:** NBA live windows; NBA player props and NFL receptions.
