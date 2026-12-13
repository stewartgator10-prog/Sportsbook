# Gambler, round 2: usage guards for the paid odds feeds (PR #4)

The leak is plugged. Last round, one postponed game with a bet on it could eat the whole month. Now every paid settle check backs off per game (5, 15, 60, 120, 240, 480 minutes), stops after 6 tries or 3 days, and settling has its own capped slice (15% of the day plus the reserve) instead of Infinity. I worked out the worst case: one stuck game costs at most 6 tries × 3 credits = 18 Odds API credits, then it stops. Before, it cost about 24 an hour forever. Calls the gate refuses don't count as tries (`called = false` on a BudgetError), so a dry provider doesn't burn a game's tries. `daysFrom` now reaches back to the oldest open game.

The rest of round 1 was done properly too:
- **Slices:** `day_by` is a per-kind counter checked inside `bbc_api_take`, so lines really can't spend live's share.
- **SGO count:** the true-up is one SQL statement (`bbc_api_adjust`).
- **Top-ups:** a top-up only counts when the provider's own "used" number goes down or the plan gets bigger, so our own estimates can't fake one.
- **Rate limits:** a 429 with credits left is a 2-minute "rate limited" pause, not "out of credits".
- **Book flip-flop:** `odds_source = 'espn'` keeps the paid sync off DraftKings' games, so a pulled DK line stays pulled.
- **Far-game lock:** 7h instead of 12h, and a game The Odds API stops listing locks right away.
- **No reading yet:** at most 10 units per slice until the first balance reading.

`npm test` passes (101/101) and the client builds.

Live on the preview (03:36 UTC, read-only):
- `/api/health`: The Odds API 0/500 and SGO 0/2,500, every slice 0, nothing spent today.
- `POST /api/odds` (NFL, NBA, UFC): all three cached, no paid call. Backup on all three, UFC frozen, props back 2027-01-01. That's right with both feeds dry.
- The shared games table: all 14 NFL and 6 NBA lines are `odds_source: espn` and 0.1h old. All 30 UFC fights are locked on 171h-old numbers. Nothing is open that shouldn't be.
- No tracked game has a settle attempt on it yet, so the backoff hasn't run live. I checked it against the code and the tests.

What's still not right:

- **Fight night settles slowly, and SGO now blocks The Odds API from settling.** ESPN has no MMA path, so every UFC result goes through the paid feeds.
  - **The backoff counts too much.** It counts a "still in progress" answer as a failed try. Six main-card fights listed at 02:00 UTC all get tries at 02:25, 02:30, 02:45, then 03:45, then 05:45. A co-main that ends at 11:30 PM ET cashes at 12:45 AM. Parlays across the card wait for the slowest leg. A real book pays within minutes.
  - **It treats every SGO call as costly.** An SGO lookup by event id costs 1 entity, but it backs off exactly like a 20-entity window search.
  - **SGO gets every game first.** `sgoPass` runs before `oddsApiPass` and both share `settle_attempts`, so when SGO answers, The Odds API never sees that game. If SGO can't match the game (fighter-name mismatch, wrong window), all 6 tries go to SGO and The Odds API fallback never runs. In round 1 they ran independently. This only affects slow or missed grades, not wrong ones, and the host can settle by hand.
- **The pulled-line lock checks the wrong list.** `listed` is built from `events` (every event returned) instead of `rows` (events that still have a price). If The Odds API keeps an event listed with empty `bookmakers` after every book pulls it, the game isn't locked. It keeps its old price for up to 7h. That's the round-1 hole in a smaller form.
- **Far games still lock at 7h, not the 3h I asked for.** It's 7h against a 6h refresh, for games 3+ days out that ESPN doesn't cover. I can live with that.
- **A 500-credit plan still can't pay for the plan's schedule.** I ran `decide()` for January on a full 500:
  - A Sunday gives live 9, props 4, lines 4. That's three live windows for the whole site and one 3-credit line sync.
  - A Tuesday gives lines 2 and props 2. Lines can't afford a single 3-credit sync, so the UFC card and next week's games stay locked all weekday.

  It fails closed, which is what I want. But the "every 6 hours" in the plan is fiction at this plan size, and live betting is a garnish.
  - **Small extras here:** `claim()` stamps `odds_synced_at` even when the gate says no, so a refused sport waits 6 hours before it tries again. SGO also carries a 20% "lines" slice it never uses, so about a fifth of its last-day pot goes unspent at the reset.
- **The "back on" date for player picks can be wrong.** `props_back` reads any `canSpend` refusal as "back at the reset". When today's props slice is spent but the month isn't, the board says "Player picks … are back Jan 1" when they're actually back tomorrow. That will happen on most weekdays on a 500 plan.
- **Smaller things:**
  - `/api/health` shows `paused: null` with 0 left, because the hourly pause ran out and nothing has re-checked yet. The gate still blocks (`remaining < cost`), but the readout looks like it's running.
  - **Migration 28** was edited in place.
    - If the 12h version ever reached an environment, the new file raises "stale check not found": its `v_old` is only the plain 3h text.
    - If Supabase already recorded version 28 as applied, the file is skipped. The SQL would then stay at 12h while the client says 7h.
    - Confirm the DB still has the 3h text before merging. On the preview, the client says 7h while the server enforces 3h, so far games with 3-7h-old lines look open and then get refused.
  - The reserve check in `decide` reads a row that can be out of date, so two phones near the reserve line can both pass. It's a few credits at most.
  - `usage_alerts` is still false on the preview. `ODDS_API_RESET_DAY` and `SGO_RESET_DAY` both resolve to the 1st, so check them against the real billing dates.
  - Board.jsx passes `frozen` to SimpleCard twice. It's harmless.

