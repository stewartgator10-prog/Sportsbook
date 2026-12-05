// Computer opponents. One Haiku call per "turn" decides what every bot in a room does:
// bet, answer the Quick Call, throw items, react, talk trash. Every action goes through
// the same RPCs (and rules) as a person, using the bot's own seat.
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { anthropicKey } from './env.mjs';
import { PROP_MARKETS as PROP_MARKET_SET, enabledProps } from '../../src/lib/props.js';
import { plainLeg } from '../../src/lib/plain.js';

export const PERSONAS = {
  lock: 'Lock Larry: steady and smug. Bets favorites (negative moneylines, chalk spreads) and the safe side of player yardage lines (usually unders), mostly singles, 50 to 150 Bucks. Loves a Shield.',
  parlay: 'Parlay Pete: a dreamer. Fires 3 to 4 leg parlays at long odds for 10 to 40 Bucks, loves stacking player overs (QB passing yards + his top receiver) into same-game parlays. Never learns.',
  fade: 'Fade Fiona: contrarian. Bets against whoever is winning and against popular picks, takes unders on star players, 25 to 100 Bucks. Lives to throw Blue Shells and Freezes at the leader.',
  vibes: 'Vibes Vince: pure gut. Chases touchdown scorers and big overs on star players (passing TDs, rushing and receiving yards), random stakes 20 to 200 Bucks, loud trash talk.',
  sharp: 'Sharp Sam: the analyst. Spreads, totals and player yardage over/unders where he likes the number, 40 to 120 Bucks, quietly confident, uses Boost and Mulligan on own tickets.',
};

const fmt = (n) => (n > 0 ? `+${n}` : `${n}`);
// [prop key, bet market, words, ref code, how many players to show]
const OU_MENU = [
  ['pass_tds', 'player_pass_tds', 'passing TDs', 'ptd', 2],
  ['pass_yds', 'player_pass_yds', 'passing yards', 'pyd', 2],
  ['rush_yds', 'player_rush_yds', 'rushing yards', 'ryd', 3],
  ['rec_yds', 'player_rec_yds', 'receiving yards', 'cyd', 4],
  ['receptions', 'player_receptions', 'catches', 'rec', 3],
  ['points', 'player_points', 'points', 'pts', 4],
  ['rebounds', 'player_rebounds', 'rebounds', 'reb', 3],
  ['assists', 'player_assists', 'assists', 'ast', 3],
  ['threes', 'player_threes', 'threes made', 'thr', 3],
];

// Everything a bot could do this turn, as short refs → concrete actions.
export function buildMenu(state) {
  const legs = {};
  const lines = [];
  state.games.forEach((g, gi) => {
    const G = `G${gi + 1}`;
    const parts = [];
    for (const o of g.odds?.h2h || []) {
      const side = o.name === g.home_team ? 'home' : o.name === g.away_team ? 'away' : 'draw';
      const ref = `${G}.ml.${side}`;
      legs[ref] = { type: 'game', game_id: g.id, market: 'h2h', selection: o.name, point: null, price: o.price };
      parts.push(`${ref} ${plainLeg(legs[ref], g.sport_key)} ${fmt(o.price)}`);
    }
    for (const o of g.odds?.spreads || []) {
      const ref = `${G}.sp.${o.name === g.home_team ? 'home' : 'away'}`;
      legs[ref] = { type: 'game', game_id: g.id, market: 'spreads', selection: o.name, point: o.point, price: o.price };
      parts.push(`${ref} ${plainLeg(legs[ref], g.sport_key)} (${fmt(o.price)})`);
    }
    for (const o of g.odds?.totals || []) {
      const ref = `${G}.${o.name === 'Over' ? 'over' : 'under'}`;
      legs[ref] = { type: 'game', game_id: g.id, market: 'totals', selection: o.name, point: o.point, price: o.price };
      parts.push(`${ref} ${plainLeg(legs[ref], g.sport_key)} (${fmt(o.price)})`);
    }
    // Player props: only the kinds the host switched on for this game.
    const on = enabledProps(state.room, g.id);
    if (on.has('anytime')) {
      (g.props?.anytime || []).slice(0, 6).forEach((p, pi) => {
        const ref = `${G}.td${pi + 1}`;
        legs[ref] = { type: 'game', game_id: g.id, market: 'player_td', selection: p.id, point: null, price: p.price };
        parts.push(`${ref} ${p.name} anytime TD ${fmt(p.price)}`);
      });
    }
    for (const [key, market, what, code, count] of OU_MENU) {
      if (!on.has(key)) continue;
      (g.props?.ou?.[key] || []).slice(0, count).forEach((p, pi) => {
        const base = `${G}.${code}${pi + 1}`;
        legs[`${base}.o`] = { type: 'game', game_id: g.id, market, selection: `${p.id}|over`, point: p.line, price: p.over };
        legs[`${base}.u`] = { type: 'game', game_id: g.id, market, selection: `${p.id}|under`, point: p.line, price: p.under };
        parts.push(`${base}.o / ${base}.u ${p.name} ${what} over/under ${p.line} (${fmt(p.over)} / ${fmt(p.under)})`);
      });
    }
    const when = g.live
      ? `LIVE NOW ${g.away_score ?? '?'}-${g.home_score ?? '?'}${g.live_detail ? `, ${g.live_detail}` : ''}; live window closes in ${Math.max(0, Math.round((new Date(g.closes_at) - Date.now()) / 1000))}s`
      : `${new Date(g.commence_time).toUTCString().slice(0, 22)} UTC`;
    lines.push(`${G}: ${g.away_team} at ${g.home_team}, ${when}\n   ${parts.join(' | ')}`);
  });
  state.markets.forEach((m, mi) => {
    const P = `P${mi + 1}`;
    const parts = m.options.map((o) => {
      legs[`${P}.${o.key}`] = { type: 'prop', market_id: m.id, option: o.key, price: o.price };
      return `${P}.${o.key} ${o.label} ${fmt(o.price)}`;
    });
    lines.push(`${P}: "${m.title}"  ${parts.join(' | ')}`);
  });
  const calls = {};
  state.calls.forEach((c, ci) => {
    calls[`C${ci + 1}`] = c;
  });
  const tickets = {};
  state.tickets.forEach((t, ti) => {
    tickets[`T${ti + 1}`] = t;
  });
  return { legs, lines, calls, tickets };
}

