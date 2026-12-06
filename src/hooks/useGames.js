import { useEffect, useState, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabase.js';
import { api } from '../lib/api.js';

// Games on the board for the room's sports, plus any games referenced by tickets.
export function useGames(sports, ticketGameIds = []) {
  const [games, setGames] = useState({});
  const [demo, setDemo] = useState(false);
  const [backup, setBackup] = useState([]); // sports on the ESPN backup: pregame lines only
  const [syncing, setSyncing] = useState(false);
  const sportsKey = [...(sports || [])].sort().join(',');
  const idsKey = [...new Set(ticketGameIds)].sort().join(',');
  const idsRef = useRef([]);
  idsRef.current = idsKey ? idsKey.split(',') : [];

  const load = useCallback(async () => {
    const list = sportsKey ? sportsKey.split(',') : [];
    const since = new Date(Date.now() - 12 * 3600_000).toISOString();
    const out = {};
    if (list.length) {
      const { data } = await supabase
        .from('bbc_games')
        .select('*')
        .in('sport_key', list)
        .gt('commence_time', since)
        .order('commence_time')
        .limit(500);
      for (const g of data || []) out[g.id] = g;
    }
    const missing = idsRef.current.filter((id) => !out[id]);
    if (missing.length) {
      const { data } = await supabase.from('bbc_games').select('*').in('id', missing.slice(0, 200));
      for (const g of data || []) out[g.id] = g;
    }
    setGames(out);
  }, [sportsKey]);

  const sync = useCallback(async () => {
    const list = sportsKey ? sportsKey.split(',') : [];
    if (!list.length) return;
    setSyncing(true);
    try {
      const res = await api.syncOdds(list);
      if (res) {
        setDemo(!!res.demo);
        setBackup(res.backup || []);
      }
    } catch {
      /* offline or running without functions: show whatever is cached */
    } finally {
      setSyncing(false);
      load();
    }
  }, [sportsKey, load]);

  useEffect(() => {
    load();
    sync();
    const t = setInterval(sync, 10 * 60_000);
    return () => clearInterval(t);
  }, [load, sync]);

  useEffect(() => {
    if (idsKey) load();
  }, [idsKey, load]);

  // Live odds/score updates.
  useEffect(() => {
    if (!sportsKey) return;
    const ch = supabase
      .channel(`bbc-games-${sportsKey}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bbc_games', filter: `sport_key=in.(${sportsKey})` }, (p) => {
        if (p.new?.id) setGames((g) => ({ ...g, [p.new.id]: { ...g[p.new.id], ...p.new } }));
      })
      .subscribe();
    return () => supabase.removeChannel(ch);
  }, [sportsKey]);

  return { games, demo, backup, syncing, refresh: sync, reload: load };
}
