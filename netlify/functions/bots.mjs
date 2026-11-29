// POST /api/bots { playerId, secret, reason? } → the host's phone asks the bots to take a turn.
// Throttled per room (about once a minute; a few seconds when a Quick Call just opened).
import { adminClient, json, publicClient } from '../lib/server.mjs';
import { anthropicKey } from '../lib/env.mjs';
import { buildMenu, decideActions, fallbackActions } from '../lib/bots.mjs';

const REACTIONS = ['🔥', '😂', '🧊', '💀', '🙏', '🐐'];
const ownRefs = (bets, legs) =>
  bets.map((b, i) => ({ ref: `O${i + 1}`, id: b.id, summary: `${(legs[b.id] || []).map((l) => l.label).join(' + ')} for ${b.stake}` }));

async function loadState(sb, room) {
  const nowIso = new Date().toISOString();
  const soon = new Date(Date.now() + 2 * 60_000).toISOString();
  const [{ data: players }, { data: games }, { data: markets }, { data: calls }, { data: answers }, { data: items }, { data: bets }, { data: legs }, { data: events }] =
    await Promise.all([
      sb.from('bbc_players').select('*').eq('room_id', room.id),
      (() => {
        let q = sb.from('bbc_games').select('id, home_team, away_team, commence_time, odds, props').in('sport_key', room.sports.length ? room.sports : ['none']).eq('completed', false).gt('commence_time', soon);
        if (room.games_from) q = q.gte('commence_time', room.games_from).lt('commence_time', room.games_until); // today's slate only
        return q.order('commence_time').limit(10);
      })(),
      sb.from('bbc_markets').select('id, title, options, locks_at').eq('room_id', room.id).eq('status', 'open'),
      sb.from('bbc_calls').select('id, question, options, closes_at').eq('room_id', room.id).eq('status', 'open').gt('closes_at', new Date(Date.now() + 4000).toISOString()),
      sb.from('bbc_call_answers').select('call_id, player_id').eq('room_id', room.id),
      sb.from('bbc_items').select('id, item, golden, player_id, created_at').eq('room_id', room.id).eq('status', 'held').order('created_at'),
      sb.from('bbc_bets').select('id, player_id, stake, jinxed_by, created_at').eq('room_id', room.id).eq('status', 'pending').order('created_at', { ascending: false }).limit(60),
      sb.from('bbc_bet_legs').select('bet_id, label').eq('room_id', room.id).eq('status', 'pending'),
      sb.from('bbc_events').select('kind, player_id, message').eq('room_id', room.id).order('id', { ascending: false }).limit(10),
    ]);
  // Games in progress with a live window open right now: bots can bet those too.
  const { data: wins } = await sb
    .from('bbc_live_windows')
    .select('game_id, closes_at, props_live')
    .eq('room_id', room.id)
    .eq('status', 'open')
    .gt('closes_at', new Date(Date.now() + 10_000).toISOString());
  let liveGames = [];
  if (wins?.length) {
    const { data } = await sb
      .from('bbc_games')
      .select('id, home_team, away_team, commence_time, odds, props, live_detail, away_score, home_score')
      .in('id', [...new Set(wins.map((w) => w.game_id))]);
    liveGames = (data || []).map((g) => {
      const w = wins.filter((x) => x.game_id === g.id).sort((a, b) => b.closes_at.localeCompare(a.closes_at))[0];
      return { ...g, live: true, closes_at: w.closes_at, props: w.props_live ? g.props : {} };
    });
  }
  const ranked = [...players].sort((a, b) => b.bankroll - a.bankroll);
  const legsByBet = {};
  for (const l of legs || []) (legsByBet[l.bet_id] ||= []).push(l);
  const byId = Object.fromEntries(players.map((p) => [p.id, p]));
  const bots = ranked
    .map((p, i) => ({ ...p, rank: i + 1, frozen: p.frozen_until && new Date(p.frozen_until) > new Date(), items: (items || []).filter((it) => it.player_id === p.id) }))
    .filter((p) => p.is_bot);
  const ownTickets = {};
  for (const b of bots) ownTickets[b.id] = ownRefs((bets || []).filter((x) => x.player_id === b.id).slice(0, 5), legsByBet);
  const openMarkets = (markets || []).filter((m) => !m.locks_at || m.locks_at > nowIso);
  return {
    room,
    players: ranked,
    bots,
    games: [...liveGames, ...(games || [])],
    markets: openMarkets,
    calls: (calls || []).map((c) => ({ ...c, answeredBy: (answers || []).filter((a) => a.call_id === c.id).map((a) => a.player_id) })),
    tickets: (bets || [])
      .filter((b) => !byId[b.player_id]?.is_bot || Math.random() < 0.3)
      .slice(0, 8)
      .map((b) => ({ id: b.id, player_id: b.player_id, owner: byId[b.player_id]?.nickname, jinxed: !!b.jinxed_by, summary: `${(legsByBet[b.id] || []).map((l) => l.label).join(' + ')} for ${b.stake}` })),
    ownTickets,
    recent: (events || []).map((e) =>
      e.kind === 'chat' || e.kind === 'bot_chat' ? `${byId[e.player_id]?.nickname || 'Someone'} said: "${e.message}"` : e.message,
    ),
  };
}

