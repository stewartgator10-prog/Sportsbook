// The sports day is a US day. On a device in the Americas that's its own local day; anywhere
// else (or a UTC server/browser) use US Eastern, so tonight's games aren't cut in half.
function easternMidnight(now) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  const offset = asUtc - Math.floor(now.getTime() / 1000) * 1000; // ET minus UTC, in ms
  const midnight = new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day) - offset);
  const next = new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day + 1) - offset);
  return { from: midnight.toISOString(), until: next.toISOString() };
}

export function todayBounds(now = new Date(), tzOffsetMinutes = now.getTimezoneOffset()) {
  if (tzOffsetMinutes < 180) return easternMidnight(now); // east of UTC-3: not in the Americas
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
