// Your standing counts Bucks still riding on open picks: making a pick isn't losing.
export const standing = (p, pending) => Number(p.bankroll) + Number(pending?.[p.id] || 0);

// Shared places for ties: everyone on 1,000 is "T-1st", nobody is last just for joining late.
export function places(players, pending) {
  const vals = players.map((p) => standing(p, pending));
  const out = {};
  for (const p of players) {
    const v = standing(p, pending);
    const rank = vals.filter((x) => x > v + 0.001).length;
    const tied = vals.filter((x) => Math.abs(x - v) <= 0.001).length > 1;
    out[p.id] = { rank, tied };
  }
  return out;
}

// Lanes in race order (leader on top; you first among anyone you're tied with). In a big room,
// if you're far down the order your own lane is pinned to the top so you can find yourself.
export function laneOrder(players, pending, meId, pinAfter = 5) {
  const ranked = [...players].sort(
    (a, b) => standing(b, pending) - standing(a, pending) || (b.id === meId) - (a.id === meId) || new Date(a.created_at) - new Date(b.created_at),
  );
  const mine = ranked.findIndex((p) => p.id === meId);
  if (mine >= pinAfter) return { ranked, lanes: [ranked[mine], ...ranked.filter((p) => p.id !== meId)], pinned: meId };
  return { ranked, lanes: ranked, pinned: null };
}
