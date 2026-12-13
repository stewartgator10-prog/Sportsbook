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
