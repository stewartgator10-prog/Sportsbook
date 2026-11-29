// POST /.netlify/functions/bookie-background
//   { playerId, secret, mode: "props" | "calls", gameId?, vibe?, situation? }
// Background function: returns 202 right away. Claude ("The Bookie") writes either
// prop bets or Quick Calls; results are inserted through host-checked RPCs and
// show up on everyone's screen via realtime.
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { adminClient, publicClient } from '../lib/server.mjs';
import { anthropicKey } from '../lib/env.mjs';

const PropsSchema = z.object({
  props: z.array(
    z.object({
      title: z.string().describe('The question, phrased so the host can settle it from the broadcast or box score.'),
      options: z.array(
        z.object({
          label: z.string().describe('Short answer, e.g. "Yes", "Over 2.5", "Chiefs".'),
          price: z.number().int().describe('American odds, e.g. -150 or +240.'),
        }),
      ),
    }),
  ),
});

const CallsSchema = z.object({
  calls: z.array(
    z.object({
      question: z.string().describe('A question about what happens in the next few minutes of play.'),
      options: z.array(z.string()).describe('2 to 4 short, mutually exclusive answers.'),
    }),
  ),
});

const VOICE = `You are The Bookie, the host character of Bad Beat Club: a party game friends play during watch parties. It runs on play money; the fun is in clever calls, item attacks and bragging rights. Your writing is punchy, playful and plain-spoken.`;

const PROPS_SYSTEM = `${VOICE}

Write prop bets that are:
- Settleable by the host from the TV broadcast or the final box score, with no judgment calls. Avoid anything that needs obscure stats.
- Mostly team-level and game-flow props (first score, total touchdowns, a lead change, overtime, a successful 2-point try, first-half winner, etc.). Name a specific player only if you are confident they are on the roster this season; otherwise describe the role ("either starting QB").
- Priced in realistic American odds that reflect your honest probability estimate plus a modest house edge (both sides of a coin flip around -115). Long shots can go to +1500.
- Varied: mix safe-looking favorites, coin flips and a fun long shot.
- Each title under 100 characters; each option label under 30 characters.

Each prop has 2 to 4 mutually exclusive options that cover every outcome.`;

const CALLS_SYSTEM = `${VOICE}

Write Quick Calls: rapid-fire questions friends answer on their phones within 60 seconds, about what happens in the next play, possession, drive, shift or few minutes. They resolve fast so the room gets instant feedback.
- Base them on the situation the host describes. Make them answerable by simply watching the TV in the next few minutes.
- 2 to 4 short, mutually exclusive answers that cover every outcome (use "Something else" if needed).
- Keep questions under 80 characters and answers under 20 characters.
- Mix the obvious with the spicy. At least one should be a genuine coin flip.`;

function cleanProps(raw, existingTitles) {
  const seen = new Set(existingTitles.map((t) => t.toLowerCase()));
  const out = [];
  for (const p of raw || []) {
    const title = String(p.title || '').trim().slice(0, 140);
    if (title.length < 3 || seen.has(title.toLowerCase())) continue;
    const options = (p.options || [])
      .map((o) => ({ label: String(o.label || '').trim().slice(0, 60), price: Math.round(Number(o.price)) }))
      .filter((o) => o.label && Number.isFinite(o.price))
      .map((o) => ({ ...o, price: o.price > -100 && o.price < 100 ? 100 : Math.max(-2000, Math.min(5000, o.price)) }));
    if (options.length < 2 || options.length > 4) continue;
    seen.add(title.toLowerCase());
    out.push({ title, options });
  }
  return out;
}

function cleanCalls(raw) {
  return (raw || [])
    .map((c) => ({
      question: String(c.question || '').trim().slice(0, 140),
      options: (c.options || []).map((o) => String(o).trim().slice(0, 40)).filter(Boolean).slice(0, 4),
    }))
    .filter((c) => c.question.length >= 3 && c.options.length >= 2);
}

function describeGame(game) {
  if (!game) return '';
  const fmt = (n) => (n > 0 ? `+${n}` : `${n}`);
  const lines = [];
  for (const [key, label] of [['h2h', 'Moneyline'], ['spreads', 'Spread'], ['totals', 'Total']]) {
    const outs = game.odds?.[key];
    if (!outs) continue;
    lines.push(`${label}: ` + outs.map((o) => `${o.name}${o.point !== undefined ? ` ${key === 'spreads' ? fmt(o.point) : o.point}` : ''} (${fmt(o.price)})`).join(', '));
  }
  return `${game.sport_title}: ${game.away_team} at ${game.home_team}\nStart: ${new Date(game.commence_time).toUTCString()}\n${lines.join('\n')}`;
}

