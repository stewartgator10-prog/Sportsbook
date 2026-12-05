import { useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { fmtAm } from '../lib/format.js';
import { onSlate } from '../lib/day.js';
import { PROP_MARKETS } from '../lib/props.js';
import { useToast } from './Toasts.jsx';
import { nick } from '../lib/plain.js';
import { LENGTHS, fmtLength } from './LengthPicker.jsx';
import { PROP_TYPES, ALL_PROP_KEYS, PROP_SPORTS, enabledProps, hasGameOverride, propTypesFor } from '../lib/props.js';

const PLAYER_MARKETS = PROP_MARKETS;
const propPlayerName = (label) => String(label).replace(/ (Over|Under) .*$| (anytime|first) TD$/, '');

// The host's undo button for bad lines: void every open pick on a player who isn't playing,
// one leg of a ticket (the rest rides on), or a whole ticket (stake refunded).
function VoidHost({ seat, bets, legs, players, games }) {
  const [busy, run] = useAction();
  const [open, setOpen] = useState(false);
  const pending = Object.values(bets).filter((b) => b.status === 'pending').sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const legsOf = (id) => Object.values(legs).filter((l) => l.bet_id === id);
  const byPlayer = {};
  for (const l of Object.values(legs)) {
    if (l.status !== 'pending' || !PLAYER_MARKETS.has(l.market)) continue;
    const pid = String(l.selection).split('|')[0];
    const k = `${l.game_id}|${pid}`;
    (byPlayer[k] ||= { game: l.game_id, pid, name: propPlayerName(l.label), n: 0 }).n += 1;
  }
  const ask = (what) => window.prompt(`Void ${what}? Add a reason for the feed:`, "Didn't play");
  const short = (id) => {
    const g = games[id];
    return g ? `${nick(g.away_team, g.sport_key)} @ ${nick(g.home_team, g.sport_key)}` : '';
  };
  if (!pending.length) return null;
  return (
    <section className="host-card">
      <h3>🧹 Void bets</h3>
      <p className="muted">Player ruled out, or a line that shouldn&apos;t have been up? Void it and the Bucks go back. Players who never take the field are refunded automatically at the final too.</p>
      {Object.keys(byPlayer).length > 0 && (
        <>
          <p className="host-sub">Player props riding</p>
          <ul className="void-list">
            {Object.values(byPlayer).map((p) => (
              <li key={`${p.game}|${p.pid}`}>
                <span>
                  <b>{p.name}</b>
                  <small>
                    {short(p.game)} · {p.n} open pick{p.n === 1 ? '' : 's'}
                  </small>
                </span>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={busy}
                  onClick={() => {
                    const why = ask(`every open bet on ${p.name}`);
                    if (why !== null) run(() => api.hostVoidPlayer(seat, p.game, p.pid, why), `Voided ${p.name} 🧹`);
                  }}
                >
                  Void all
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <button type="button" className="link" onClick={() => setOpen(!open)}>
        {open ? 'Hide open tickets' : `Open tickets (${pending.length})`}
      </button>
      {open && (
        <ul className="void-tickets">
          {pending.slice(0, 30).map((b) => {
            const ls = legsOf(b.id);
            return (
              <li key={b.id}>
                <header>
                  <b>{players[b.player_id]?.nickname || 'Someone'}</b> · {b.stake} Bucks · {ls.length > 1 ? `${ls.length}-leg` : 'single'}
                  <button
                    type="button"
                    className="link danger"
                    disabled={busy}
                    onClick={() => {
                      const why = ask(`${players[b.player_id]?.nickname}'s whole ticket`);
                      if (why !== null) run(() => api.hostVoidTicket(seat, b.id, why), 'Ticket voided, stake refunded 🧹');
                    }}
                  >
                    Void ticket
                  </button>
                </header>
                <ul>
                  {ls.map((l) => (
                    <li key={l.id} className={`leg-${l.status}`}>
                      <span>{l.label}</span>
                      {l.status === 'pending' && ls.length > 1 ? (
                        <button
                          type="button"
                          className="link"
                          disabled={busy}
                          onClick={() => {
                            const why = ask(l.label);
                            if (why !== null) run(() => api.hostVoidLeg(seat, l.id, why), 'Leg voided 🧹');
                          }}
                        >
                          Void
                        </button>
                      ) : (
                        <small>{l.status}</small>
                      )}
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// Which player props the room offers: a room-wide default, and per-game picks that override it.
function PlayerPropsHost({ seat, room, games }) {
  const [busy, run] = useAction();
  const def = new Set(room.prop_markets?.default || ALL_PROP_KEYS);
  const nfl = Object.values(games)
    .filter((g) => PROP_SPORTS.has(g.sport_key) && room.sports?.includes(g.sport_key) && !g.is_demo && !g.completed && g.live_state !== 'post')
    .sort((a, b) => new Date(a.commence_time) - new Date(b.commence_time));
  const toggle = (set, key) => {
    const next = new Set(set);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return ALL_PROP_KEYS.filter((k) => next.has(k));
  };
  const chips = (set, onToggle, types = PROP_TYPES) => (
    <div className="chip-row wrap">
      {types.map((t) => (
        <button type="button" key={t.key} className={`chip ${set.has(t.key) ? 'on' : ''}`} aria-pressed={set.has(t.key)} disabled={busy} onClick={() => onToggle(t.key)}>
          {t.title}
        </button>
      ))}
    </div>
  );
  if (!nfl.length && !room.sports?.some((k) => PROP_SPORTS.has(k))) return null;
  return (
    <section className="host-card">
      <h3>🎯 Player props</h3>
      <p className="muted">Pick the player props your room can bet. Every game follows the room setting unless you pick for that game.</p>
      <p className="host-sub">Whole room</p>
      {chips(def, (k) => run(() => api.setPropMarkets(seat, null, toggle(def, k))))}
      {nfl.length > 0 && <p className="host-sub">By game</p>}
      <ul className="prop-games">
        {nfl.map((g) => {
          const own = hasGameOverride(room, g.id);
          const set = enabledProps(room, g.id);
          return (
            <li key={g.id}>
              <details>
                <summary>
                  <span>
                    {nick(g.away_team, g.sport_key)} @ {nick(g.home_team, g.sport_key)}
                  </span>
                  <small className={own ? 'custom' : ''}>{own ? `${propTypesFor(g.sport_key).filter((t) => set.has(t.key)).length} of ${propTypesFor(g.sport_key).length} props` : 'Room setting'}</small>
                </summary>
                {chips(set, (k) => run(() => api.setPropMarkets(seat, g.id, toggle(set, k))), propTypesFor(g.sport_key))}
                {own && (
                  <button type="button" className="link" disabled={busy} onClick={() => run(() => api.setPropMarkets(seat, g.id, null))}>
                    Use the room setting
                  </button>
                )}
              </details>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// How long the game runs: fixed lengths from when the room opened, +30 min, until a game
// ends, or open-ended. When it runs out, betting closes and the winner is crowned.
function LengthHost({ seat, room, games }) {
  const [busy, run] = useAction();
  const [gameId, setGameId] = useState('');
  const elapsed = (Date.now() - new Date(room.created_at).getTime()) / 60_000;
  const timeUp = room.ends_at && new Date(room.ends_at).getTime() <= Date.now();
  const options = Object.values(games)
    .filter((g) => !g.completed && g.live_state !== 'post')
    .sort((a, b) => new Date(a.commence_time) - new Date(b.commence_time));
  const endGame = room.end_game_id ? games[room.end_game_id] : null;
  const now = room.end_game_id
    ? `Ends when ${endGame ? `${endGame.away_team} @ ${endGame.home_team}` : 'the featured game'} goes final.`
    : room.length_minutes
      ? `${fmtLength(room.length_minutes)} from the start. Final whistle at ${new Date(room.ends_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`
      : 'No clock. The game runs until you end it.';
  const set = (minutes, endGameId = null) => run(() => api.setGameLength(seat, minutes, endGameId), 'Game length updated ⏱');
  return (
    <section className="host-card">
      <h3>⏱ Game length</h3>
      <p className="muted">
        {timeUp ? "Time's up: betting is closed and the winner is crowned when open tickets settle. Add time to reopen betting." : now}
      </p>
      <div className="chip-row wrap">
        {LENGTHS.map(([m, label]) => {
          if (m === 'last') {
            // tonight's last game on the board
            const last = options.filter((g) => room.sports.includes(g.sport_key) && onSlate(room, g)).slice(-1)[0];
            if (!last) return null;
            return (
              <button type="button" key={label} className={`chip ${room.end_game_id === last.id ? 'on' : ''}`} disabled={busy} onClick={() => set(null, last.id)}>
                {label}
              </button>
            );
          }
          const tooShort = m && m <= elapsed + 5;
          return (
            <button type="button" key={label} className={`chip ${!room.end_game_id && room.length_minutes === m ? 'on' : ''}`} disabled={busy || tooShort} onClick={() => set(m)}>
              {label}
            </button>
          );
        })}
        {(room.length_minutes || timeUp) && (
          <button type="button" className="chip" disabled={busy} onClick={() => set(Math.max(room.length_minutes || 0, Math.ceil(elapsed)) + 30)}>
            +30 min
          </button>
        )}
      </div>
      <div className="btn-row">
        <select value={gameId} onChange={(e) => setGameId(e.target.value)} aria-label="End when this game goes final">
          <option value="">End when a game goes final…</option>
          {options.map((g) => (
            <option key={g.id} value={g.id}>
              {g.away_team} @ {g.home_team}
            </option>
          ))}
        </select>
        <button type="button" className="btn btn-ghost" disabled={busy || !gameId} onClick={() => set(null, gameId)}>
          Set
        </button>
      </div>
    </section>
  );
}

function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (fn, ok) => {
    setBusy(true);
    try {
      const r = await fn();
      if (ok) toast(ok, 'good');
      return r;
    } catch (e) {
      toast(e.message, 'error');
      return null;
    } finally {
      setBusy(false);
    }
  };
  return [busy, run];
}

// Waits for the Bookie's reply event after a request.
function useBookieWait(events, kinds) {
  const [since, setSince] = useState(null);
  const done = since && events.find((e) => kinds.includes(e.kind) && new Date(e.created_at).getTime() >= since - 2000);
  const waiting = since && !done && Date.now() - since < 90_000;
  return { waiting, start: () => setSince(Date.now()), lastError: done?.kind === 'bookie_error' ? done.message : null };
}

function QuickCallsHost({ seat, room, calls, answers, games, events }) {
  const [busy, run] = useAction();
  const [q, setQ] = useState('');
  const [opts, setOpts] = useState(['', '']);
  const [secs, setSecs] = useState(60);
  const [situation, setSituation] = useState('');
  const [gameId, setGameId] = useState('');
  const bookie = useBookieWait(events, ['calls_drafted', 'bookie_error']);

  const list = Object.values(calls).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const open = list.filter((c) => c.status === 'open');
  const drafts = list.filter((c) => c.status === 'draft');
  const counts = (id) => Object.values(answers).filter((a) => a.call_id === id).length;
  const live = Object.values(games)
    .filter((g) => new Date(g.commence_time).getTime() < Date.now() + 3 * 3600_000 && !g.completed)
    .sort((a, b) => new Date(a.commence_time) - new Date(b.commence_time));
  const [callGame, setCallGame] = useState('');
  const gameFor = callGame || live.find((g) => new Date(g.commence_time).getTime() <= Date.now())?.id || '';
  const gameName = (id) => {
    const g = games[id];
    return g ? `${g.away_team.split(' ').pop()} @ ${g.home_team.split(' ').pop()}` : '';
  };

  const presets = [
    ['Next play?', ['Run', 'Pass']],
    ['Does this drive end in points?', ['Touchdown', 'Field goal', 'No points']],
    ['Next score?', ['Home', 'Away']],
    ['Flag on this drive?', ['Yes', 'No']],
  ];

  const post = () =>
    run(async () => {
      await api.postCall(seat, q.trim(), opts.map((o) => o.trim()).filter(Boolean), secs, gameFor || null);
      setQ('');
      setOpts(['', '']);
    }, 'Quick Call is live ⚡');

  return (
    <section className="host-card">
      <h3>⚡ Quick Calls</h3>
      <p className="muted">Free to answer. Right answers earn item boxes, 3 in a row is On Fire, and 5 in a row earns a 🌟 Golden box.</p>

      <div className={`auto-toggle ${room.auto_calls ? 'on' : ''}`}>
        <span>
          <b>Auto Calls {room.auto_calls ? 'on' : 'off'}</b>
          <small>A new call every few minutes during live NFL and college games: snap, drive, recap and stat-line calls that settle themselves from ESPN.</small>
        </span>
        <button
          type="button"
          className={`btn ${room.auto_calls ? 'btn-ghost' : 'btn-go'}`}
          disabled={busy}
          onClick={() => run(() => api.setAutoCalls(seat, !room.auto_calls), room.auto_calls ? 'Auto Calls off' : 'Auto Calls on ⚡')}
        >
          {room.auto_calls ? 'Turn off' : 'Turn on'}
        </button>
      </div>

      {open.map((c) => (
        <div key={c.id} className="host-open-call">
          <p className="host-q">
            <b>{c.question}</b>
            {c.game_id && <span className="muted"> ({gameName(c.game_id)})</span>} <span className="muted">{counts(c.id)} answered</span>
          </p>
          {c.source === 'auto' ? (
            <div className="btn-row">
              <span className="muted">Settles itself from ESPN.</span>
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => run(() => api.resolveCall(seat, c.id, null), 'Voided')}>
                Void
              </button>
            </div>
          ) : (
          <div className="btn-row">
            {c.options.map((o) => (
              <button key={o.key} type="button" className="btn btn-good" disabled={busy} onClick={() => run(() => api.resolveCall(seat, c.id, o.key), `Called it: ${o.label}`)}>
                {o.label} ✓
              </button>
            ))}
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => run(() => api.resolveCall(seat, c.id, null), 'Voided')}>
              Void
            </button>
          </div>
          )}
        </div>
      ))}

      {live.length > 0 && (
        <label className="field">
          <span>Game</span>
          <select value={gameFor} onChange={(e) => setCallGame(e.target.value)}>
            {live.map((g) => (
              <option key={g.id} value={g.id}>
                {g.away_team} @ {g.home_team}
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="presets">
        {presets.map(([pq, po]) => (
          <button key={pq} type="button" className="chip" onClick={() => { setQ(pq); setOpts(po); }}>
            {pq}
          </button>
        ))}
      </div>
      <label className="field">
        <span>Question</span>
        <input value={q} maxLength={140} onChange={(e) => setQ(e.target.value)} placeholder="Will they go for it on 4th?" />
      </label>
      {opts.map((o, i) => (
        <label className="field inline" key={i}>
          <span>Answer {i + 1}</span>
          <input value={o} maxLength={40} onChange={(e) => setOpts(opts.map((x, j) => (j === i ? e.target.value : x)))} />
        </label>
      ))}
      <div className="btn-row">
        {opts.length < 4 && (
          <button type="button" className="btn btn-ghost" onClick={() => setOpts([...opts, ''])}>
            Add answer
          </button>
        )}
        <select value={secs} onChange={(e) => setSecs(Number(e.target.value))} aria-label="Answer window">
          {[20, 30, 60, 90, 120].map((s) => (
            <option key={s} value={s}>
              {s} seconds
            </option>
          ))}
        </select>
        <button type="button" className="btn btn-go" disabled={busy || q.trim().length < 3 || opts.filter((o) => o.trim()).length < 2} onClick={post}>
          Launch call
        </button>
      </div>

      <div className="bookie-box">
        <h4>🎙️ Ask the Bookie</h4>
        <p className="muted">Describe what's on TV and Claude writes three calls for you to launch.</p>
        <select value={gameId} onChange={(e) => setGameId(e.target.value)} aria-label="Game">
          <option value="">Any game</option>
          {live.map((g) => (
            <option key={g.id} value={g.id}>
              {g.away_team} @ {g.home_team}
            </option>
          ))}
        </select>
        <textarea rows={2} maxLength={300} value={situation} onChange={(e) => setSituation(e.target.value)} placeholder="Chiefs ball, 3rd and 6 at midfield, 2 minutes left in the half" />
        <button
          type="button"
          className="btn btn-bookie"
          disabled={bookie.waiting}
          onClick={() => run(async () => { await api.askBookie(seat, { mode: 'calls', gameId: gameId || null, situation }); bookie.start(); })}
        >
          {bookie.waiting ? 'The Bookie is writing…' : 'Write me 3 calls'}
        </button>
        {bookie.lastError && <p className="error">{bookie.lastError}</p>}
      </div>

      {drafts.length > 0 && (
        <ul className="drafts">
          {drafts.map((c) => (
            <li key={c.id}>
              <span>
                <b>{c.question}</b>
                <span className="muted"> {c.options.map((o) => o.label).join(' / ')}</span>
              </span>
              <span className="btn-row">
                <button type="button" className="btn btn-go" disabled={busy} onClick={() => run(() => api.launchCall(seat, c.id, secs), 'Quick Call is live ⚡')}>
                  Launch
                </button>
                <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => run(() => api.discardCall(seat, c.id))}>
                  Toss
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PropsHost({ seat, markets, games, events }) {
  const [busy, run] = useAction();
  const [gameId, setGameId] = useState('');
  const [vibe, setVibe] = useState('');
  const [title, setTitle] = useState('');
  const [opts, setOpts] = useState([{ label: 'Yes', price: '+150' }, { label: 'No', price: '-180' }]);
  const bookie = useBookieWait(events, ['props_added', 'bookie_error']);
  const upcoming = Object.values(games)
    .filter((g) => new Date(g.commence_time).getTime() > Date.now())
    .sort((a, b) => new Date(a.commence_time) - new Date(b.commence_time))
    .slice(0, 40);
  const active = Object.values(markets).filter((m) => m.status === 'open' || m.status === 'locked');

  const addCustom = () =>
    run(async () => {
      await api.addProps(seat, gameId || null, [{ title: title.trim(), options: opts.map((o) => ({ label: o.label.trim(), price: Number(String(o.price).replace('+', '')) })) }]);
      setTitle('');
    }, 'Prop posted');

  return (
    <section className="host-card">
      <h3>🎲 Props</h3>
      <label className="field">
        <span>For</span>
        <select value={gameId} onChange={(e) => setGameId(e.target.value)}>
          <option value="">Room specials (about tonight)</option>
          {upcoming.map((g) => (
            <option key={g.id} value={g.id}>
              {g.away_team} @ {g.home_team}
            </option>
          ))}
        </select>
      </label>
      <div className="bookie-box">
        <h4>🎙️ Ask the Bookie</h4>
        <textarea rows={2} maxLength={240} value={vibe} onChange={(e) => setVibe(e.target.value)} placeholder="Optional: who's here, inside jokes. “Dave always falls asleep by halftime.”" />
        <button
          type="button"
          className="btn btn-bookie"
          disabled={bookie.waiting}
          onClick={() => run(async () => { await api.askBookie(seat, { mode: 'props', gameId: gameId || null, vibe }); bookie.start(); })}
        >
          {bookie.waiting ? 'The Bookie is writing…' : 'Write props'}
        </button>
        {bookie.lastError && <p className="error">{bookie.lastError}</p>}
      </div>

      <details className="custom-prop">
        <summary>Write your own prop</summary>
        <label className="field">
          <span>Question</span>
          <input value={title} maxLength={140} onChange={(e) => setTitle(e.target.value)} placeholder="Will Dave fall asleep before halftime?" />
        </label>
        {opts.map((o, i) => (
          <div className="field-row" key={i}>
            <input aria-label={`Option ${i + 1}`} value={o.label} maxLength={60} onChange={(e) => setOpts(opts.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
            <input aria-label={`Odds for option ${i + 1}`} className="odds-input" value={o.price} onChange={(e) => setOpts(opts.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))} />
          </div>
        ))}
        <div className="btn-row">
          {opts.length < 4 && (
            <button type="button" className="btn btn-ghost" onClick={() => setOpts([...opts, { label: '', price: '+200' }])}>
              Add option
            </button>
          )}
          <button type="button" className="btn btn-go" disabled={busy || title.trim().length < 3} onClick={addCustom}>
            Post prop
          </button>
        </div>
      </details>

      {active.length > 0 && (
        <>
          <h4>Settle props</h4>
          <ul className="settle-list">
            {active.map((m) => (
              <li key={m.id}>
                <p className="host-q">
                  <b>{m.title}</b> {m.status === 'locked' && <span className="muted">(locked)</span>}
                </p>
                <AiBadge s={m.ai_suggestion && { ...m.ai_suggestion, outcome: m.options.find((o) => o.key === m.ai_suggestion.outcome)?.label || m.ai_suggestion.outcome }} />
                <div className="btn-row">
                  {m.options.map((o) => (
                    <button key={o.key} type="button" className={`btn ${!m.ai_suggestion || m.ai_suggestion.outcome === o.key ? 'btn-good' : 'btn-ghost'}`} disabled={busy} onClick={() => run(() => api.settleProp(seat, m.id, o.key), `Settled: ${o.label}`)}>
                      {o.label} {fmtAm(o.price)} ✓
                    </button>
                  ))}
                  {m.status === 'open' && (
                    <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => run(() => api.lockProp(seat, m.id), 'Locked')}>
                      Lock
                    </button>
                  )}
                  <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => run(() => api.settleProp(seat, m.id, null), 'Voided')}>
                    Void
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function AiBadge({ s }) {
  if (!s) return null;
  return (
    <p className={`ai-badge conf-${s.confidence}`}>
      🤖 Haiku says <b>{s.outcome}</b>
      {s.reason ? `: ${s.reason}` : ''}
      {s.cross_check === false ? ' (sources disagree)' : ''}
    </p>
  );
}

function FinalForm({ seat, game, run, busy }) {
  const [away, setAway] = useState(game.away_score ?? '');
  const [home, setHome] = useState(game.home_score ?? '');
  return (
    <form
      className="final-form"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => api.hostFinal(seat, game.id, Number(away), Number(home)), 'Final entered, picks graded');
      }}
    >
      <label>
        <span>{game.away_team}</span>
        <input inputMode="numeric" value={away} onChange={(e) => setAway(e.target.value.replace(/\D/g, ''))} aria-label={`${game.away_team} final score`} />
      </label>
      <label>
        <span>{game.home_team}</span>
        <input inputMode="numeric" value={home} onChange={(e) => setHome(e.target.value.replace(/\D/g, ''))} aria-label={`${game.home_team} final score`} />
      </label>
      <button className="btn btn-go" disabled={busy || away === '' || home === ''}>
        Final
      </button>
    </form>
  );
}

// Live games with picks riding in this room: live score, one-tap Final, and any
// picks Haiku left for the host (with its suggestion pre-marked).
function GradeHost({ seat, legs, bets, players, games }) {
  const [busy, run] = useAction();
  const toast = useToast();
  const byGame = useMemo(() => {
    const m = {};
    for (const l of Object.values(legs)) {
      const g = games[l.game_id];
      if (l.status !== 'pending' || l.market === 'prop' || bets[l.bet_id]?.status !== 'pending' || !g) continue;
      if (new Date(g.commence_time).getTime() > Date.now()) continue;
      (m[g.id] ||= { game: g, legs: [] }).legs.push(l);
    }
    return Object.values(m).sort((a, b) => new Date(a.game.commence_time) - new Date(b.game.commence_time));
  }, [legs, bets, games]);
  if (!byGame.length) return null;

  const checkNow = () =>
    run(async () => {
      const r = await api.syncScores();
      const res = r?.result;
      toast(res ? `Checked ${res.tracked} game${res.tracked === 1 ? '' : 's'}${res.finals.length ? `, ${res.finals.length} final` : ''}${res.ai.length ? `, Haiku graded ${res.ai.length}` : ''}` : 'Score check sent', 'good');
    });

  return (
    <section className="host-card">
      <div className="host-head-row">
        <h3>🏁 Live games</h3>
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={checkNow}>
          Check scores now
        </button>
      </div>
      <p className="muted">Scores update every 2 minutes and picks grade on their own. If a final never comes through, enter it and tap Final.</p>
      {byGame.map(({ game, legs: gl }) => {
        const mainLines = gl.filter((l) => ['h2h', 'spreads', 'totals'].includes(l.market));
        const others = gl.filter((l) => !['h2h', 'spreads', 'totals'].includes(l.market));
        return (
          <div className="live-game" key={game.id}>
            <p className="live-score">
              <b>
                {game.away_team} {game.away_score ?? '–'}, {game.home_team} {game.home_score ?? '–'}
              </b>{' '}
              <span className="muted">{game.completed ? 'Final' : game.live_detail || 'In progress'}</span>
            </p>
            {mainLines.length > 0 && !game.completed && <FinalForm seat={seat} game={game} run={run} busy={busy} />}
            {others.length > 0 && (
              <ul className="settle-list">
                {others.map((l) => (
                  <li key={l.id}>
                    <p className="host-q">
                      <b>{players[bets[l.bet_id].player_id]?.nickname}</b>: {l.label}
                    </p>
                    <AiBadge s={l.ai_suggestion} />
                    <div className="btn-row">
                      {['won', 'lost', 'push', 'void'].map((st) => (
                        <button
                          key={st}
                          type="button"
                          className={`btn ${l.ai_suggestion?.outcome === st ? 'btn-good' : 'btn-ghost'}`}
                          disabled={busy}
                          onClick={() => run(() => api.gradeLeg(seat, l.id, st), `Graded ${st}`)}
                        >
                          {st[0].toUpperCase() + st.slice(1)}
                        </button>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </section>
  );
}

const BOTS = [
  ['fade', 'Fade Fiona', 'Bets against the leader, loves a Blue Shell'],
  ['lock', 'Lock Larry', 'Bets the favorites'],
  ['parlay', 'Parlay Pete', 'Long-shot parlays'],
  ['vibes', 'Vibes Vince', 'Gut picks and TD scorers'],
  ['sharp', 'Sharp Sam', 'Spreads and totals'],
];

function BotsHost({ seat, players }) {
  const [busy, run] = useAction();
  const bots = Object.values(players).filter((p) => p.is_bot);
  const [persona, setPersona] = useState(BOTS[0][0]);
  return (
    <section className="host-card">
      <h3>🤖 Bots</h3>
      <p className="muted">Computer players run by Claude. They bet, answer Quick Calls, throw items and talk trash while your phone has the room open.</p>
      {bots.length > 0 && (
        <ul className="bot-list">
          {bots.map((b) => (
            <li key={b.id}>
              <span>
                <b>{b.nickname}</b> <span className="muted">{b.bankroll} Bucks</span>
              </span>
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => run(() => api.removeBot(seat, b.id), `${b.nickname} left`)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="btn-row">
        <select value={persona} onChange={(e) => setPersona(e.target.value)} aria-label="Bot personality">
          {BOTS.map(([k, name]) => (
            <option key={k} value={k}>
              {name}
            </option>
          ))}
        </select>
        <button type="button" className="btn btn-go" disabled={busy || bots.length >= 6} onClick={() => run(() => api.addBot(seat, persona), 'Bot added')}>
          Add bot
        </button>
      </div>
      <p className="muted bot-blurb">{BOTS.find(([k]) => k === persona)?.[2]}</p>
    </section>
  );
}

export default function HostPanel({ seat, room, calls, answers, markets, games, events, legs, bets, players }) {
  const [busy, run] = useAction();
  // Quick Call and prop pickers offer only today's slate (grading still sees every game a ticket is on).
  const slate = Object.fromEntries(Object.entries(games).filter(([, g]) => onSlate(room, g)));
  const toast = useToast();
  const link = `${window.location.origin}/r/${room.code}`;
  return (
    <div className="host">
      <section className="host-card invite">
        <h3>📣 Invite</h3>
        <p className="code-big">{room.code}</p>
        <div className="btn-row">
          <button
            type="button"
            className="btn btn-go"
            onClick={async () => {
              try {
                if (navigator.share) await navigator.share({ title: 'Bad Beat Club', text: `Join my room ${room.code}`, url: link });
                else {
                  await navigator.clipboard.writeText(link);
                  toast('Link copied', 'good');
                }
              } catch {
                /* share cancelled */
              }
            }}
          >
            Share link
          </button>
          <a className="btn btn-ghost" href={`/r/${room.code}/tv`} target="_blank" rel="noreferrer">
            Open TV mode
          </a>
          <a className="btn btn-ghost" href={`/r/${room.code}/rail`} target="_blank" rel="noreferrer">
            Split-screen rail
          </a>
        </div>
        <p className="muted">
          Game on a laptop hooked to the TV? Open TV mode there and pop out the overlay: it floats over the game, even full screen.
        </p>
      </section>
      <LengthHost seat={seat} room={room} games={slate} />
      <PlayerPropsHost seat={seat} room={room} games={slate} />
      <QuickCallsHost seat={seat} room={room} calls={calls} answers={answers} games={slate} events={events} />
      <BotsHost seat={seat} players={players} />
      <PropsHost seat={seat} markets={markets} games={slate} events={events} />
      <GradeHost seat={seat} legs={legs} bets={bets} players={players} games={games} />
      <VoidHost seat={seat} bets={bets} legs={legs} players={players} games={games} />
      <section className="host-card danger">
        <h3>🏁 End the night</h3>
        <p className="muted">Open tickets are refunded and whoever has the most Bucks is crowned. This can't be undone.</p>
        <button
          type="button"
          className="btn btn-danger"
          disabled={busy}
          onClick={() => window.confirm('End the night and crown the winner?') && run(() => api.closeRoom(seat), 'Book closed 🏆')}
        >
          End game night
        </button>
      </section>
    </div>
  );
}