const ActionSchema = z.object({
  actions: z.array(
    z.object({
      bot: z.string().describe('The bot nickname'),
      type: z.enum(['bet', 'answer_call', 'use_item', 'react', 'chat']),
      picks: z.array(z.string()).describe('bet: 1 to 4 leg refs from the menu; otherwise empty'),
      stake: z.number().describe('bet: Bucks to risk; otherwise 0'),
      call: z.string().describe('answer_call: call ref like C1; otherwise empty'),
      option: z.string().describe('answer_call: option key; otherwise empty'),
      item: z.string().describe("use_item: the bot's item ref like I1; otherwise empty"),
      target: z.string().describe('use_item: a player nickname or ticket ref (T1, O1) when the item needs one; react: ticket ref; otherwise empty'),
      emoji: z.string().describe('react: one of 🔥 😂 🧊 💀 🙏 🐐; otherwise empty'),
      message: z.string().describe('chat: one short line; otherwise empty'),
    }),
  ),
});

const SYSTEM = `You control the computer players in Bad Beat Club, a play-money party game for friends watching sports together. Play each bot in character, make the game fun for the humans, and keep it lively but not spammy.

Each turn, decide what each bot does (0 to 2 actions per bot):
- bet: pick 1 to 4 leg refs from the board menu. Legs from the same game (refs sharing a G#) make a same-game parlay (SGP); never pick both sides of the same line (Over and Under, both moneylines, both spreads). Stakes must fit the bot's bankroll and style. Bots do not bet every turn; about half the time is right, less if they already have several open tickets.
- Player over/unders: refs ending in .o are the Over, .u the Under (G1.pyd1.o = the first passing-yards line, Over). Never take both the .o and .u of the same player line. They mix into same-game parlays like any other leg.
- LIVE NOW games have a short live betting window open: this is a big moment, so most bots should jump in with a live bet on that game (a single or a small SGP) that fits their style.
- answer_call: every bot that hasn't answered an open Quick Call should answer it, guessing in character.
- use_item: use items the bot holds, sensibly. Blue Shell (shell) hits the leader automatically, so use it when the bot is not in 1st. Freeze needs a player nickname. Jinx needs another player's open ticket ref (T#). Boost, Mulligan and Swap need the bot's own open ticket ref (O#). Shield needs nothing.
- GOLDEN items are stronger versions (double Boost profit, 50% Jinx, 6-minute Freeze, 20% Blue Shell that ignores Shields, 2-hit Shield, full-refund Mulligan): save them for big moments.
- react: put an emoji on another player's ticket (T#), mostly the humans'.
- chat: one short trash-talk line in the bot's voice, under 90 characters, PG and playful, about the game or the table. If a person just said something in the feed, one bot should usually answer them by name. At most 2 chat lines across all bots per turn.
- Talk about picks the way a fan would, so people who don't bet get the joke: "Wizards to win", "Panthers keeping it within 3", "Hubbard to score", "a high-scoring game". Call teams exactly as the board names them (colleges by school: "Georgia", not "the Bulldogs"). Never say ML, moneyline, juice, cover, fade, chalk, dog, plus money, the number or plus points, and never call the play money "cash".

Only use refs that appear in the menus. Fill unused fields with "" or 0 or [].`;

