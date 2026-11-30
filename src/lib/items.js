// Item metadata for the party layer. `target` says what the thrower picks.
export const ITEMS = {
  boost: {
    emoji: '🍄', name: 'Boost', color: 'var(--boost)', target: 'own-ticket',
    blurb: 'Pick one of your open tickets. If it hits, you win 50% more.',
    verb: 'Boost it',
  },
  jinx: {
    emoji: '🍌', name: 'Jinx', color: 'var(--jinx)', target: 'other-ticket',
    blurb: "Stick it on a friend's open ticket. If it hits, you sneak off with 25% of their winnings.",
    verb: 'Throw the banana',
  },
  freeze: {
    emoji: '🧊', name: 'Freeze', color: 'var(--freeze)', target: 'player',
    blurb: "Freeze a friend for 3 minutes. They can't bet or answer Quick Calls.",
    verb: 'Freeze them',
  },
  shell: {
    emoji: '🔵', name: 'Blue Shell', color: 'var(--shell)', target: 'leader',
    blurb: 'Homes in on whoever is in 1st (besides you) and knocks 10% off their bankroll.',
    verb: 'Launch it',
  },
  shield: {
    emoji: '🛡️', name: 'Shield', color: 'var(--shield)', target: 'none',
    blurb: 'Blocks the next item anyone throws at you.',
    verb: 'Raise shield',
  },
  mulligan: {
    emoji: '☂️', name: 'Mulligan', color: 'var(--mulligan)', target: 'own-ticket',
    blurb: 'Pick one of your open tickets. If it loses, you get half your stake back.',
    verb: 'Cover it',
  },
  swap: {
    emoji: '🔀', name: 'Swap', color: 'var(--swap)', target: 'own-ticket',
    blurb: "Trade one of your open tickets for a random friend's open ticket. Pure chaos.",
    verb: 'Swap it',
  },
};

// What the golden version of each item does (from a Golden box: 5 right calls in a row).
export const GOLDEN = {
  boost: { blurb: 'Pick one of your open tickets. If it hits, you win double.', verb: 'Golden boost it' },
  jinx: { blurb: "Stick it on a friend's open ticket. If it hits, you sneak off with half their winnings.", verb: 'Throw the golden banana' },
  freeze: { blurb: "Freeze a friend for 6 minutes. They can't bet or answer Quick Calls.", verb: 'Deep freeze them' },
  shell: { blurb: 'Hits whoever is in 1st (besides you) for 20% of their bankroll, straight through any Shield.', verb: 'Launch the golden shell' },
  shield: { blurb: 'Blocks the next 2 items anyone throws at you.', verb: 'Raise the golden shield' },
  mulligan: { blurb: 'Pick one of your open tickets. If it loses, you get your whole stake back.', verb: 'Cover it in gold' },
  swap: { blurb: "Trade one of your open tickets for a friend's ticket that you choose.", verb: 'Make the swap' },
};

export const itemTitle = (item, golden) => (golden ? `🌟 Golden ${ITEMS[item].name}` : `${ITEMS[item].emoji} ${ITEMS[item].name}`);

export const ITEM_KEYS = Object.keys(ITEMS);
