import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.js';

// Who has the room open right now. When a phone sleeps its socket drops, the
// presence entry lapses, and that player's character dozes off on the track.
// Their seat is never lost: on wake, the socket reconnects and they pop back up.
export function usePresence(roomId, playerId) {
  const [online, setOnline] = useState(() => new Set());

  useEffect(() => {
    if (!roomId) return undefined;
    const channel = supabase.channel(`bbc-presence-${roomId}`, {
      config: { presence: { key: playerId || `viewer-${Math.random().toString(36).slice(2)}` } },
    });
    const sync = () => setOnline(new Set(Object.keys(channel.presenceState())));
    channel
      .on('presence', { event: 'sync' }, sync)
      .on('presence', { event: 'join' }, sync)
      .on('presence', { event: 'leave' }, sync)
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED' && playerId) await channel.track({ at: Date.now() });
      });

    const wake = async () => {
      if (document.visibilityState === 'visible' && playerId) {
        try {
          await channel.track({ at: Date.now() });
        } catch {
          /* the socket will retrack on reconnect */
        }
      }
    };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    return () => {
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
      supabase.removeChannel(channel);
    };
  }, [roomId, playerId]);

  return online;
}
