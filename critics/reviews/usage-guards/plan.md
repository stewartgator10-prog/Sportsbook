# Usage guards (PR #4)

**Why:** both paid odds feeds ran dry in the first week of December. The Odds API is on a 500-credit/month plan, and Sports Game Odds allows 2,500 entities/month. Player props, live windows and next week's lines all stopped, and SGO kept getting ~1,000 failing requests a day.

**What changed:**
- **One gate for every paid call** (`netlify/lib/meter.mjs`). It reads the real balance from the provider: The Odds API's response headers and its free `/v4/sports` endpoint, and SGO's usage endpoint.
- **Out = stop.** No paid calls while a provider is out. The gate checks again for free once an hour and resumes after a reset or top-up.
- **Pacing.** Each day gets its share of what's left until the reset. Fri–Sun count double, and Mon/Thu (night games) count one and a half. A reserve (5% of the plan, minimum 30 credits / 50 entities) is held for settling bets.
- **Priorities when tight:**
  1. Settling bets (can use the reserve).
  2. Live windows (their full daily share).
  3. Player props (75% of it).
  4. Pregame line refresh (50%).
- **Pregame lines come from ESPN/DraftKings first** (free, every 5 minutes). The Odds API runs every 6 hours for sports ESPN covers, to pick up games ESPN hasn't priced yet like next week's slate. It runs every 2 hours for MMA, which ESPN doesn't cover.
- **Live windows and props** find The Odds API's id for ESPN-made games through its free event list.
- **Lock rule:** games more than 2 days out now lock when their lines are 12 hours old (it was 3), because they refresh every 6 hours. Games within 2 days still lock at 3 hours.
- **"Go live"** is hidden whenever the gate has no room for a live window.
- **Emails** go out at 75% and 90% used (one per level per period). **`/api/health`** shows the numbers.

**Checked on the preview:**
- It learned The Odds API plan (500, 0 left) and paused without spending anything.
- It learned SGO (2,500, over) and paused. SGO had 0 requests today.
- ESPN refreshed 14 NFL games and added 7 NBA games.
- Props said "Player picks are taking the day off…".

## Round 2 changes (after round-1 reviews)

**Gambler blocker — settling could spend without limit:**
- Settling now has its own slice (15% of the day, plus the reserve). It's no longer unlimited.
- Each game backs off after a paid settle check: 5, 15, 60, 120, 240, then 480 minutes. Paid checks stop after 6 tries or 3 days; the free ESPN path keeps trying.
- The scores lookback (`daysFrom`) matches the oldest open game (1–3 days) instead of always 3.

**Gambler majors:**
- Far-game lock is now **7 hours** (was 12), for games more than 2 days out. Within 2 days it's still 3 hours.
- A game The Odds API priced but no longer lists (pulled or moved) locks right away.
- **Per-priority slices** replace the shared percentages. Each day's allowance splits: settle 15%, live 45%, props 20%, lines 20%. A busy lines sync can't eat the live budget.
- MMA's paid line sync is now every 6 hours like the rest.

**Gambler minors:**
- The SGO true-up is atomic (`bbc_api_adjust`).
- Top-up detection uses the provider's own "used" count, not our estimates.
- A 429 with credits left is a 2-minute rate-limit pause, not "out".
- Lines ESPN owns (`odds_source = 'espn'`) aren't overwritten by the paid sync, so prices don't flip-flop between books.
- Before the first balance reading, at most 10 units per slice per day.
- Reset days can be set with `ODDS_API_RESET_DAY` / `SGO_RESET_DAY`.

**Fan:**
- When props are out, the board says when they're back: "🏈 Player picks … are back {date}".
- Live games in a sport with live betting off say "live picks off today" instead of just "closed".

**Casual:**
- Fights with no lines say "No picks on this one today" instead of "paused while the odds update" forever.
- Paused cards are greyed (buttons too), so they don't look tappable.

Migration 29 (`bbc_api_usage_slices`) is applied. Migration 28 (7h far-game lock) gets applied at merge.

## After round 2 (all three approved: Gambler 8, Fan 8, Casual 7)

Polish on their leftovers before merging:
- **Fight nights (Casual major, Fan minor):**
  - One notice at the top: "No UFC picks until Jan 1."
  - Fights with no lines sort to the bottom and show just the matchup, with no dead prices.
  - "Until tonight's games end" skips sports and games with no lines, so a room never ends on a fight nobody can pick.
  - The host form marks those sports "off" and explains why.
- **Player picks notice:** it matches the board (🏀 points/rebounds on NBA nights) and says "high or low scoring" instead of "the total". It only says "pick … for now" when something is still open.
- **Settling (Gambler major):**
  - A feed answering "still going" sets a 10-minute re-check without using one of the game's tries. This holds until 4 hours past the expected end.
  - SGO gets 2 tries on a game it can't match, leaving the rest for The Odds API.
- **Gambler minors:**
  - The pulled-line lock checks events that still carry a price.
  - A sync the guard refuses tries again in 30 minutes, not 6 hours.
  - "Back on" dates: the reset date only when a feed is really out, otherwise tomorrow.
  - `/api/health` shows `out`.
  - Migration 28 also upgrades the 12h draft.
  - The duplicate `frozen` prop is removed.
