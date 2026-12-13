import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, saveSeat } from '../lib/api.js';
import { SPORTS } from '../lib/sports.js';
import { CHARACTERS, preloadSprites } from '../lib/characters.js';
import CharacterPicker from '../components/CharacterPicker.jsx';
import { todayBounds } from '../lib/day.js';
import { shortDate } from '../lib/format.js';
import LengthPicker from '../components/LengthPicker.jsx';
import StartPlaying, { goToStart } from '../components/StartPlaying.jsx';
import AccountButton, { AccountSheet } from '../components/AccountSheet.jsx';
import MyGames from '../components/MyGames.jsx';
import { useAuth } from '../lib/account.jsx';

// Logged in: pre-fill the nickname and character you used last time.
function useProfileDefaults(setNickname, setAvatar) {
  const auth = useAuth();
  const { nickname, avatar } = auth?.profile || {};
  useEffect(() => {
    if (nickname) setNickname((n) => n || nickname);
    if (avatar) setAvatar(avatar);
  }, [nickname, avatar]); // eslint-disable-line react-hooks/exhaustive-deps
  return auth;
}
import { useToast } from '../components/Toasts.jsx';
import { supabase } from '../lib/supabase.js';

// "Until tonight's games end": the room ends when the last game on its slate goes final.
// Only games that can be picked count: sports with no lines today (frozen) and games with no
// prices are skipped, so a room never ends on a game nobody could bet.
async function applyLength(seat, length, sports, day, frozen = []) {
  if (length !== 'last') {
    if (length) await api.setGameLength(seat, length);
    return;
  }
  const { data } = await supabase
    .from('bbc_games')
    .select('id')
    .in('sport_key', sports.filter((k) => !frozen.includes(k)).concat(sports.every((k) => frozen.includes(k)) ? ['none'] : []))
    .eq('completed', false)
    .not('odds_updated_at', 'is', null)
    .gte('commence_time', day.from)
    .lt('commence_time', day.until)
    .order('commence_time', { ascending: false })
    .limit(1);
  if (data?.[0]) await api.setGameLength(seat, null, data[0].id);
  else await api.setGameLength(seat, 180); // nothing on the board yet: fall back to 3 hours
}

function HostForm() {
  const nav = useNavigate();
  const toast = useToast();
  const [roomName, setRoomName] = useState('Game Night');
  const [nickname, setNickname] = useState('');
  const [avatar, setAvatar] = useState('goat');
  const auth = useProfileDefaults(setNickname, setAvatar);
  const [sports, setSports] = useState(['americanfootball_nfl', 'americanfootball_ncaaf', 'basketball_nba']);
  const [bank, setBank] = useState(1000);
  const [length, setLength] = useState('last');
  const [busy, setBusy] = useState(false);
  // sports with no lines right now (the odds feed for them is used up) and when they're back
  const [status, setStatus] = useState({ frozen: [], lines_back: null });
  useEffect(() => {
    api.boardStatus(SPORTS.map((x) => x.key)).then((r) => r?.ok && setStatus({ frozen: r.frozen || [], lines_back: r.lines_back || null })).catch(() => {});
  }, []);
  const frozenPicked = sports.filter((k) => status.frozen.includes(k));
  const toggle = (k) => setSports((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]));
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api.createRoom({ roomName, nickname, avatar, sports, startingBank: bank });
      const seat = { playerId: r.player_id, secret: r.secret };
      saveSeat(r.code, seat);
      auth?.rememberProfile(nickname, avatar);
      // A room is one game night: today's slate in this device's time zone.
      const day = todayBounds();
      await api.setGameDay(seat, day.from, day.until);
      await applyLength(seat, length, sports, day, status.frozen);
      await api.setAutoCalls(seat, true); // Quick Calls on: the easiest way for anyone to play along
      nav(`/r/${r.code}`);
    } catch (err) {
      toast(err.message, 'error');
      setBusy(false);
    }
  };
  return (
    <form className="panel" id="start" onSubmit={submit}>
      <h2>Host a room</h2>
      <label className="field">
        <span>Room name</span>
        <input value={roomName} maxLength={60} onChange={(e) => setRoomName(e.target.value)} />
      </label>
      <label className="field">
        <span>Your nickname</span>
        <input value={nickname} maxLength={20} onChange={(e) => setNickname(e.target.value)} required />
      </label>
      <CharacterPicker value={avatar} onChange={setAvatar} />
      <fieldset className="field">
        <legend>Sports on the board</legend>
        <div className="chip-row wrap">
          {SPORTS.map((s) => (
            <button type="button" key={s.key} className={`chip ${sports.includes(s.key) ? 'on' : ''} ${status.frozen.includes(s.key) ? 'off-today' : ''}`} aria-pressed={sports.includes(s.key)} onClick={() => toggle(s.key)}>
              {s.short}
              {status.frozen.includes(s.key) && <small> · off</small>}
            </button>
          ))}
        </div>
        {frozenPicked.length > 0 && (
          <p className="hint warn">
            No {frozenPicked.map((k) => SPORTS.find((x) => x.key === k)?.short || k).join(' or ')} picks {status.lines_back ? `until ${shortDate(status.lines_back)}` : 'today'}. Their games show on the board, but nobody can pick them.
          </p>
        )}
      </fieldset>
      <fieldset className="field">
        <legend>Starting Bucks</legend>
        <div className="chip-row wrap">
          {[500, 1000, 5000, 10000].map((b) => (
            <button type="button" key={b} className={`chip ${bank === b ? 'on' : ''}`} aria-pressed={bank === b} onClick={() => setBank(b)}>
              {b.toLocaleString()}
            </button>
          ))}
        </div>
      </fieldset>
      <LengthPicker value={length} onChange={setLength} />
      <p className="hint">A room is one game night: the board shows today&apos;s games.</p>
      <button className="btn btn-go big" disabled={busy || !nickname.trim() || !sports.length}>
        {busy ? 'Opening…' : 'Open the room'}
      </button>
    </form>
  );
}

