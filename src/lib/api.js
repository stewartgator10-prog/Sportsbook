import { supabase } from './supabase.js';

// ── Seats: which player you are in each room, kept on this device ──
const SEATS_KEY = 'bbc:seats';

function readSeats() {
  try {
    return JSON.parse(localStorage.getItem(SEATS_KEY) || '{}');
  } catch {
    return {};
  }
}

export function getSeat(code) {
  return readSeats()[code?.toUpperCase()] || null;
}

// Every seat on this device: { CODE: { playerId, secret } }
export const allSeats = () => readSeats();

export function saveSeat(code, seat, { link = true } = {}) {
  try {
    const all = readSeats();
    all[code.toUpperCase()] = seat;
    localStorage.setItem(SEATS_KEY, JSON.stringify(all));
  } catch {
    /* storage unavailable: seat lasts for this tab only */
  }
  // Logged in? Link the seat to the account so any browser can get back in.
  if (link) {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) supabase.rpc('bbc_claim_seats', { p_seats: [{ player_id: seat.playerId, secret: seat.secret }] }).then(() => {});
    });
  }
}

export function forgetSeat(code) {
  try {
    const all = readSeats();
    delete all[code.toUpperCase()];
    localStorage.setItem(SEATS_KEY, JSON.stringify(all));
  } catch {
    /* ignore */
  }
}

// ── RPC wrappers ──
async function rpc(fn, args) {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message || 'Something went wrong. Try again.');
  return data;
}

