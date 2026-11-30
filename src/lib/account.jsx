import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { supabase } from './supabase.js';
import { allSeats, forgetSeat, saveSeat } from './api.js';

// Optional accounts (email + password via Supabase Auth). Guests never need one: their seats
// live on the device. When someone is logged in, every seat on this device is linked to the
// account, and the account's seats are copied onto any browser they log in from.
const AuthCtx = createContext(null);

const site = () => `${window.location.origin}/`;

function friendly(error) {
  const m = String(error?.message || error || '');
  if (/invalid login credentials/i.test(m)) return "That email and password don't match.";
  if (/email not confirmed/i.test(m)) return 'Confirm your email first. The link is in your inbox.';
  if (/already registered|already been registered|user already exists/i.test(m)) return 'There is already an account for that email. Log in instead.';
  if (/password should be at least|weak password/i.test(m)) return 'Use a password with at least 8 characters.';
  if (/rate limit|too many/i.test(m)) return 'Too many tries. Wait a minute and try again.';
  if (/valid email|invalid email|unable to validate email|email address .* is invalid/i.test(m)) return 'That email address doesn’t look right. Use the one you check.';
  if (/sending.*email|email.*not authorized|smtp/i.test(m)) return "We couldn't send the email right now. Try again later.";
  return m || 'Something went wrong. Try again.';
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [ready, setReady] = useState(false);
  const [games, setGames] = useState([]); // the account's seats (bbc_my_seats)
  const [recovery, setRecovery] = useState(false); // arrived from a password-reset link

  // Link this device's seats to the account, then bring the account's seats onto this device.
  const sync = useCallback(async () => {
    const local = Object.values(allSeats()).map((s) => ({ player_id: s.playerId, secret: s.secret }));
    if (local.length) await supabase.rpc('bbc_claim_seats', { p_seats: local });
    const { data, error } = await supabase.rpc('bbc_my_seats');
    if (error) return [];
    const have = allSeats();
    for (const g of data || []) if (!have[g.code]) saveSeat(g.code, { playerId: g.player_id, secret: g.secret }, { link: false });
    setGames(data || []);
    return data || [];
  }, []);

  useEffect(() => {
    let alive = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!alive) return;
      setSession(data.session);
      setReady(true);
      if (data.session) sync();
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'PASSWORD_RECOVERY') setRecovery(true);
      if (event === 'SIGNED_IN') setTimeout(sync, 0);
      if (event === 'SIGNED_OUT') setGames([]);
    });
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, [sync]);

  const value = useMemo(() => {
    const user = session?.user || null;
    return {
      ready,
      user,
      games,
      recovery,
      sync,
      profile: user?.user_metadata || {},
      async signUp(email, password) {
        const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: site() } });
        if (error) throw new Error(friendly(error));
        // Supabase answers a sign-up for an existing email with a user that has no identities.
        if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
          throw new Error('There is already an account for that email. Log in instead.');
        }
        return { needsConfirm: !data.session };
      },
      async logIn(email, password) {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw new Error(friendly(error));
      },
      async resendConfirm(email) {
        const { error } = await supabase.auth.resend({ type: 'signup', email, options: { emailRedirectTo: site() } });
        if (error) throw new Error(friendly(error));
      },
      async sendReset(email) {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: site() });
        if (error) throw new Error(friendly(error));
      },
      async setNewPassword(password) {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw new Error(friendly(error));
        setRecovery(false);
      },
      clearRecovery: () => setRecovery(false),
      // Log out also takes the account's games off this browser (handy on a friend's phone).
      async logOut() {
        for (const g of games) forgetSeat(g.code);
        await supabase.auth.signOut();
      },
      // Remember the last nickname and character so forms can pre-fill them.
      rememberProfile(nickname, avatar) {
        if (!user) return;
        const m = user.user_metadata || {};
        if (m.nickname === nickname && m.avatar === avatar) return;
        supabase.auth.updateUser({ data: { nickname, avatar } }).then(() => {});
      },
    };
  }, [session, ready, games, recovery, sync]);

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export const useAuth = () => useContext(AuthCtx);
