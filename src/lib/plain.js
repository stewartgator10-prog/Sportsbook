// Plain words for every pick, so you don't need to know betting to play.
// The betting version ("Panthers +3.5", "+158") is still shown, smaller, for people who do.
import { amToDec } from './format.js';
import { splitTeam } from './teams.js';

// "Milwaukee Bucks" → "Milwaukee": the money is called Bucks, so "Bucks win · 50 → 302" would read wrong.
const CLASHES = new Set(['Bucks']);
export const nick = (team, sportKey = '') => {
  const { main, sub } = splitTeam(team, sportKey);
  return (CLASHES.has(main) && sub ? sub : main) || team;
};

export const whole = (n) => Math.round(Math.round((Number(n) || 0) * 100) / 100);
// "Bet 10 → get 26 back": what a stake returns if the pick hits (stake included).
export const getsBack = (price, stake = 10) => whole(stake * amToDec(price));

const STAT = {
  player_pass_yds: 'passing yards',
  player_rush_yds: 'rushing yards',
  player_rec_yds: 'receiving yards',
  player_receptions: 'catches',
  player_points: 'points',
  player_rebounds: 'rebounds',
  player_assists: 'assists',
  player_threes: '3-pointers',
};
const playerName = (label) => String(label || '').replace(/ (anytime|first) TD$/i, '').split(/ (?:Over|Under) /)[0];

// One leg → a short sentence. leg: { market, selection, point, label }, sportKey optional.
export function plainLeg(leg, sportKey = '') {
  const p = leg.point === null || leg.point === undefined ? null : Number(leg.point);
  const team = () => nick(leg.selection, sportKey);
  const unit = sportKey.includes('hockey') ? 'goals' : sportKey.includes('baseball') ? 'runs' : 'points';
  switch (leg.market) {
    case 'h2h':
      return leg.selection === 'Draw' ? 'It ends in a draw' : `${team()} win`;
    case 'spreads': {
      if (p === null) return leg.label;
      if (p < 0) return `${team()} win by ${Math.floor(-p) + 1}+`;
      if (p === 0) return `${team()} win (tie = money back)`;
      return Number.isInteger(p) ? `${team()} win, or lose by less than ${p}` : `${team()} win, or lose by ${Math.floor(p)} or less`;
    }
    case 'totals': {
      if (p === null) return leg.label;
      const over = /^over$/i.test(leg.selection);
      if (Number.isInteger(p)) return over ? `More than ${p} total ${unit}` : `Fewer than ${p} total ${unit}`;
      return over ? `${Math.ceil(p)}+ total ${unit}` : `${Math.floor(p)} or fewer total ${unit}`;
    }
    case 'player_td':
      return `${playerName(leg.label)} scores a TD`;
    case 'player_first_td':
      return `${playerName(leg.label)} scores the first TD`;
    case 'player_pass_tds': {
      const over = String(leg.selection).endsWith('|over');
      const n = Math.floor(p ?? 0);
      return over ? `${playerName(leg.label)} throws ${n + 1}+ TDs` : `${playerName(leg.label)} throws ${n === 0 ? 'no' : `${n} or fewer`} TDs`;
    }
    case 'player_pass_yds':
    case 'player_rush_yds':
    case 'player_rec_yds':
    case 'player_receptions':
    case 'player_points':
    case 'player_rebounds':
    case 'player_assists':
    case 'player_threes': {
      const over = String(leg.selection).endsWith('|over');
      return over ? `${playerName(leg.label)} ${Math.ceil(p)}+ ${STAT[leg.market]}` : `${playerName(leg.label)} under ${Math.ceil(p)} ${STAT[leg.market]}`;
    }
    default:
      return leg.label;
  }
}

// The betting name for the same pick, for the small print ("Panthers +3.5", "Over 43.5").
export function proLeg(leg, sportKey = '') {
  if (leg.market === 'h2h') return leg.selection === 'Draw' ? 'Draw' : `${nick(leg.selection, sportKey)} moneyline`;
  if (leg.market === 'spreads') return `${nick(leg.selection, sportKey)} ${Number(leg.point) > 0 ? '+' : ''}${leg.point}`;
  return leg.label;
}

// Simple / Pro view, remembered on this device.
const KEY = 'bbc:pro-view';
const listeners = new Set();
export function getPro() {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}
export function setPro(on) {
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    /* storage unavailable: lasts for this page only */
  }
  listeners.forEach((f) => f(on));
}
export const onPro = (f) => (listeners.add(f), () => listeners.delete(f));

// Server feed lines in party-game words (the database writes them; the app says them nicer).
const PARTY = [
  [/ opened the book\./, ' started game night.'],
  [/Biggest bankroll/g, 'Most Bucks'],
  [/biggest bankroll/g, 'most Bucks'],
  [/ bankroll/g, ' Bucks'],
];
export function partyWords(text, pro = false) {
  let out = String(text || '');
  for (const [a, b] of PARTY) out = out.replace(a, b);
  if (!pro) {
    // "lost 40 on Los Angeles Chargers ML." → "lost 40 on Chargers to win."
    out = out.replace(/ on ((?:[A-Z][\w.'&-]* ?)+) ML\b/g, (m, team) => ` on ${nick(team.trim())} to win`);
    out = out.replace(/ (\d+)-leg (?:live )?(?:SGP\+?|parlay)( at [+-]\d+)?/g, (m, n) => ` ${n}-pick ticket`);
  }
  return out;
}

// Betting slang in chat → fan words. Bots are told not to use it; this catches what slips through.
const keepCase = (word) => (m) => (m[0] === m[0].toUpperCase() && /[a-z]/i.test(m[0]) ? word[0].toUpperCase() + word.slice(1) : word);
const SLANG = [
  [/\b(the )?([A-Z][\w.'-]+(?: [A-Z][\w.'-]+)*) (ML|moneyline)\b/g, (m, the, team) => `${the || ''}${team} to win`],
  [/\b(ML|moneyline)\b/gi, 'to win'],
  [/\bchalk walks\b/gi, keepCase('favorites win')],
  [/\b(the )?chalk\b/gi, keepCase('the favorite')],
  [/\bfading\b/gi, keepCase('betting against')],
  [/\bfaded\b/gi, keepCase('bet against')],
  [/\bfade\b(?! Fiona)/gi, keepCase('bet against')],
  [/\b(\w+)-leg\b/gi, '$1-pick'],
  [/\bparlays\b/gi, keepCase('combo tickets')],
  [/\bparlay\b(?! Pete)/gi, keepCase('combo ticket')],
  [/\bcovers\b/gi, keepCase('come through')],
  [/\bcovered\b/gi, keepCase('came through')],
  [/\bcover\b/gi, keepCase('come through')],
  [/\bthe juice\b/gi, keepCase('the odds')],
  [/\bjuice\b/gi, keepCase('odds')],
  [/\bcashing\b/gi, keepCase('hitting')],
  [/\bcashed\b/gi, keepCase('hit')],
  [/\bplus points\b/gi, 'with the points'],
  [/\bat plus money\b/gi, 'as the underdog'],
  [/\bplus money\b/gi, 'underdog odds'],
  [/\ba [+-]\d+(?:\.5)? dog\b/gi, keepCase('an underdog')],
  [/[+-]\d+(?:\.5)? dog\b/gi, 'underdog'],
];
export function dejargon(text) {
  let out = String(text || '');
  for (const [a, b] of SLANG) out = out.replace(a, b);
  return out;
}