const BOT_ORDER = ['fade', 'lock', 'parlay', 'vibes', 'sharp'];

function SoloForm() {
  const nav = useNavigate();
  const toast = useToast();
  const [nickname, setNickname] = useState('');
  const [avatar, setAvatar] = useState('tiger');
  const auth = useProfileDefaults(setNickname, setAvatar);
  const [bots, setBots] = useState(3);
  const [length, setLength] = useState('last');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api.createRoom({
        roomName: 'Solo vs Bots',
        nickname,
        avatar,
        sports: ['americanfootball_nfl', 'americanfootball_ncaaf', 'basketball_nba', 'icehockey_nhl'],
        startingBank: 1000,
      });
      const seat = { playerId: r.player_id, secret: r.secret };
      saveSeat(r.code, seat);
      auth?.rememberProfile(nickname, avatar);
      const day = todayBounds();
      await api.setGameDay(seat, day.from, day.until);
      await applyLength(seat, length, ['americanfootball_nfl', 'americanfootball_ncaaf', 'basketball_nba', 'icehockey_nhl'], day);
      for (const persona of BOT_ORDER.slice(0, bots)) await api.addBot(seat, persona);
      await api.setAutoCalls(seat, true);
      nav(`/r/${r.code}`);
    } catch (err) {
      toast(err.message, 'error');
      setBusy(false);
    }
  };
  return (
    <form className="panel solo" onSubmit={submit}>
      <h2>Play solo</h2>
      <p className="muted">Take on computer players run by Claude on today&apos;s games. They bet, answer Quick Calls, throw items and talk trash.</p>
      <label className="field">
        <span>Your nickname</span>
        <input value={nickname} maxLength={20} onChange={(e) => setNickname(e.target.value)} required />
      </label>
      <CharacterPicker value={avatar} onChange={setAvatar} />
      <fieldset className="field">
        <legend>Opponents</legend>
        <div className="chip-row wrap">
          {[1, 2, 3, 4, 5].map((n) => (
            <button type="button" key={n} className={`chip ${bots === n ? 'on' : ''}`} aria-pressed={bots === n} onClick={() => setBots(n)}>
              {n} bot{n === 1 ? '' : 's'}
            </button>
          ))}
        </div>
      </fieldset>
      <LengthPicker value={length} onChange={setLength} />
      <button className="btn btn-go big" disabled={busy || !nickname.trim()}>
        {busy ? 'Dealing in the bots…' : 'Start a solo game'}
      </button>
    </form>
  );
}

function JoinForm() {
  const nav = useNavigate();
  const [code, setCode] = useState('');
  return (
    <form className="panel join-quick" onSubmit={(e) => { e.preventDefault(); nav(`/r/${code.trim().toUpperCase()}`); }}>
      <h2>Join a room</h2>
      <label className="field">
        <span>Room code</span>
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/[^a-z0-9]/gi, '').slice(0, 5).toUpperCase())}
          placeholder="K7QXM"
          className="code-input"
          autoCapitalize="characters"
          autoComplete="off"
        />
      </label>
      <button className="btn btn-go big" disabled={code.length !== 5}>
        Find my friends
      </button>
    </form>
  );
}

export default function Home() {
  useEffect(() => preloadSprites(), []);
  // Arriving from a "Start playing" button on another page (/#start): jump to the form.
  useEffect(() => {
    if (window.location.hash === '#start') setTimeout(goToStart, 150);
  }, []);
  const [sheet, setSheet] = useState(null);
  return (
    <div className="home">
      <AccountButton className="corner" />
      <StartPlaying />
      <AccountSheet open={!!sheet} startMode={sheet || 'login'} onClose={() => setSheet(null)} />
      <header className="hero">
        <h1 className="wordmark">Bad Beat Club</h1>
        <p className="hero-sub">
          The party game for watching sports with friends. Real games, fake money, and a pocketful of items to throw at each other.
        </p>
        <a className="btn btn-intro" href="/watch/">
          ▶ Watch the 1-minute intro
        </a>
        <div className="starting-line" aria-label="The cast">
          {CHARACTERS.map((c, i) => (
            <img key={c.key} src={`/avatars/${c.key}-idle.webp`} alt={`${c.name} the ${c.species}`} width="120" height="120" style={{ '--i': i }} />
          ))}
        </div>
      </header>

      <div className="home-games">
        <MyGames onLogin={() => setSheet('signup')} />
      </div>
      <main className="home-forms">
        <HostForm />
        <div className="home-side">
          <JoinForm />
          <SoloForm />
          <section className="panel how">
            <h2>How a night works</h2>
            <ol>
              <li>
                <b>Open a room</b> and share the code. Everyone picks a character and gets the same stack of Bucks.
              </li>
              <li>
                <b>Bet, call and throw.</b> Back real games, answer 60-second Quick Calls, and fire Blue Shells and bananas at whoever is winning.
              </li>
              <li>
                <b>Beat the clock.</b> The host sets the game length. Most Bucks at the final whistle takes the night.
              </li>
            </ol>
            <p className="fine">Play money only. No deposits, no cash-outs, no prizes.</p>
          </section>
        </div>
      </main>

      <footer className="site-foot">
        Built by{' '}
        <a href="https://techboxsolution.com/" target="_blank" rel="noreferrer">
          TechBox Solutions
        </a>
        , custom tools for small businesses.
      </footer>
    </div>
  );
}
