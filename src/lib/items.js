// Item metadata for the party layer. `target` says what the thrower picks.
export const ITEMS = {
  boost: {
    emoji: '🍄', name: 'Boost', color: 'var(--boost)', target: 'own-ticket',
    blurb: 'Pick one of your open tickets. If it hits, it pays +50% profit.',
    verb: 'Boost it',
  },
  jinx: {
    emoji: '🍌', name: 'Jinx', color: 'var(--jinx)', target: 'other-ticket',
    blurb: "Stick it on a friend's open ticket. If it hits, you skim 25% of their profit.",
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

export const ITEM_KEYS = Object.keys(ITEMS);
