// Today in this device's time zone: local midnight to the next local midnight (DST-safe).
export function todayBounds(now = new Date()) {
  const from = new Date(now);
  from.setHours(0, 0, 0, 0);
  const until = new Date(from);
  until.setDate(until.getDate() + 1);
  return { from: from.toISOString(), until: until.toISOString() };
}

// Is this game on the room's slate? Rooms without a game day show everything.
export function onSlate(room, game) {
  if (!room?.games_from || !room?.games_until) return true;
  const t = new Date(game.commence_time).getTime();
  return t >= new Date(room.games_from).getTime() && t < new Date(room.games_until).getTime();
}
