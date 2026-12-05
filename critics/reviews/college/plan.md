# College football player props: what changed (PR #2)

- **College joins NFL and NBA:** college football games now have player picks: TD scorers (anytime, first), passing TDs and yards, rushing yards, receiving yards, and receptions, wherever the books post them.
- **Team matching:** the props feed names schools without mascots ("Miami", "North Texas") and sometimes flips home and away. College teams now match by school name, with no false matches (Texas ≠ Texas Tech, Miami ≠ Miami (OH)), and players land on the right team.
- **Positions:**
  - Every player gets a real position from ESPN's college rosters, all 133 across today's five games.
  - ESPN cut rosters off at 100 players by default; the app now asks for the whole roster, which also helps NFL and NBA.
  - When the feeds spell a name differently ("Giovanni" vs "Gio" Lopez), it matches last name + first initial on the player's own team.
- **Game cards:** college cards show records and both starting quarterbacks.
- **Scope:** pregame only (no live in-game college props yet, like the NBA). Settlement, plain words, host toggles and bots work as for the NFL.

## Round 2 changes (after Gambler 7 / Fan 8 / Casual 9)

- **Gambler blocker, name grading:** props now carry ESPN's roster name ("Arch Manning", "Gio Lopez" instead of the feed's "Archibald"/"Giovanni"). Grading finds a player by exact name, or by last name + first initial when that is unique in the box score. Two players who share it (two "J. Smith"s) still void rather than guess.
- **Gambler major, same-player SGP:** two picks on the same player in one game pay as the riskier one, the same as a team's win + spread. "Loftin no catches" (+140) + "Loftin under 4.5 yds" (−110) now pays +140, not +360. Picks on different players in a game still stack with the same-game trim. Server and slip agree (migration 25).
- **Fan minors:**
  - Game names in the host panel, game clock, quick calls, live ticket notes and the live-settle feed use the school for colleges ("North Texas @ UTSA", not "Green @ Roadrunners").
  - The Simple slip no longer shows "· -105" under each pick.
  - Player positions are full words in Simple ("Quarterback").
  - The header reads "Who scores today?" for afternoon games.
- **Casual minors:** slip and ticket totals round the same way (no 57 vs 58). The bots say "as the underdog", not "plus money". College is labeled "College" on the sport chips.

## Round 3 changes (after Gambler 7 blocks, Fan 9 approves)

- **Gambler blocker, "no stats" voids:** a player missing from the box score is no longer refunded on sight.
  - Named anywhere in the play-by-play (ran, threw, targeted; anyone in parentheses, tacklers and penalized players, doesn't count): he played, so his line is 0. "No catches" wins and the over loses.
  - Listed Out / IR / suspended: refund, as before.
  - No trace at all (sat out, or played without being mentioned): not auto-graded. The host gets it in Live games, pre-marked "he had 0", with Void one tap away.
  - On GT @ UGA, five targeted receivers who caught nothing now grade as played (Allen, Corbo, Plummer, Gatling, Penson).
- **Gambler major, wrong-player fallback:** the last name + initial fallback skips defense and special teams. A play mention only counts if no other player with that initial and last name is in the box score. An absent "Jordan Williams" now goes to the host instead of borrowing LB Justin Williams' zero.
- **Gambler minors:**
  - Game-card QBs use the ESPN names.
  - The slip says when two picks on the same player pay as one: Pro "pay as the riskier one", Simple "pays like the harder of the two".
- **Not changed:** -115/-115 yardage prices are the market price from the feed (a real book's number), so we pass them through.
- **Fan minor:** the school is no longer repeated under each player beneath its own team header.
