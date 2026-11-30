import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { useAuth } from '../lib/account.jsx';
import { useToast } from './Toasts.jsx';

// Log in / create account / forgot password / set a new password / your account.
export function AccountSheet({ open, onClose, startMode = 'login' }) {
  const auth = useAuth();
  const toast = useToast();
  const [mode, setMode] = useState(startMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [note, setNote] = useState(null);

  useEffect(() => {
    if (open) {
      setMode(auth.recovery ? 'reset' : auth.user ? 'account' : startMode);
      setError(null);
      setNote(null);
      setPassword('');
    }
  }, [open, startMode, auth.recovery, auth.user]);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;

  const go = (m) => {
    setMode(m);
    setError(null);
    setNote(null);
  };
  const run = async (fn) => {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const submit = (e) => {
    e.preventDefault();
    if (mode === 'login')
      run(async () => {
        await auth.logIn(email.trim(), password);
        toast('Welcome back 👋 Your games are synced.', 'good');
        onClose();
      });
    if (mode === 'signup')
      run(async () => {
        if (password.length < 8) throw new Error('Use a password with at least 8 characters.');
        const r = await auth.signUp(email.trim(), password);
        if (r.needsConfirm) go('confirm');
        else {
          toast('Account created 🎉 Your games on this device are saved to it.', 'good');
          onClose();
        }
      });
    if (mode === 'forgot')
      run(async () => {
        await auth.sendReset(email.trim());
        setNote(`If there's an account for ${email.trim()}, a reset link is on its way.`);
      });
    if (mode === 'reset')
      run(async () => {
        if (password.length < 8) throw new Error('Use a password with at least 8 characters.');
        await auth.setNewPassword(password);
        toast('Password updated. You’re logged in.', 'good');
        onClose();
      });
  };

  const title = { login: 'Log in', signup: 'Create an account', forgot: 'Reset your password', reset: 'Set a new password', confirm: 'Check your email', account: 'Your account' }[mode];

  // Rendered at the top of the page so it never ends up inside another form (a form
  // inside a form makes the browser submit the outer one).
  return createPortal(
    <div className="tut-backdrop" role="dialog" aria-modal="true" aria-labelledby="acct-title" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="tut-card acct-card">
        <button type="button" className="tut-skip link" onClick={onClose}>
          Close
        </button>
        <h2 id="acct-title">{title}</h2>

        {mode === 'account' && auth.user && (
          <>
            <p className="acct-lede">
              Signed in as <b>{auth.user.email}</b>
            </p>
            <p className="muted">
              Your games are saved to this account. Log in on any phone or computer to jump back in.
              {auth.games.length ? ` ${auth.games.length} game${auth.games.length === 1 ? '' : 's'} saved.` : ''}
            </p>
            <Link className="btn btn-go big acct-stats" to="/me" onClick={onClose}>
              📊 Your stats &amp; history
            </Link>
            <button
              type="button"
              className="btn btn-ghost big"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await auth.logOut();
                  toast('Logged out. Your games left this browser with you.', 'good');
                  onClose();
                })
              }
            >
              Log out
            </button>
          </>
        )}

        {mode === 'confirm' && (
          <>
            <p className="acct-lede">
              We sent a link to <b>{email.trim()}</b>. Tap it to confirm, then you&apos;re in.
            </p>
            <p className="muted">Nothing there? Check spam, or send it again.</p>
            {note && <p className="acct-note">{note}</p>}
            {error && <p className="error">{error}</p>}
            <div className="tut-actions">
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => run(async () => { await auth.resendConfirm(email.trim()); setNote('Sent again.'); })}>
                Send again
              </button>
              <button type="button" className="btn btn-go" onClick={() => go('login')}>
                I confirmed it
              </button>
            </div>
          </>
        )}

        {['login', 'signup', 'forgot', 'reset'].includes(mode) && (
          <form className="acct-form" onSubmit={submit}>
            {mode === 'signup' && <p className="muted acct-why">Optional. Guests play fine. An account saves your games so you can get back in from any device.</p>}
            {mode !== 'reset' && (
              <label className="field">
                <span>Email</span>
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" inputMode="email" required autoFocus />
              </label>
            )}
            {mode !== 'forgot' && (
              <label className="field">
                <span>{mode === 'reset' ? 'New password' : 'Password'}</span>
                <span className="pw-row">
                  <input
                    type={show ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    minLength={mode === 'login' ? undefined : 8}
                    required
                    autoFocus={mode === 'reset'}
                  />
                  <button type="button" className="link" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>
                    {show ? 'Hide' : 'Show'}
                  </button>
                </span>
                {mode !== 'login' && <small className="muted">At least 8 characters.</small>}
              </label>
            )}
            {note && <p className="acct-note">{note}</p>}
            {error && <p className="error">{error}</p>}
            {mode === 'login' && /confirm your email/i.test(error || '') && (
              <button type="button" className="link" onClick={() => run(async () => { await auth.resendConfirm(email.trim()); setNote('Confirmation link sent again.'); })}>
                Send the confirmation link again
              </button>
            )}
            <button type="submit" className="btn btn-go big" disabled={busy}>
              {busy ? 'One sec…' : { login: 'Log in', signup: 'Create account', forgot: 'Send reset link', reset: 'Save password' }[mode]}
            </button>
            <div className="acct-links">
              {mode === 'login' && (
                <>
                  <button type="button" className="link" onClick={() => go('forgot')}>
                    Forgot password?
                  </button>
                  <button type="button" className="link" onClick={() => go('signup')}>
                    New here? Create an account
                  </button>
                </>
              )}
              {mode === 'signup' && (
                <button type="button" className="link" onClick={() => go('login')}>
                  Have an account? Log in
                </button>
              )}
              {mode === 'forgot' && (
                <button type="button" className="link" onClick={() => go('login')}>
                  Back to log in
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body,
  );
}

// The corner pill: "Log in" for guests, your name when signed in. Opens the sheet.
export default function AccountButton({ className = '' }) {
  const auth = useAuth();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (auth?.recovery) setOpen(true);
  }, [auth?.recovery]);
  if (!auth?.ready) return null;
  const name = auth.profile.nickname || auth.user?.email?.split('@')[0];
  return (
    <>
      <button type="button" className={`account-btn ${className}`} onClick={() => setOpen(true)}>
        👤 {auth.user ? name : 'Log in'}
      </button>
      <AccountSheet open={open} onClose={() => { setOpen(false); auth.clearRecovery(); }} />
    </>
  );
}
