import { round2 } from '../lib/format.js';

// What an open ticket pays if it hits (Boost adds 50% to the profit, Golden Boost 100%; never the stake).
export function potentialPayout(bet) {
  const profit = Number(bet.potential_payout) - Number(bet.stake);
  return round2(Number(bet.stake) + profit * (bet.boost_golden ? 2 : bet.boosted ? 1.5 : 1));
}
