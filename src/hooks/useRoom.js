import { useEffect, useReducer, useRef, useCallback } from 'react';
import { supabase } from '../lib/supabase.js';

// Everything about one room, kept live with Supabase Realtime.
const TABLES = [
  ['bbc_players', 'players'],
  ['bbc_markets', 'markets'],
  ['bbc_bets', 'bets'],
  ['bbc_bet_legs', 'legs'],
  ['bbc_reactions', 'reactions'],
  ['bbc_items', 'items'],
  ['bbc_calls', 'calls'],
  ['bbc_call_answers', 'answers'],
  ['bbc_live_windows', 'windows'],
];

const keyOf = (table, row) => (table === 'answers' ? `${row.call_id}:${row.player_id}` : row.id);
const index = (table, rows) => Object.fromEntries((rows || []).map((r) => [keyOf(table, r), r]));

const empty = {
  status: 'loading', room: null, players: {}, markets: {}, bets: {}, legs: {},
  reactions: {}, items: {}, calls: {}, answers: {}, windows: {}, events: [],
};

function reducer(s, a) {
  switch (a.type) {
    case 'notfound':
      return { ...empty, status: 'notfound' };
    case 'loaded':
      return { ...a.data, status: 'ready' };
    case 'upsert': {
      const k = keyOf(a.table, a.row);
      return { ...s, [a.table]: { ...s[a.table], [k]: { ...s[a.table][k], ...a.row } } };
    }
    case 'remove': {
      if (!s[a.table][a.key]) return s;
      const next = { ...s[a.table] };
      delete next[a.key];
      return { ...s, [a.table]: next };
    }
    case 'room':
      return { ...s, room: { ...s.room, ...a.row } };
    case 'event':
      if (s.events.some((e) => e.id === a.row.id)) return s;
      return { ...s, events: [a.row, ...s.events].slice(0, 300) };
    default:
      return s;
  }
}

export function useRoom(code, { onEvent } = {}) {
  const [state, dispatch] = useReducer(reducer, empty);
  const reloadRef = useRef(null);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    let cancelled = false;
    let channel;
    (async () => {
      const { data: room } = await supabase.from('bbc_rooms').select('*').eq('code', code.toUpperCase()).maybeSingle();
      if (cancelled) return;
      if (!room) {
        dispatch({ type: 'notfound' });
        return;
      }
      const id = room.id;

      const loadAll = async () => {
        const q = (t) => supabase.from(t).select('*').eq('room_id', id);
        const [r, ...rest] = await Promise.all([
          supabase.from('bbc_rooms').select('*').eq('id', id).single(),
          ...TABLES.map(([t]) => q(t).limit(5000)),
          supabase.from('bbc_events').select('*').eq('room_id', id).order('id', { ascending: false }).limit(300),
        ]);
        if (cancelled) return;
        const events = rest.pop().data || [];
        const data = { room: r.data, events };
        TABLES.forEach(([, key], i) => (data[key] = index(key, rest[i].data)));
        dispatch({ type: 'loaded', data });
      };
      reloadRef.current = loadAll;

      channel = supabase.channel(`bbc-room-${id}`);
      for (const [table, key] of TABLES) {
        channel.on('postgres_changes', { event: '*', schema: 'public', table, filter: `room_id=eq.${id}` }, (p) => {
          if (p.eventType === 'DELETE') {
            if (p.old?.id) dispatch({ type: 'remove', table: key, key: p.old.id });
          } else dispatch({ type: 'upsert', table: key, row: p.new });
        });
      }
      // Reaction deletes arrive with only the primary key, so listen unfiltered.
      channel.on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'bbc_reactions' }, (p) =>
        dispatch({ type: 'remove', table: 'reactions', key: p.old.id }),
      );
      channel.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'bbc_events', filter: `room_id=eq.${id}` }, (p) => {
        dispatch({ type: 'event', row: p.new });
        onEventRef.current?.(p.new);
      });
      channel.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'bbc_rooms', filter: `id=eq.${id}` }, (p) =>
        dispatch({ type: 'room', row: p.new }),
      );
      // (Re)load after every (re)subscribe so nothing is missed while disconnected.
      channel.subscribe((status) => {
        if (status === 'SUBSCRIBED') loadAll();
      });
      // Show something fast even before the socket connects.
      loadAll();
    })();

    const onVisible = () => document.visibilityState === 'visible' && reloadRef.current?.();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      if (channel) supabase.removeChannel(channel);
    };
  }, [code]);

  const reload = useCallback(() => reloadRef.current?.(), []);
  return { ...state, reload };
}
