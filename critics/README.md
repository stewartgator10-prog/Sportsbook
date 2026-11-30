# The critic loop: build → test → deploy → three critics

Every feature or revision goes through three critics before it counts as done:

| Critic | Agent | Who |
|---|---|---|
| The Gambler | `.claude/agents/critic-gambler.md` | Bets real money, knows lines, may have action on the game |
| The Fan | `.claude/agents/critic-fan.md` | Knows teams and players, watches every week, never bets |
| The Casual | `.claude/agents/critic-casual.md` | Doesn't watch sports or bet, wants to join the group |

They all judge against `critics/brief.md` (simple, fun, family friendly, fun first) and answer
in the format in `critics/review-format.md`, ending with a JSON verdict.

## One round

1. **Build** on a feature branch (never straight to main).
2. **Test**: `npm test` and `npm run build` must pass.
3. **Deploy** the branch: `git push -u origin <branch>`. Netlify builds a branch deploy at
   `https://<branch>--bad-beat-club.netlify.app` when branch deploys are on for the site
   (Site configuration → Build & deploy → Branches and deploy contexts → "All").
   For the critics, the same build also runs here:
   ```bash
   npm run build && NODE_USE_ENV_PROXY=1 node critics/serve.mjs
   ```
   This serves `dist/` at http://localhost:4173 and forwards `/api/*` to the live functions
   (so server-side changes on a branch must stay backward compatible with production).
4. **Tour**: `NODE_USE_ENV_PROXY=1 node critics/tour.cjs http://localhost:4173 critics/shots/round-N`
   plays a first night on a phone in a US time zone (host a room, tutorial, board, a bet,
   player props, tickets, host tab, three bots, a friend joining by invite link, desktop,
   /watch) and saves numbered screenshots plus `captions.txt`. It prints the room code.
5. **Critique**: run the three critics in parallel. Give each one: the tour folder, the URL,
   and (after round 1) its previous review plus a short changelog of what changed.
   Save each review to `critics/reviews/round-N/<critic>.md`.
6. **Synthesize**: merge the three issue lists. Blockers first; prefer fixes that help two or
   three critics at once; when they pull in different directions (the Gambler wants numbers,
   the Casual wants none), solve it with layers: plain words up front, the numbers one tap away.
   Write `critics/reviews/round-N/plan.md`.
7. **Clean up** the test rooms (tour room + any `rooms_created`) and repeat.

**Done** when all three return `"approve": true` in the same round.

Screenshots (`critics/shots/`) are working files and aren't committed.