async function execute(sb, pub, state, menu, actions, secrets) {
  const done = [];
  const perBot = {};
  for (const a of actions.slice(0, 16)) {
    const bot = state.bots.find((b) => b.nickname.toLowerCase() === String(a.bot).toLowerCase());
    if (!bot || !secrets[bot.id]) continue;
    perBot[bot.id] = (perBot[bot.id] || 0) + 1;
    if (perBot[bot.id] > 3) continue;
    const seat = { p_player: bot.id, p_secret: secrets[bot.id] };
    try {
      if (a.type === 'bet') {
        const legs = [...new Set(a.picks)].map((r) => menu.legs[r]).filter(Boolean).slice(0, 4);
        if (!legs.length) continue;
        const stake = Math.max(5, Math.min(Math.round(Number(a.stake) / 5) * 5 || 25, Math.floor(Number(bot.bankroll)), 500));
        if (stake > Number(bot.bankroll) || bot.frozen) continue;
        const { error } = await pub.rpc('bbc_place_bet', { ...seat, p_stake: stake, p_legs: legs });
        if (error) throw new Error(error.message);
        bot.bankroll -= stake;
        done.push(`${bot.nickname} bet ${stake} on ${a.picks.join('+')}`);
      } else if (a.type === 'answer_call') {
        const call = menu.calls[a.call];
        if (!call || !call.options.some((o) => o.key === a.option) || bot.frozen) continue;
        const { error } = await pub.rpc('bbc_answer_call', { ...seat, p_call: call.id, p_option: a.option });
        if (error) throw new Error(error.message);
        done.push(`${bot.nickname} called ${a.option}`);
      } else if (a.type === 'use_item') {
        const idx = parseInt(String(a.item).replace(/\D/g, ''), 10) - 1;
        const it = bot.items[idx];
        if (!it) continue;
        let targetPlayer = null;
        let targetBet = null;
        if (it.item === 'freeze') targetPlayer = state.players.find((p) => p.nickname.toLowerCase() === String(a.target).toLowerCase() && p.id !== bot.id)?.id;
        if (it.item === 'jinx') targetBet = menu.tickets[a.target]?.player_id !== bot.id ? menu.tickets[a.target]?.id : null;
        if (['boost', 'mulligan', 'swap'].includes(it.item)) targetBet = (state.ownTickets[bot.id] || []).find((t) => t.ref === a.target)?.id;
        if (it.item === 'freeze' && !targetPlayer) continue;
        if (['jinx', 'boost', 'mulligan', 'swap'].includes(it.item) && !targetBet) continue;
        const { error } = await pub.rpc('bbc_use_item', { ...seat, p_item: it.id, p_target_player: targetPlayer, p_target_bet: targetBet });
        if (error) throw new Error(error.message);
        done.push(`${bot.nickname} used ${it.item}`);
      } else if (a.type === 'react') {
        const t = menu.tickets[a.target];
        if (!t || !REACTIONS.includes(a.emoji)) continue;
        const { error } = await pub.rpc('bbc_react', { ...seat, p_bet: t.id, p_emoji: a.emoji });
        if (error) throw new Error(error.message);
        done.push(`${bot.nickname} reacted ${a.emoji}`);
      } else if (a.type === 'chat') {
        const msg = String(a.message || '').replace(/\s+/g, ' ').trim().slice(0, 110);
        if (!msg) continue;
        await sb.from('bbc_events').insert({ room_id: state.room.id, kind: 'bot_chat', player_id: bot.id, message: msg });
        done.push(`${bot.nickname}: ${msg}`);
      }
    } catch (e) {
      done.push(`${bot.nickname} ${a.type} skipped: ${e.message.slice(0, 80)}`);
    }
  }
  return done;
}

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  const sb = adminClient();
  if (!sb) return json({ error: 'SUPABASE_SERVICE_ROLE_KEY is not set on this site.' }, 500);
  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Bad request.' }, 400);
  }
  const pub = publicClient();
  const { data: isHost } = await pub.rpc('bbc_verify_host', { p_player: body.playerId, p_secret: body.secret });
  if (!isHost) return json({ error: 'Only the host can run the bots.' }, 403);
  const { data: me } = await sb.from('bbc_players').select('room_id').eq('id', body.playerId).single();
  const { data: room } = await sb.from('bbc_rooms').select('*').eq('id', me.room_id).single();
  if (room.status !== 'open') return json({ ok: true, skipped: 'closed' });
  if (room.ends_at && new Date(room.ends_at).getTime() <= Date.now()) return json({ ok: true, skipped: 'time is up' });

  // Full Haiku turns: at most once a minute per room. Quick Call answers skip the throttle
  // (they're cheap, answer only unanswered calls, and a snap call can't wait).
  if (body.reason !== 'call' && body.reason !== 'live') {
    const { data: claimed } = await sb
      .from('bbc_rooms')
      .update({ bots_ticked_at: new Date().toISOString() })
      .eq('id', room.id)
      .or(`bots_ticked_at.is.null,bots_ticked_at.lt.${new Date(Date.now() - 50_000).toISOString()}`)
      .select('id');
    if (!claimed?.length) return json({ ok: true, skipped: 'throttled' });
  }

  const state = await loadState(sb, room);
  if (!state.bots.length) return json({ ok: true, skipped: 'no bots' });
  const { data: secretRows } = await sb.from('bbc_player_secrets').select('player_id, secret').in('player_id', state.bots.map((b) => b.id));
  const secrets = Object.fromEntries((secretRows || []).map((r) => [r.player_id, r.secret]));
  const menu = buildMenu(state);

  // Quick answers first: a 20-second snap call can't wait for a full Haiku turn.
  if (body.reason === 'call') {
    const urgent = fallbackActions(state);
    const done = await execute(sb, pub, state, menu, urgent, secrets);
    return json({ ok: true, source: 'quick', done });
  }

  let actions = [];
  let source = 'haiku';
  if (anthropicKey()) {
    try {
      actions = await decideActions(state, menu);
    } catch (e) {
      console.error('bots: haiku failed', e);
      source = 'fallback';
    }
  } else source = 'fallback';
  if (source === 'fallback') actions = fallbackActions(state);
  // Never leave a Quick Call unanswered just because the model skipped it.
  if (source === 'haiku') {
    const answered = new Set(actions.filter((a) => a.type === 'answer_call').map((a) => a.bot.toLowerCase()));
    for (const a of fallbackActions(state)) if (!answered.has(a.bot.toLowerCase())) actions.push(a);
  }

  const done = await execute(sb, pub, state, menu, actions, secrets);
  return json({ ok: true, source, done });
};

export const config = { path: '/api/bots' };