export const api = {
  createRoom: ({ roomName, nickname, avatar, sports, startingBank }) =>
    rpc('bbc_create_room', {
      p_room_name: roomName,
      p_nickname: nickname,
      p_avatar: avatar,
      p_sports: sports,
      p_starting_bank: startingBank,
    }),
  joinRoom: ({ code, nickname, avatar }) =>
    rpc('bbc_join_room', { p_code: code, p_nickname: nickname, p_avatar: avatar }),
  placeBet: (seat, stake, legs) =>
    rpc('bbc_place_bet', {
      p_player: seat.playerId,
      p_secret: seat.secret,
      p_stake: stake,
      p_legs: legs.map((l) =>
        l.type === 'prop'
          ? { type: 'prop', market_id: l.market_id, option: l.option, price: l.price }
          : { type: 'game', game_id: l.game_id, market: l.market, selection: l.selection, point: l.point ?? null, price: l.price },
      ),
    }),
  react: (seat, betId, emoji) =>
    rpc('bbc_react', { p_player: seat.playerId, p_secret: seat.secret, p_bet: betId, p_emoji: emoji }),
  addProps: (seat, gameId, props) =>
    rpc('bbc_add_props', { p_player: seat.playerId, p_secret: seat.secret, p_game_id: gameId, p_props: props, p_source: 'host' }),
  lockProp: (seat, marketId) =>
    rpc('bbc_lock_prop', { p_player: seat.playerId, p_secret: seat.secret, p_market: marketId }),
  settleProp: (seat, marketId, option) =>
    rpc('bbc_settle_prop', { p_player: seat.playerId, p_secret: seat.secret, p_market: marketId, p_option: option }),
  gradeLeg: (seat, legId, status) =>
    rpc('bbc_host_grade_leg', { p_player: seat.playerId, p_secret: seat.secret, p_leg: legId, p_status: status }),
  closeRoom: (seat) => rpc('bbc_close_room', { p_player: seat.playerId, p_secret: seat.secret }),
  addBot: (seat, persona) => rpc('bbc_add_bot', { p_player: seat.playerId, p_secret: seat.secret, p_persona: persona }),
  removeBot: (seat, botId) => rpc('bbc_remove_bot', { p_player: seat.playerId, p_secret: seat.secret, p_bot: botId }),
  botsTurn: (seat, reason = 'tick') =>
    fetch('/api/bots', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ playerId: seat.playerId, secret: seat.secret, reason }),
    }).then((r) => (r.ok ? r.json() : null)),
  hostFinal: (seat, gameId, away, home) =>
    rpc('bbc_host_final_score', { p_player: seat.playerId, p_secret: seat.secret, p_game: gameId, p_away: away, p_home: home }),
  loadProps: (gameId) =>
    fetch('/api/props', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ gameId }),
    }).then((r) => r.json()),

  useItem: (seat, itemId, { targetPlayer = null, targetBet = null, otherBet = null } = {}) =>
    rpc('bbc_use_item', {
      p_player: seat.playerId, p_secret: seat.secret, p_item: itemId,
      p_target_player: targetPlayer, p_target_bet: targetBet, p_other_bet: otherBet,
    }),
  postCall: (seat, question, options, seconds, gameId = null) =>
    rpc('bbc_post_calls', {
      p_player: seat.playerId, p_secret: seat.secret,
      p_calls: [{ question, options }], p_seconds: seconds, p_draft: false, p_source: 'host', p_game_id: gameId,
    }),
  setAutoCalls: (seat, on) => rpc('bbc_set_auto_calls', { p_player: seat.playerId, p_secret: seat.secret, p_on: on }),
  hostVoidLeg: (seat, legId, reason) => rpc('bbc_host_void_leg', { p_player: seat.playerId, p_secret: seat.secret, p_leg: legId, p_reason: reason }),
  hostVoidTicket: (seat, betId, reason) => rpc('bbc_host_void_ticket', { p_player: seat.playerId, p_secret: seat.secret, p_bet: betId, p_reason: reason }),
  hostVoidPlayer: (seat, gameId, playerId, reason) =>
    rpc('bbc_host_void_player', { p_player: seat.playerId, p_secret: seat.secret, p_game: gameId, p_player_id: playerId, p_reason: reason }),
  setPropMarkets: (seat, gameId, markets) =>
    rpc('bbc_set_prop_markets', { p_player: seat.playerId, p_secret: seat.secret, p_game: gameId, p_markets: markets }),
  setGameLength: (seat, minutes, endGameId = null) =>
    rpc('bbc_set_game_length', { p_player: seat.playerId, p_secret: seat.secret, p_minutes: minutes, p_end_game: endGameId }),
  checkRoomEnd: (roomId) => rpc('bbc_check_room_end', { p_room: roomId }),
  setGameDay: (seat, from, until) =>
    rpc('bbc_set_game_day', { p_player: seat.playerId, p_secret: seat.secret, p_from: from, p_until: until }),
  chat: (seat, message) => rpc('bbc_chat', { p_player: seat.playerId, p_secret: seat.secret, p_message: message }),
  goLive: (seat, gameId) =>
    fetch('/api/live', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ playerId: seat.playerId, secret: seat.secret, gameId }),
    }).then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.error || 'Could not open live betting. Try again.');
      return j;
    }),
  autoCalls: (seat) =>
    fetch('/api/calls', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ playerId: seat.playerId, secret: seat.secret }),
    }).then((r) => (r.ok ? r.json() : null)),
  launchCall: (seat, callId, seconds) =>
    rpc('bbc_launch_call', { p_player: seat.playerId, p_secret: seat.secret, p_call: callId, p_seconds: seconds }),
  discardCall: (seat, callId) =>
    rpc('bbc_discard_call', { p_player: seat.playerId, p_secret: seat.secret, p_call: callId }),
  answerCall: (seat, callId, option) =>
    rpc('bbc_answer_call', { p_player: seat.playerId, p_secret: seat.secret, p_call: callId, p_option: option }),
  resolveCall: (seat, callId, option) =>
    rpc('bbc_resolve_call', { p_player: seat.playerId, p_secret: seat.secret, p_call: callId, p_option: option }),

  // mode: "props" (needs gameId or null for room specials) | "calls" (situation text)
  async askBookie(seat, { mode = 'props', gameId = null, vibe = '', situation = '' }) {
    const res = await fetch('/.netlify/functions/bookie-background', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ playerId: seat.playerId, secret: seat.secret, mode, gameId, vibe, situation }),
    });
    if (!res.ok && res.status !== 202) throw new Error('The Bookie could not be reached. Try again.');
  },
  syncOdds: (sports) =>
    fetch('/api/odds', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sports }),
    }).then((r) => (r.ok ? r.json() : null)),
  // what the board can offer right now (no refresh): frozen sports and when they're back
  boardStatus: (sports) => fetch(`/api/odds?sports=${encodeURIComponent(sports.join(','))}`).then((r) => (r.ok ? r.json() : null)),
  liveSettle: (seat) =>
    fetch('/api/live-settle', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ playerId: seat.playerId, secret: seat.secret }),
    }).then((r) => (r.ok ? r.json() : null)),
  syncScores: () => fetch('/api/scores', { method: 'POST' }).then((r) => (r.ok ? r.json() : null)),
};
