export const amToDec = (a) => (a > 0 ? 1 + a / 100 : 1 + 100 / Math.abs(a));
export const decToAm = (d) => (d >= 2 ? Math.round((d - 1) * 100) : Math.round(-100 / (d - 1)));
export const fmtAm = (a) => (a > 0 ? `+${a}` : `${a}`);
export const fmtPoint = (p) => (p > 0 ? `+${p}` : p === 0 ? 'PK' : `${p}`);
export const round2 = (n) => Math.round(n * 100) / 100;

export function fmtBucks(n) {
  const v = Number(n || 0);
  const frac = Math.abs(v % 1) > 0.001;
  return v.toLocaleString('en-US', { minimumFractionDigits: frac ? 2 : 0, maximumFractionDigits: 2 });
}

export function parlayDecimal(legs) {
  return legs.reduce((acc, l) => acc * amToDec(l.price), 1);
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
