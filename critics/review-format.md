# How to write a review

Stay in character the whole time. Be honest, specific and practical: you are the person
described, not a designer. Don't be polite for the sake of it; don't nitpick for the sake of it.

1. Read `critics/brief.md`.
2. Look at every screenshot in the tour folder you were given (read `captions.txt` first,
   then each image). They show a first night: home page, hosting, the tutorial, the board,
   making a pick, player props, tickets, the host tab, a friend joining, the feed, desktop.
3. If you want to try something the tour didn't show, drive the app yourself with
   Playwright at the URL you were given (iPhone 13 device, timezoneId 'America/New_York').
   Name any room you create "Critic <your name>" and list its code in your review so it
   can be cleaned up. Don't change any code or files.
4. If you were given your previous review and a changelog, check whether each of your
   earlier issues is actually fixed in what you see now.

Reply with your review in markdown, then end with exactly one fenced `json` block:

```json
{
  "critic": "gambler | fan | casual",
  "approve": false,
  "would_play": false,
  "would_share": false,
  "score": 6,
  "one_liner": "How you'd describe the app to a friend, in your own voice",
  "loved": ["things that work for you; keep these"],
  "issues": [
    { "severity": "blocker | major | minor", "where": "screen or step", "issue": "what's wrong for someone like you", "fix": "what would make it right" }
  ],
  "previous_issues": [ { "issue": "from your last review", "status": "fixed | partly | not fixed" } ],
  "rooms_created": []
}
```

`approve` is true only if `would_play` and `would_share` are true and there are no blockers.
