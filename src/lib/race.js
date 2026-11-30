// Your standing counts Bucks still riding on open picks: making a pick isn't losing.
export const standing = (p, pending) => Number(p.bankroll) + Number(pending?.[p.id] || 0);

// Lanes in race order (leader on top). In a big room your own lane is pinned to the top
// so you can always find yourself.
export function laneOrder(players, pending, meId, pinAfter = 5) {
  const ranked = [...players].sort((a, b) => standing(b, pending) - standing(a, pending) || new Date(a.created_at) - new Date(b.created_at));
  const mine = ranked.findIndex((p) => p.id === meId);
  if (mine >= pinAfter) return { ranked, lanes: [ranked[mine], ...ranked.filter((p) => p.id !== meId)] };
  return { ranked, lanes: ranked };
}