export async function decideActions(state, menu) {
  const bots = state.bots
    .map((b) => {
      const items = b.items.map((it, i) => `I${i + 1}=${it.golden ? 'GOLDEN ' : ''}${it.item}`).join(', ') || 'none';
      const own = state.ownTickets[b.id] || [];
      const ownTxt = own.map((t) => `${t.ref} ${t.summary}`).join('; ') || 'none';
      const answered = state.calls.filter((c) => c.answeredBy.includes(b.id)).length === state.calls.length;
      return `- ${b.nickname} (${PERSONAS[b.bot_persona] || 'plays for fun'})\n  bankroll ${b.bankroll}, rank ${b.rank} of ${state.players.length}${b.frozen ? ', FROZEN (cannot bet or answer)' : ''}${b.shielded ? ', shielded' : ''}; items: ${items}; own open tickets: ${ownTxt}${state.calls.length && !answered ? '; has NOT answered the open Quick Call' : ''}`;
    })
    .join('\n');
  const standings = state.players.map((p, i) => `${i + 1}. ${p.nickname}${p.is_bot ? ' (bot)' : ''} ${p.bankroll}`).join(', ');
  const calls = Object.entries(menu.calls).map(([ref, c]) => `${ref}: "${c.question}" options ${c.options.map((o) => `${o.key}=${o.label}`).join(', ')} (${Math.round((new Date(c.closes_at) - Date.now()) / 1000)}s left)`).join('\n');
  const tickets = Object.entries(menu.tickets).map(([ref, t]) => `${ref}: ${t.owner} ${t.summary}${t.jinxed ? ' (already jinxed)' : ''}`).join('\n');
  const prompt = [
    `Standings: ${standings}`,
    `Bots:\n${bots}`,
    calls && `Open Quick Calls:\n${calls}`,
    `Board:\n${menu.lines.join('\n') || '(nothing open)'}`,
    tickets && `Other players' open tickets:\n${tickets}`,
    state.recent.length && `Recent feed (newest first):\n${state.recent.map((e) => `- ${e}`).join('\n')}`,
    state.quiet && 'QUIET TURN: nothing new has happened since the bots last acted. No chat at all. A bot only bets if it has no open tickets, and only uses an item if there is a clear reason. Doing nothing is fine.',
  ]
    .filter(Boolean)
    .join('\n\n');

  const client = new Anthropic({ apiKey: anthropicKey() });
  const res = await client.beta.messages.parse({
    model: 'claude-haiku-5-5',
    max_tokens: 4000,
    system: SYSTEM,
    messages: [{ role: 'user', content: prompt }],
    output_config: { effort: 'low', format: betaZodOutputFormat(ActionSchema) },
  });
  if (res.stop_reason === 'refusal') return [];
  return res.parsed_output?.actions || [];
}

// If Claude is unavailable, bots still answer Quick Calls so solo play keeps moving.
export function fallbackActions(state) {
  const out = [];
  for (const b of state.bots) {
    for (const [i, c] of state.calls.entries()) {
      if (c.answeredBy.includes(b.id) || b.frozen) continue;
      out.push({ bot: b.nickname, type: 'answer_call', call: `C${i + 1}`, option: c.options[Math.floor(Math.random() * c.options.length)].key, picks: [], stake: 0, item: '', target: '', emoji: '', message: '' });
    }
  }
  return out;
}

// ── Trash talk when player props hit ──
export const PROP_MARKETS = [...PROP_MARKET_SET];

// One line per hit for the prompt: whose leg it was, what happened to the ticket, who faded it.
// Live hits were settled mid-game from the play-by-play, while everyone is still watching.
export function describeHit(h) {
  const who = `${h.owner}${h.ownerIsBot ? ' (bot)' : ''}`;
  const left = h.pendingLegs;
  const ticket =
    h.legs <= 1
      ? h.ticketStatus === 'won' ? `single, cashed ${h.payout} Bucks on a ${h.stake} stake` : `single for ${h.stake}`
      : h.ticketStatus === 'won' ? `${h.legs}-leg parlay that CASHED ${h.payout} Bucks on a ${h.stake} stake`
      : h.ticketStatus === 'lost' ? `${h.legs}-leg parlay that already died on another leg`
      : `${h.legs}-leg parlay, still alive with ${left} leg${left === 1 ? '' : 's'} to go`;
  const faded = h.faders.length ? `; faded by ${h.faders.map((f) => `${f.nickname}${f.is_bot ? ' (bot)' : ''} (${f.label})`).join(', ')}` : '';
  const why = h.reason ? ` [${String(h.reason).replace(/\s+/g, ' ').slice(0, 120)}]` : '';
  const tag = h.live ? `LIVE HIT${h.live.when ? ` (${String(h.live.when).slice(0, 120)})` : ''}` : 'HIT';
  return `- ${tag}: ${h.label}${why}. Held by ${who}: ${ticket}${faded || '; nobody faded it'}`;
}

