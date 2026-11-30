import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from '../config.js';

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL || SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || SUPABASE_PUBLISHABLE_KEY,
  {
    // Accounts are optional; a logged-in session stays on this device until you log out.
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    // worker: heartbeats run in a Web Worker so the socket survives background tabs
    // (e.g. the TV tab sitting behind a full-screen game with the overlay popped out).
    realtime: { params: { eventsPerSecond: 20 }, worker: true },
  },
);