async function reportError(roomId, message) {
  const admin = adminClient();
  if (!admin || !roomId) return;
  await admin.from('bbc_events').insert({ room_id: roomId, kind: 'bookie_error', message });
}

async function askClaude(system, prompt, schema) {
  const client = new Anthropic({ apiKey: anthropicKey() });
  const response = await client.beta.messages.parse({
    model: 'claude-opus-5-5',
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system,
    messages: [{ role: 'user', content: prompt }],
    output_config: { effort: 'low', format: betaZodOutputFormat(schema) },
  });
  if (response.stop_reason === 'refusal') throw new Error('The Bookie passed on that one. Try different wording.');
  return response.parsed_output;
}

export default async (req) => {
  let body;
  try {
    body = await req.json();
  } catch {
    return;
  }
  const { playerId, secret, gameId = null } = body;
  const mode = body.mode === 'calls' ? 'calls' : 'props';
  const vibe = String(body.vibe || '').slice(0, 240);
  const situation = String(body.situation || '').slice(0, 300);
  const sb = publicClient();

  const { data: isHost } = await sb.rpc('bbc_verify_host', { p_player: playerId, p_secret: secret });
  if (!isHost) return;
  const { data: player } = await sb.from('bbc_players').select('room_id').eq('id', playerId).single();
  const roomId = player?.room_id;

  if (!anthropicKey()) {
    await reportError(roomId, 'The Bookie is off duty: add ANTHROPIC_API_KEY in Netlify to turn on AI props and Quick Calls.');
    return;
  }

  try {
    let game = null;
    if (gameId) {
      const { data } = await sb.from('bbc_games').select('*').eq('id', gameId).single();
      game = data;
    }

    if (mode === 'calls') {
      const prompt = [
        'Write 3 Quick Calls.',
        game && `Game:\n${describeGame(game)}`,
        situation ? `What's happening right now, per the host: "${situation}"` : 'The host gave no situation; write calls that fit any moment of the game.',
        vibe && `About the crowd: "${vibe}"`,
      ]
        .filter(Boolean)
        .join('\n\n');
      const out = await askClaude(CALLS_SYSTEM, prompt, CallsSchema);
      const calls = cleanCalls(out?.calls).slice(0, 3);
      if (!calls.length) throw new Error('The Bookie came back empty-handed. Try again.');
      const { error } = await sb.rpc('bbc_post_calls', {
        p_player: playerId, p_secret: secret, p_calls: calls, p_seconds: 60, p_draft: true, p_source: 'ai', p_game_id: gameId,
      });
      if (error) throw new Error(error.message);
      return;
    }

    const { data: existing } = await sb.from('bbc_markets').select('title').eq('room_id', roomId);
    const existingTitles = (existing || []).map((m) => m.title);
    const count = game ? 5 : 4;
    const prompt = [
      game
        ? `Write ${count} props for this game.\n\n${describeGame(game)}`
        : `Write ${count} "room specials": fun props about the watch party itself that the host can settle by the end of the night (for example, whether anyone hits a parlay, who gets Blue Shelled first, whether the pizza arrives before halftime).`,
      vibe && `About tonight's crowd, per the host: "${vibe}". Work that in where it fits.`,
      existingTitles.length && `Already on the board (do not repeat):\n- ${existingTitles.slice(-30).join('\n- ')}`,
    ]
      .filter(Boolean)
      .join('\n\n');
    const out = await askClaude(PROPS_SYSTEM, prompt, PropsSchema);
    const props = cleanProps(out?.props, existingTitles).slice(0, count);
    if (!props.length) throw new Error('The Bookie came back empty-handed. Try again.');
    const { error } = await sb.rpc('bbc_add_props', {
      p_player: playerId, p_secret: secret, p_game_id: gameId, p_props: props, p_source: 'ai',
    });
    if (error) throw new Error(error.message);
  } catch (err) {
    console.error('bookie failed', err);
    const msg = err instanceof Anthropic.APIError ? 'The Bookie could not reach Claude. Try again in a minute.' : err.message;
    await reportError(roomId, String(msg || 'The Bookie hit a snag.').slice(0, 200));
  }
};
