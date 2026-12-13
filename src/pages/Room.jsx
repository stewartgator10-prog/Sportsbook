import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useRoom } from '../hooks/useRoom.js';
import { useGames } from '../hooks/useGames.js';
import { useNow } from '../hooks/useNow.js';
import { usePresence } from '../hooks/usePresence.js';
import { useMoods } from '../hooks/useMoods.js';
import { useMedia } from '../hooks/useMedia.js';
import { api, getSeat, saveSeat, forgetSeat } from '../lib/api.js';
import { fmtBucks } from '../lib/format.js';
import { LIVE_RESETS } from '../lib/sports.js';
import { onSlate } from '../lib/day.js';
import { PROP_MARKETS } from '../lib/props.js';
import { nick } from '../lib/plain.js';
import Explainer from '../components/Explainer.jsx';
import { CHARACTERS } from '../lib/characters.js';
import Track from '../components/Track.jsx';
import Board, { PropCard } from '../components/Board.jsx';
import BetSlip from '../components/BetSlip.jsx';
import Ticket from '../components/Ticket.jsx';
import Feed from '../components/Feed.jsx';
import ChatBox from '../components/ChatBox.jsx';
import GameClock, { timeUp } from '../components/GameClock.jsx';
import Tutorial, { tutorialSeen } from '../components/Tutorial.jsx';
import ItemTray from '../components/ItemTray.jsx';
import QuickCall, { KIND } from '../components/QuickCall.jsx';
import HostPanel from '../components/HostPanel.jsx';
import HitFlash from '../components/HitFlash.jsx';
import Podium from '../components/Podium.jsx';
import Avatar from '../components/Avatar.jsx';
import CharacterPicker from '../components/CharacterPicker.jsx';
import { useToast } from '../components/Toasts.jsx';
import StartPlaying from '../components/StartPlaying.jsx';
import Recap from '../components/Recap.jsx';
import { useAuth } from '../lib/account.jsx';
import AccountButton from '../components/AccountSheet.jsx';

// Bets the play-by-play can settle before the final (see netlify/lib/livesettle.mjs).
const LIVE_SETTLE_MARKETS = new Set(['player_td', 'player_first_td', 'player_pass_tds', 'totals']);

function JoinRoom({ room, players, onJoined }) {
  const toast = useToast();
  const auth = useAuth();
  const taken = players.map((p) => p.avatar);
  const [nickname, setNickname] = useState(() => auth?.profile?.nickname || '');
  const [avatar, setAvatar] = useState(() => {
    const mine = auth?.profile?.avatar;
    return mine && !taken.includes(mine) ? mine : CHARACTERS.find((c) => !taken.includes(c.key))?.key || 'goat';
  });
  const [busy, setBusy] = useState(false);
  const join = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api.joinRoom({ code: room.code, nickname, avatar });
      auth?.rememberProfile(nickname, avatar);
      onJoined({ playerId: r.player_id, secret: r.secret });
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="join-page">
      <form className="panel join" onSubmit={join}>
        <p className="kicker">You're invited to</p>
        <h1 className="join-title">{room.name}</h1>
        <p className="muted">
          {players.length} {players.length === 1 ? 'player' : 'players'} in the room. Everyone starts with {fmtBucks(room.starting_bank)} Bucks.
        </p>
        <label className="field">
          <span>Your nickname</span>
          <input value={nickname} maxLength={20} onChange={(e) => setNickname(e.target.value)} autoFocus required />
        </label>
        <CharacterPicker value={avatar} onChange={setAvatar} taken={taken} />
        <button className="btn btn-go big" disabled={busy || !nickname.trim()}>
          {busy ? 'Joining…' : 'Pull up a stool'}
        </button>
        <p className="fine join-acct">
          {auth?.user ? 'This seat will be saved to your account.' : 'Playing as a guest. Already in this game on another device?'} {!auth?.user && <AccountButton className="inline" />}
        </p>
      </form>
    </main>
  );
}

