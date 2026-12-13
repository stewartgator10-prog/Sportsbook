export const amToDec = (a) => (a > 0 ? 1 + a / 100 : 1 + 100 / Math.abs(a));
export const decToAm = (d) => (d >= 2 ? Math.round((d - 1) * 100) : Math.round(-100 / (d - 1)));
export const fmtAm = (a) => (a > 0 ? `+${a}` : `${a}`);
export const fmtPoint = (p) => (p > 0 ? `+${p}` : p === 0 ? 'PK' : `${p}`);
export const round2 = (n) => Math.round(n * 100) / 100;

// A pregame line nobody has refreshed in 3 hours can't be bet (the server refuses it too):
// the odds feeds are down and nothing newer has come in.
// Pregame lines older than this can't be bet (the server checks the same): 3 hours, or 7 hours
// for games more than 2 days out, which refresh every 6 hours.
export const STALE_LINES_MS = 3 * 3600_000;
export const STALE_FAR_MS = 7 * 3600_000;
export const linesStale = (game, now = Date.now()) => {
  if (game?.is_demo) return false;
  if (!game?.odds_updated_at) return true;
  const far = new Date(game.commence_time).getTime() > now + 2 * 86_400_000;
  return now - new Date(game.odds_updated_at).getTime() > (far ? STALE_FAR_MS : STALE_LINES_MS);
};

export function fmtBucks(n) {
  const v = Number(n || 0);
  const frac = Math.abs(v % 1) > 0.001;
  return v.toLocaleString('en-US', { minimumFractionDigits: frac ? 2 : 0, maximumFractionDigits: 2 });
}

// Same rules as bbc_parlay_decimal in the database (keep them in step):
// legs from one game form a same-game parlay. A team's moneyline + spread pay as the riskier of
// the pair (one implies the other), and so do any two picks on the same player (no catches means
// no yards; a TD and his yards move together). Any other extra same-game leg keeps 90% of the
// profit it adds. Games multiply together (SGP+).
const PLAYER = /^player_/;
const pid = (l) => String(l.selection ?? '').split('|')[0];
const implies = (a, b) =>
  a.market !== b.market &&
  ((a.selection === b.selection && ['h2h', 'spreads'].includes(a.market) && ['h2h', 'spreads'].includes(b.market)) ||
    (PLAYER.test(a.market) && PLAYER.test(b.market) && pid(a) === pid(b)));

// Does this ticket have two picks on the same player in one game? (They pay as one; the slip says so.)
export const hasSamePlayerPair = (legs) =>
  legs.some((a, i) => legs.some((b, j) => j > i && (a.gameKey ?? a.game_id) === (b.gameKey ?? b.game_id) && PLAYER.test(a.market) && implies(a, b)));

export function parlayDecimal(legs) {
  const groups = {};
  legs.forEach((l, i) => (groups[l.gameKey ?? l.game_id ?? `_${i}`] ||= []).push(l));
  let total = 1;
  for (const [key, list] of Object.entries(groups)) {
    const used = new Set();
    const decs = [];
    list.forEach((a, i) => {
      if (used.has(i)) return;
      let d = amToDec(a.price);
      list.forEach((b, j) => {
        if (j <= i || used.has(j) || !implies(a, b)) return;
        d = Math.max(d, amToDec(b.price));
        used.add(j);
      });
      decs.push(d);
    });
    let prod = decs.reduce((x, d) => x * d, 1);
    if (decs.length > 1 && !String(key).startsWith('m:')) prod = Math.max(Math.max(...decs), 1 + (prod - 1) * 0.9 ** (decs.length - 1));
    total *= prod;
  }
  return Math.round(total * 1e6) / 1e6;
}

// "SGP" (all legs one game), "SGP+" (a same-game group plus other legs), or "Parlay".
export function parlayKind(legs) {
  if (legs.length < 2) return 'Single';
  const counts = {};
  for (const l of legs) counts[l.gameKey] = (counts[l.gameKey] || 0) + 1;
  const keys = Object.keys(counts);
  if (!keys.some((k) => counts[k] > 1)) return 'Parlay';
  return keys.length === 1 ? 'SGP' : 'SGP+';
}

export function fmtKickoff(iso) {
  const d = new Date(iso);
  const now = new Date();
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const sameDay = d.toDateString() === now.toDateString();
  const tomorrow = new Date(now.getTime() + 86_400_000).toDateString() === d.toDateString();
  if (sameDay) return `Today ${time}`;
  if (tomorrow) return `Tomorrow ${time}`;
  return `${d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })} ${time}`;
}

export function timeAgo(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export const AVATARS = ['🐐', '🦈', '🐻', '🦅', '🐯', '🐺', '🦬', '🔥', '🍀', '🎲', '🧢', '🍕'];
export const REACTIONS = ['🔥', '😂', '🧊', '💀', '🙏', '🐐'];

// "2027-01-01" -> "Jan 1" (a calendar date, no time zone shift)
export function shortDate(ymd) {
  return new Date(`${ymd}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