No rooms created.

```json
{
  "critic": "gambler",
  "approve": true,
  "would_play": true,
  "would_share": true,
  "score": 8,
  "one_liner": "They fixed the leak: a stuck game can't eat the month anymore, DK lines are fresh every 5 minutes, and anything stale locks instead of taking action. On fight night you'll be waiting an hour for your UFC parlay to cash, though.",
  "loved": [
    "Settle is capped and backs off per game: a postponed or unmatched game costs at most about 18 credits and then stops, and refused calls don't burn its tries",
    "Real per-kind slices, checked inside bbc_api_take: a lines sync can't spend live's share anymore",
    "odds_source keeps the paid sync off DraftKings' games, so a pulled DK line stays pulled with no flip-flop",
    "A game The Odds API stops listing locks straight away, and far games lock at 7h instead of 12h",
    "Atomic SGO true-up, top-ups read from the provider's own used count, and a 429 is a 2-minute pause instead of 'out'",
    "On the preview every open line is 0.1h-old DraftKings and every stale UFC line is locked; nothing bettable is wrong",
    "Paid calls stay at zero with both feeds dry: nothing spent today, and all three sports came back cached"
  ],
  "issues": [
    { "severity": "major", "where": "grading.mjs paidSettleDue / notePaidAttempt / sgoPass before oddsApiPass", "issue": "The backoff counts a 'still in progress' answer as a failed try, so on fight night (MMA has no ESPN path) a fight that ends at 11:30 PM ET cashes at 12:45 AM and card parlays wait for the slowest leg. sgoPass runs first and shares settle_attempts, so whenever SGO answers, The Odds API never gets the game. If SGO can't match the game, the paid fallback is gone", "fix": "Back off only when the feed can't find the game or gives no status. While a feed says in progress, re-check a known event id (1 SGO entity, or the 1-credit live list) every 10 minutes up to the expected end plus a few hours. Keep separate try counts for SGO and The Odds API, or let The Odds API try once SGO has had 2 misses" },
    { "severity": "minor", "where": "server.mjs syncOdds 'pulled' lock", "issue": "listed is built from every returned event, not from the ones with prices, so an event The Odds API keeps listing with no bookmakers keeps its old number for up to 7h", "fix": "Build listed from the ids of events that still carry h2h, spreads or totals (rows before reconcile)" },
    { "severity": "minor", "where": "meter SLICES on a 500-credit plan; syncOdds claim", "issue": "A Tuesday gives lines 2 credits (not enough for one 3-credit sync) and a Sunday gives live 9 (3 windows site-wide). The 6-hour schedule in the plan can't be paid for. A refused sync still stamps odds_synced_at and waits 6h. SGO's 20% lines slice is never used", "fix": "Say plainly in the plan that 500 credits means weekday-locked far games and UFC. Let a lines slice smaller than one sync carry over or borrow from props. Don't stamp the claim on a BudgetError. Give SGO's lines share to props, live and settle" },
    { "severity": "minor", "where": "functions/odds.mjs props_back", "issue": "Any canSpend refusal is shown as 'back at the reset', so a used-up daily props slice shows 'Player picks are back Jan 1' when they're back tomorrow", "fix": "Show the reset date only when the provider is paused or out. When it's today's slice, say 'back tomorrow'" },
    { "severity": "minor", "where": "migration 20261207000028 edited in place; preview DB", "issue": "Only the 3h text is accepted as v_old, so an environment with the round-1 12h version raises. If version 28 is already recorded as applied, the file is skipped. On the preview the client says 7h while the server enforces 3h", "fix": "Confirm 28 was never applied anywhere, or also accept the 12h text. Apply it to the preview so the client and server agree" },
    { "severity": "minor", "where": "/api/health usage", "issue": "paused shows null with 0 credits left once the hourly pause runs out, which looks like the feed is running", "fix": "Report paused or out whenever remaining is less than the cheapest call" },
    { "severity": "minor", "where": "config", "issue": "usage_alerts is false on the preview. Both reset days fall back to the 1st, and nobody has checked that against billing", "fix": "Set RESEND_API_KEY and ALERT_EMAIL, and check ODDS_API_RESET_DAY and SGO_RESET_DAY against the invoices" }
  ],
  "previous_issues": [
    { "issue": "Settling is unlimited and never gives up; a stuck game drains the month", "status": "fixed" },
    { "issue": "12h far-game lock leaves stale look-ahead lines open; pulled games not locked on the paid path", "status": "partly" },
    { "issue": "Priorities limit spending but reserve nothing; the schedules can't be paid for", "status": "partly" },
    { "issue": "noteEntities read-then-write loses other phones' takes", "status": "fixed" },
    { "issue": "Top-up check fooled by our own SGO estimates", "status": "fixed" },
    { "issue": "Per-minute 429 pauses for an hour as 'out of credits'", "status": "fixed" },
    { "issue": "Paid sync price is live for a second or two before ESPN writes over it", "status": "fixed" },
    { "issue": "Unlimited cap before the first reading; alerts off on preview; reset day assumed the 1st", "status": "partly" }
  ],
  "rooms_created": []
}
```