export default function Room() {
  const { code } = useParams();
  const toast = useToast();
  const [seat, setSeat] = useState(() => getSeat(code));
  const auth = useAuth();
  const [seatSync, setSeatSync] = useState(false);
  useEffect(() => {
    if (seat || !auth?.user) return undefined;
    let alive = true;
    setSeatSync(true);
    auth.sync().then(() => {
      if (!alive) return;
      const s = getSeat(code);
      if (s) setSeat(s);
      setSeatSync(false);
    });
    return () => {
      alive = false;
    };
  }, [seat, auth?.user?.id, code]); // eslint-disable-line react-hooks/exhaustive-deps
  const r = useRoom(code);
  const now = useNow(1000);
  const wide = useMedia('(min-width: 1000px)');
  const players = Object.values(r.players);
  const me = seat ? r.players[seat.playerId] : null;
  const isHost = !!me?.is_host;
  const online = usePresence(r.room?.id, me?.id);
  const { moods, projectiles, clearShot } = useMoods(r.events);

  // Derived indexes
  const legsByBet = useMemo(() => {
    const m = {};
    for (const l of Object.values(r.legs)) (m[l.bet_id] ||= []).push(l);
    return m;
  }, [r.legs]);
  const reactionsByBet = useMemo(() => {
    const m = {};
    for (const x of Object.values(r.reactions)) (m[x.bet_id] ||= []).push(x);
    return m;
  }, [r.reactions]);
  const pendingByPlayer = useMemo(() => {
    const m = {};
    for (const b of Object.values(r.bets)) if (b.status === 'pending') m[b.player_id] = (m[b.player_id] || 0) + Number(b.stake);
    return m;
  }, [r.bets]);
  // Games referenced by tickets or Quick Calls load even if they're off the board.
  const ticketGameIds = useMemo(
    () => [...Object.values(r.legs).map((l) => l.game_id), ...Object.values(r.calls).map((c) => c.game_id)].filter(Boolean),
    [r.legs, r.calls],
  );
  const { games, demo, backup, frozen: noLines, propsBack, linesBack, syncing } = useGames(r.room?.sports, ticketGameIds);

  // Nudge settlement while bets ride on games that should be finishing.
  useEffect(() => {
    const needs = () =>
      Object.values(r.legs).some((l) => {
        const g = games[l.game_id];
        return l.status === 'pending' && g && new Date(g.commence_time).getTime() < Date.now();
      });
    const ping = () => needs() && api.syncScores().catch(() => {});
    ping();
    const t = setInterval(ping, 2 * 60_000);
    return () => clearInterval(t);
  }, [r.legs, games]);

  // ── Slip ──
  const [slip, setSlip] = useState([]);
  const [slipOpen, setSlipOpen] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [slipError, setSlipError] = useState(null);
  const selected = useMemo(() => new Set(slip.map((l) => l.key)), [slip]);
  const onPick = useCallback((leg) => {
    setSlipError(null);
    setSlip((s) => {
      if (s.some((l) => l.key === leg.key)) return s.filter((l) => l.key !== leg.key);
      const next = s.filter((l) => l.group !== leg.group);
      return next.length >= 12 ? next : [...next, leg];
    });
  }, []);
  const frozen = me?.frozen_until && new Date(me.frozen_until).getTime() > now;
  const clockOut = timeUp(r.room, now);

  // First time this device sits down in a room: walk them through it.
  const [tutOpen, setTutOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const roomOpenNow = r.room?.status === 'open';
  useEffect(() => {
    if (me?.id && roomOpenNow && !tutorialSeen()) setTutOpen(true);
  }, [me?.id, roomOpenNow]);

  // ── Live windows: per game, the open window (if any), loading state, and my resets left ──
  const liveByGame = useMemo(() => {
    const m = {};
    for (const w of Object.values(r.windows)) {
      const g = (m[w.game_id] ||= { open: null, loading: false, used: 0 });
      if (w.status === 'open' && new Date(w.closes_at).getTime() > now && (!g.open || w.closes_at > g.open.closes_at)) {
        g.open = w;
        g.openedBy = r.players[w.opened_by]?.nickname;
      }
      if (w.status === 'loading' && now - new Date(w.opened_at).getTime() < 20_000) g.loading = true;
      if (w.opened_by === me?.id && w.status !== 'failed') g.used += 1;
    }
    for (const g of Object.values(m)) g.left = LIVE_RESETS - g.used;
    return m;
  }, [r.windows, r.players, me?.id, now]);
  const [going, setGoing] = useState(null);
  const goLive = async (gameId) => {
    if (!seat || going) return;
    setGoing(gameId);
    try {
      const res = await api.goLive(seat, gameId);
      toast(`🔴 Live for 90 seconds. ${res.resets_left} reset${res.resets_left === 1 ? '' : 's'} left on this game.`, 'good');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setGoing(null);
    }
  };
  // Tell everyone else when someone opens a live window.
  const lastLive = useRef(null);
  useEffect(() => {
    const e = r.events.find((x) => x.kind === 'live_open');
    if (!e) return;
    if (lastLive.current === null) {
      lastLive.current = e.id; // don't replay history
      return;
    }
    if (e.id === lastLive.current) return;
    lastLive.current = e.id;
    if (e.player_id !== me?.id) toast(e.message, 'good');
  }, [r.events, me?.id, toast]);

  // Your own pick settled mid-game: a toast, wherever you are in the app.
  const lastLiveSettle = useRef(null);
  useEffect(() => {
    const e = r.events.find((x) => x.kind === 'ai_graded' && x.payload?.live);
    if (!e) return;
    if (lastLiveSettle.current === null) {
      lastLiveSettle.current = e.id; // don't replay history
      return;
    }
    if (e.id <= lastLiveSettle.current) return;
    const fresh = r.events.filter((x) => x.kind === 'ai_graded' && x.payload?.live && x.id > lastLiveSettle.current);
    lastLiveSettle.current = e.id;
    for (const x of fresh.reverse()) {
      if (!me || !(x.payload.holder_ids || []).includes(me.id)) continue;
      const won = x.payload.status === 'won';
      toast(`${won ? '🎯 LIVE HIT' : '💥 LIVE MISS'}: your ${x.payload.label || 'pick'}${won ? ' just came in!' : ' is dead.'}`, won ? 'good' : 'error');
    }
  }, [r.events, me, toast]);

  const place = async ({ mode, stake }) => {
    setPlacing(true);
    setSlipError(null);
    try {
      if (mode === 'singles') {
        for (const l of slip) await api.placeBet(seat, stake, [l]);
      } else {
        await api.placeBet(seat, stake, slip);
      }
      toast(mode === 'singles' ? `${slip.length} tickets in 🎟️` : 'Ticket in 🎟️', 'good');
      setSlip([]);
      setSlipOpen(false);
    } catch (e) {
      setSlipError(e.message);
    } finally {
      setPlacing(false);
    }
  };

  const react = async (betId, emoji) => {
    if (!seat || !me) return;
    try {
      await api.react(seat, betId, emoji);
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  // A seat saved on this device that no longer exists in the room (checked once, on first load).
  const [seatChecked, setSeatChecked] = useState(false);
  useEffect(() => {
    if (seatChecked || r.status !== 'ready') return;
    setSeatChecked(true);
    if (seat && !r.players[seat.playerId]) {
      forgetSeat(code);
      setSeat(null);
    }
  }, [r.status, r.players, seat, seatChecked, code]);

  const [tab, setTab] = useState('track');
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [tab]);
  const mainTab = wide && tab === 'track' ? 'board' : tab;

  // Keep page content clear of the bottom dock (Quick Call, slip, items), whatever its height.
  const [dockH, setDockH] = useState(0);
  const dockObserver = useRef(null);
  const dockRef = useCallback((el) => {
    dockObserver.current?.disconnect();
    if (!el) return;
    dockObserver.current = new ResizeObserver(() => setDockH(el.offsetHeight));
    dockObserver.current.observe(el);
  }, []);

  // Computer players: the host's phone gives them a turn every minute, and right
  // after a Quick Call opens so they can answer in time. The server throttles.
  const hasBots = players.some((p) => p.is_bot);
  const roomOpen = r.room?.status === 'open';
  useEffect(() => {
    if (!isHost || !hasBots || !roomOpen || !seat) return undefined;
    const turn = () => api.botsTurn(seat).catch(() => {});
    const first = setTimeout(turn, 3000);
    const t = setInterval(turn, 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [isHost, hasBots, roomOpen, seat]);
  const newestOpen = Object.values(r.calls)
    .filter((c) => c.status === 'open' && c.closes_at && new Date(c.closes_at).getTime() > Date.now())
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))[0];
  const openCallId = newestOpen?.id;
  useEffect(() => {
    if (!isHost || !hasBots || !openCallId || !seat) return undefined;
    const t = setTimeout(() => api.botsTurn(seat, 'call').catch(() => {}), 800);
    return () => clearTimeout(t);
  }, [openCallId, isHost, hasBots, seat]);

  // Auto Calls: the host's phone asks the server to write and settle calls from ESPN.
  const autoOn = !!r.room?.auto_calls;
  const autoPending = Object.values(r.calls).some((c) => c.source === 'auto' && c.status === 'open');
  const liveUnchecked = Object.values(r.legs).some((l) => l.live && l.status === 'pending' && !l.live_checked_at);
  useEffect(() => {
    if (!isHost || !seat || !roomOpen || (!autoOn && !autoPending && !liveUnchecked)) return undefined;
    const ping = () => api.autoCalls(seat).catch(() => {});
    ping();
    const t = setInterval(ping, 15_000);
    return () => clearInterval(t);
  }, [isHost, seat, roomOpen, autoOn, autoPending, liveUnchecked]);
  const newestHumanChat = r.events.find((e) => e.kind === 'chat')?.id;
  const newestChat = r.events.find((e) => e.kind === 'chat' || e.kind === 'bot_chat')?.id;
  const seenChat = useRef(null);
  const [unreadChat, setUnreadChat] = useState(0);
  useEffect(() => {
    if (!newestChat) return;
    if (seenChat.current === null || mainTab === 'track' || wide) {
      seenChat.current = newestChat;
      setUnreadChat(0);
      return;
    }
    if (newestChat !== seenChat.current) {
      setUnreadChat(r.events.filter((e) => (e.kind === 'chat' || e.kind === 'bot_chat') && e.id > seenChat.current && e.player_id !== me?.id).length);
    }
  }, [newestChat, mainTab, wide, r.events, me?.id]);
  useEffect(() => {
    if (!isHost || !hasBots || !newestHumanChat || !seat) return undefined;
    const t = setTimeout(() => api.botsTurn(seat).catch(() => {}), 2500);
    return () => clearTimeout(t);
  }, [newestHumanChat, isHost, hasBots, seat]);
  // Player props that just hit: the bots get a quick round of trash talk. A short wait
  // batches a burst of grades (end of game) into one round.
  const freshHits = Object.values(r.legs)
    .filter(
      (l) =>
        (l.status === 'won' && PROP_MARKETS.has(l.market) || (l.status === 'lost' && l.market === 'player_first_td' && l.ai_suggestion?.source === 'espn_live')) &&
        !l.hype_at && l.graded_at && Date.now() - new Date(l.graded_at).getTime() < 30 * 60_000,
    )
    .map((l) => l.id)
    .sort()
    .join(',');
  useEffect(() => {
    if (!isHost || !hasBots || !roomOpen || !freshHits || !seat) return undefined;
    const t = setTimeout(() => api.botsTurn(seat, 'prop').catch(() => {}), 5000);
    return () => clearTimeout(t);
  }, [freshHits, isHost, hasBots, roomOpen, seat]);
  // Live settlement: while TD props, passing-TD lines or totals ride on a football game in
  // progress, ask every 30 seconds for anything the play-by-play has already decided.
  const settleLive = Object.values(r.legs).some((l) => {
    const g = games[l.game_id];
    return l.status === 'pending' && LIVE_SETTLE_MARKETS.has(l.market) && g && String(g.sport_key).startsWith('americanfootball') && !g.completed && new Date(g.commence_time).getTime() < Date.now();
  });
  useEffect(() => {
    if (!isHost || !roomOpen || !settleLive || !seat) return undefined;
    const ping = () => api.liveSettle(seat).catch(() => {});
    const first = setTimeout(ping, 4000);
    const t = setInterval(ping, 30_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [settleLive, isHost, roomOpen, seat]);
  const newestWindow = Object.values(r.windows)
    .filter((w) => w.status === 'open' && new Date(w.closes_at).getTime() > Date.now() + 30_000)
    .sort((a, b) => new Date(b.closes_at) - new Date(a.closes_at))[0]?.id;
  useEffect(() => {
    if (!isHost || !hasBots || !newestWindow || !seat) return undefined;
    const t = setTimeout(() => api.botsTurn(seat, 'live').catch(() => {}), 1500);
    return () => clearTimeout(t);
  }, [newestWindow, isHost, hasBots, seat]);

  const shareInvite = async () => {
    const link = `${window.location.origin}/r/${r.room.code}`;
    try {
      if (navigator.share) await navigator.share({ title: 'Bad Beat Club', text: `Join my room ${r.room.code}`, url: link });
      else {
        await navigator.clipboard.writeText(link);
        toast('Invite link copied', 'good');
      }
    } catch {
      /* share sheet dismissed */
    }
  };

  // ── States before the room is playable ──
  if (r.status === 'loading') return <main className="center-page"><div className="loader" aria-label="Loading room" /></main>;
  if (r.status === 'notfound')
    return (
      <main className="center-page">
        <StartPlaying />
        <div className="panel">
          <h1>No room called {code.toUpperCase()}</h1>
          <p className="muted">Check the code with your host, or start your own room.</p>
          <Link className="btn btn-go" to="/">Back to the lobby</Link>
        </div>
      </main>
    );
  if (!me && seatSync) return <main className="center-page"><div className="loader" aria-label="Finding your seat" /></main>;
  if (!me && r.room.status === 'open')
    return <JoinRoom room={r.room} players={players} onJoined={(s) => { saveSeat(code, s); setSeat(s); setSeatChecked(true); r.reload(); }} />;

  const closed = r.room.status === 'closed';
  const myTickets = Object.values(r.bets)
    .filter((b) => b.player_id === me?.id)
    .sort((a, b) => (b.status === 'pending') - (a.status === 'pending') || new Date(b.created_at) - new Date(a.created_at));
  const openProps = Object.values(r.markets).filter((m) => m.status === 'open' && m.game_id && games[m.game_id] && onSlate(r.room, games[m.game_id]));

  const firstPick = me && !closed && myTickets.length === 0;
  const trackPanel = (
    <div className="track-panel">
      {firstPick && !wide && (
        <button type="button" className="first-pick" onClick={() => setTab('board')}>
          <span className="fp-emoji" aria-hidden="true">👆</span>
          <span>
            <b>Make your first pick</b>
            <small>Who wins tonight? Tap a team, that&apos;s it.</small>
          </span>
          <span aria-hidden="true">→</span>
        </button>
      )}
      <Track
        players={players}
        room={r.room}
        online={online}
        moods={moods}
        projectiles={projectiles}
        clearShot={clearShot}
        meId={me?.id}
        pending={pendingByPlayer}
      />
      {(() => {
        const riding = me
          ? Object.values(r.calls).filter(
              (c) => c.status === 'open' && c.closes_at && new Date(c.closes_at).getTime() <= now && r.answers[`${c.id}:${me.id}`],
            )
          : [];
        if (!riding.length) return null;
        return (
          <>
            <h2 className="section-title">Calls riding</h2>
            <ul className="calls-riding">
              {riding.map((c) => {
                const k = KIND[c.kind] || KIND.custom;
                const mine = c.options.find((o) => o.key === r.answers[`${c.id}:${me.id}`].option)?.label;
                return (
                  <li key={c.id}>
                    <span>
                      {k.icon} {c.question}
                    </span>
                    <small>
                      You: {mine}. {k.waiting}
                    </small>
                  </li>
                );
              })}
            </ul>
          </>
        );
      })()}
      <h2 className="section-title">Live feed</h2>
      {me && <ChatBox seat={seat} />}
      <Feed
        events={r.events}
        bets={r.bets}
        legsByBet={legsByBet}
        players={r.players}
        reactionsByBet={reactionsByBet}
        meId={me?.id}
        onReact={me ? react : null}
        games={games}
      />
    </div>
  );

  return (
    <div className={`room ${wide ? 'wide' : ''} ${frozen ? 'is-frozen' : ''}`} style={{ '--dock-h': `${dockH}px` }}>
      <header className="room-bar">
        <Link to="/" className="wordmark small" aria-label="Bad Beat Club home">
          Bad Beat Club
        </Link>
        <span className="room-name">{r.room.name}</span>
        <button type="button" className="room-code" onClick={shareInvite} aria-label={`Room code ${r.room.code}. Share invite`}>
          {r.room.code}
        </button>
        <button type="button" className="help-btn" onClick={() => setHelpOpen(true)} aria-label="How picks work">
          ?
        </button>
        {me && (
          <span className="me">
            <Avatar avatar={me.avatar} size={40} frozen={frozen} shielded={me.shielded} onFire={me.streak >= 3} react={moods[me.id]} />
            <span className="me-bank">
              <b>{fmtBucks(me.bankroll)}</b>
              <small>Bucks{me.streak > 0 ? ` · ${me.streak} streak 🔥` : ''}</small>
              {pendingByPlayer[me.id] > 0 && <small className="me-inplay">+{fmtBucks(pendingByPlayer[me.id])} in play</small>}
            </span>
          </span>
        )}
      </header>

      <GameClock room={r.room} games={games} now={now} pendingTickets={Object.values(r.bets).filter((b) => b.status === 'pending').length} />

      {closed && <Podium players={players} room={r.room} />}
      {closed && <Recap roomId={r.room.id} meId={me?.id} />}
      {closed && <StartPlaying corner="bottom" label="Start a new game" />}

      <div className="room-body">
        <main className="room-main">
          {mainTab === 'track' && trackPanel}
          {mainTab === 'board' && (
            <>
              <Board
                sports={r.room.sports}
                games={games}
                markets={r.markets}
                selected={selected}
                onPick={closed || clockOut ? () => {} : onPick}
                demo={demo}
                backup={backup}
                frozen={noLines}
                propsBack={propsBack}
            linesBack={linesBack}
                syncing={syncing}
                now={now}
                live={liveByGame}
                onGoLive={me && !closed && !frozen && !clockOut ? goLive : null}
                going={going}
                room={r.room}
              />
              {openProps.length > 0 && (
                <div className="specials">
                  <h2 className="section-title">Game props</h2>
                  {openProps.map((m) => (
                    <PropCard key={m.id} market={m} game={games[m.game_id]} selected={selected} onPick={onPick} now={now} />
                  ))}
                </div>
              )}
            </>
          )}
          {mainTab === 'tickets' && (
            <section className="tickets">
              {myTickets.length === 0 && <p className="empty">No tickets yet. Pick a line on the Board.</p>}
              {myTickets.map((b) => (
                <Ticket
                  key={b.id}
                  bet={b}
                  legs={legsByBet[b.id] || []}
                  owner={me}
                  players={r.players}
                  reactions={reactionsByBet[b.id]}
                  meId={me?.id}
                  onReact={react}
                  games={games}
                />
              ))}
            </section>
          )}
          {mainTab === 'host' && isHost && !closed && (
            <HostPanel
              seat={seat}
              room={r.room}
              calls={r.calls}
              answers={r.answers}
              markets={r.markets}
              games={games}
              events={r.events}
              legs={r.legs}
              bets={r.bets}
              players={r.players}
            />
          )}
        </main>
        {wide && <aside className="room-aside">{trackPanel}</aside>}
      </div>

      {me && !closed && (
        <div className="dock" ref={dockRef}>
          <QuickCall seat={seat} me={me} calls={r.calls} answers={r.answers} now={now} frozen={frozen} games={games} />
          <BetSlip
            legs={slip}
            bankroll={me.bankroll}
            frozen={frozen}
            onRemove={(k) => setSlip((s) => s.filter((l) => l.key !== k))}
            onClear={() => setSlip([])}
            onPlace={place}
            busy={placing}
            error={slipError}
            expanded={slipOpen}
            setExpanded={setSlipOpen}
            liveOpen={(gameId) => !!liveByGame[gameId]?.open}
            timeUp={clockOut}
          />
          <ItemTray seat={seat} me={me} items={r.items} players={r.players} bets={r.bets} legsByBet={legsByBet} frozen={frozen} />
        </div>
      )}

      <nav className="tabs" aria-label="Room sections">
        {[
          ['track', '🏁', 'Track'],
          ['board', '🎟️', 'Board'],
          ['tickets', '🧾', 'My tickets'],
          ...(isHost && !closed ? [['host', '🎛️', 'Host']] : []),
        ]
          .filter(([k]) => !(wide && k === 'track'))
          .map(([k, icon, label]) => (
            <button key={k} type="button" className={`tab ${mainTab === k ? 'on' : ''}`} onClick={() => setTab(k)} aria-current={mainTab === k ? 'page' : undefined}>
              <span aria-hidden="true">{icon}</span>
              {label}
              {k === 'track' && unreadChat > 0 && <span className="tab-dot" aria-label={`${unreadChat} new messages`}>{unreadChat}</span>}
            </button>
          ))}
      </nav>

      {me && <HitFlash react={moods[me.id]} frozenUntil={me.frozen_until} now={now} />}
      <Tutorial
        open={tutOpen}
        onClose={(done) => {
          setTutOpen(false);
          if (done === 'play' && myTickets.length === 0) setTab('board');
        }}
        room={r.room}
        endLabel={r.room.end_game_id && games[r.room.end_game_id] ? `${nick(games[r.room.end_game_id].away_team, games[r.room.end_game_id].sport_key)} @ ${nick(games[r.room.end_game_id].home_team, games[r.room.end_game_id].sport_key)}` : null}
        avatar={me?.avatar}
        bank={r.room.starting_bank}
      />
      <Explainer
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        onReplay={() => {
          setHelpOpen(false);
          setTutOpen(true);
        }}
      />
    </div>
  );
}
