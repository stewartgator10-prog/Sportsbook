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
| `ANTHROPIC_API_KEY` | The Bookie's props and Quick Calls (console.anthropic.com) |
| `ODDS_TTL_MINUTES` | Optional. How long odds are cached per sport (default 60). |

The Supabase URL and publishable key are public and live in `src/config.js`.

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