// A First TD pick that just died because someone else scored first.
export const describeBust = (b) => `- BUSTED: ${b.nickname}${b.is_bot ? ' (bot)' : ''}'s ${b.label} is dead. ${b.scorer} scored the first TD.`;

const TrashSchema = z.object({
  lines: z.array(z.object({ bot: z.string().describe('The bot nickname'), message: z.string().describe('One short chat line') })),
});

const TRASH_SYSTEM = `You write the chat for the computer players in Bad Beat Club, a play-money party game for friends watching sports together. Player props just hit, often live in the middle of the game. Write short trash-talk lines from the bots, each in that bot's voice.

- Each line is under 90 characters, PG and playful, and names the player or the number that hit. Different bots speak; one line per bot.
- A bot whose own prop hit gloats. If the ticket cashed, brag about the Bucks. If the parlay is still alive, sweat the legs left. If the parlay already died elsewhere, lament it.
- A person's prop hit: a bot calls it luck, gives grudging respect, or reminds them the parlay still needs more. Use their name.
- Someone faded it (took the other side): rib them by name. That's the best line.
- LIVE HIT: it just happened mid-game while everyone is watching, and it's already settled. React in the moment.
- BUSTED: someone's First TD pick just died. Rib them by name.
- Stick to the facts in the HIT lines: who held which side, what the ticket did, who faded it. Never invent a bet, a side or a fade. If a hit lists no faders, nobody faded it.
- A bot only talks about its own bets when they appear in the HIT lines; otherwise it reacts to the other players' tickets.
- Plain fan words, no betting jargon (no ML, juice, cover, fade): people who don't bet should get the joke.
- Don't repeat anything from the recent chat. Only use the bots listed.`;

export async function trashTalk({ bots, hits, busts = [], recent = [], maxLines = 2 }) {
  const prompt = [
    `Bots:\n${bots.map((b) => `- ${b.nickname} (${PERSONAS[b.bot_persona] || 'plays for fun'})`).join('\n')}`,
    `Just happened:\n${[...hits.map(describeHit), ...busts.map(describeBust)].join('\n')}`,
    recent.length && `Recent chat (newest first):\n${recent.map((e) => `- ${e}`).join('\n')}`,
    `Write ${maxLines === 1 ? '1 line' : `1 to ${maxLines} lines`}.`,
  ]
    .filter(Boolean)
    .join('\n\n');
  const client = new Anthropic({ apiKey: anthropicKey() });
  const res = await client.beta.messages.parse({
    model: 'claude-haiku-5-5',
    max_tokens: 800,
    system: TRASH_SYSTEM,
    messages: [{ role: 'user', content: prompt }],
    output_config: { effort: 'low', format: betaZodOutputFormat(TrashSchema) },
  });
  if (res.stop_reason === 'refusal') return [];
  return (res.parsed_output?.lines || []).slice(0, maxLines);
}

// No Claude key: one canned line so a hit never goes unremarked.
export function fallbackTrash({ bots, hits, busts = [] }, rand = Math.random) {
  const h = hits[0];
  if (!bots.length) return [];
  if (!h) {
    const b = busts.find((x) => !x.is_bot) || busts[0];
    if (!b) return [];
    const bot = bots.find((x) => x.nickname !== b.nickname) || bots[0];
    return [{ bot: bot.nickname, message: `${b.scorer} scores first. ${b.nickname}, rip that First TD ticket.` }];
  }
  const own = h.ownerIsBot && bots.find((b) => b.nickname === h.owner);
  const bot = own || bots[Math.floor(rand() * bots.length)];
  const fader = h.faders.find((f) => f.nickname !== bot.nickname);
  const message = h.live
    ? own ? `${h.label}, cashed live. Told you.` : `${h.label} just hit. Enjoy it while it lasts, ${h.owner}.`
    : own
    ? `${h.label}. Called it. Pay the man.`
    : fader
      ? `${h.label}. ${fader.nickname}, how's that fade feeling?`
      : `${h.label}? Enjoy it, ${h.owner}. Luck runs out.`;
  return [{ bot: bot.nickname, message }];
}
