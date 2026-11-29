# Bad Beat Club

A party game for watching sports with friends. Real games and real lines, play money only, and a pocketful of Mario Kart–style items to throw at each other.

- **Rooms:** the host opens a room, and friends join from their phones with a 5-letter code. Everyone picks a character and starts with the same stack of Bucks.
- **The board:** real NFL, college football, NBA, college basketball, NHL, MLB, EPL, MLS and UFC lines (moneyline, spread, total) from The Odds API. Bet singles or parlays.
- **Props:** Claude ("The Bookie") writes prop bets for any game, or room specials about the party itself. The host can post custom props too.
- **Quick Calls:** free 60-second questions about the next play. Right answers earn item boxes, and three in a row puts you On Fire.
- **Items:** 🍄 Boost, 🍌 Jinx, 🧊 Freeze, 🔵 Blue Shell, 🛡️ Shield, ☂️ Mulligan and 🔀 Swap. The further behind you are, the better your items.
- **The Track:** a live race where characters move toward the finish as their bankroll grows. They react to every hit, and they fall asleep when a player's phone does.
- **TV mode:** `/r/CODE/tv` shows a QR code, the race, live Quick Calls and the feed on the big screen.
- **Grading:** a scheduled function pulls final scores and settles tickets automatically. The host can grade by hand if a score never arrives.

Play money only: no deposits, no cash-outs, no prizes.

## Stack

| Part | Tech |
|---|---|
| App | Vite + React (`src/`) |
| Data + realtime | Supabase: tables prefixed `bbc_`, with Realtime and Presence |
| Rules engine | Postgres functions in `supabase/migrations/`. Every write is a checked RPC, and browsers can only read. |
| Server | Netlify Functions (`netlify/functions/`): odds sync, score sync, a 15-minute settlement job, and the Claude Bookie (background function) |
| Characters | Blender, procedural (`art/characters.py`), rendered to `public/avatars/*.webp` |

## Netlify environment variables

| Variable | What it's for |
|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | Writes the shared odds/scores cache (Supabase → Project Settings → API) |
| `ODDS_API_KEY` | Live lines and scores from the-odds-api.com. Without it, the board shows demo games. |
| `ANTHROPIC_API_KEY` | The Bookie's props and Quick Calls, and Haiku prop grading (console.anthropic.com) |
| `BACKUP_ODDS_API` | Sports Game Odds key: NFL TD-scorer props, backup finals, and a second source for TD grading. Use underscores; Netlify functions can't read hyphenated names. |
| `ODDS_TTL_MINUTES` | Optional. How long odds are cached per sport (default 60). |

The Supabase URL and publishable key are public and live in `src/config.js`.

After changing a variable, redeploy (functions only read variables at deploy time), then open `/api/health` to see which keys the functions can see (true/false only, never values).

## Grading

Every 2 minutes while bets ride on games in progress: ESPN's free scoreboard (live scores and finals), then Sports Game Odds near the end of a game, then The Odds API (a 1-credit live check, and a 2-credit final call only when a game has dropped off the live list). Moneylines, spreads and totals are graded by math. Player TD props and game props are graded by Claude Haiku from the play-by-play, and settle on their own only when Haiku is confident and no second source disagrees; anything else goes to the host's Live games card with Haiku's suggestion. The host can also enter a final score for any game.

## One game night per room

Every room is today's games only: the creator's local midnight to midnight, set when the room opens (US Eastern if that call never lands). The board, host pickers, Auto Calls and bots stick to that slate, and a database trigger refuses any bet on a game outside it. A room with no game day (`games_from` null) sees every game, which a future season-long mode can use.

## Live betting and same-game parlays

- **Live windows (NFL and college football):** once a game kicks off, each player gets 5 live resets for it. A reset (`POST /api/live`) pulls that game's current lines from The Odds API (3 credits, reused free if the game was refreshed in the last 20 s) plus live TD scorer odds from Sports Game Odds for NFL, then opens a 90-second window where everyone in the room can bet the game.
- **Line moved:** every live leg stores when its price was set. The host's ping (`/api/calls`) and the 2-minute cron check ESPN's play-by-play and void a leg if a score or turnover landed between that moment and the bet.
- **SGP / SGP+:** legs from the same game price together (`bbc_parlay_decimal`, mirrored in `src/lib/format.js`). A team's moneyline + spread, or a player's first TD + anytime TD, pay as the riskier leg; other same-game legs keep 90% of the profit each adds. Both sides of a line and two first-TD scorers are blocked.

## Develop

```bash
npm install
npm run dev        # UI only; use `netlify dev` to run the functions too
npm test           # odds/payout math
npm run build
```

## Regenerate the characters

```bash
blender -b -P art/characters.py -- --out public/avatars --size 320 --samples 96
```

Each character is a spec in `CHARACTERS` (fur, jersey, ears, snout, extras) rendered in four expressions: `idle`, `cheer`, `ouch` and `sleep`.
