import { useEffect, useMemo, useRef, useState } from 'react';
import Sheet from './Sheet.jsx';
import Avatar from './Avatar.jsx';
import { ITEMS, ITEM_KEYS, GOLDEN, itemTitle } from '../lib/items.js';
import { fmtBucks } from '../lib/format.js';
import { api } from '../lib/api.js';
import { useToast } from './Toasts.jsx';
import { getPro, plainLeg } from '../lib/plain.js';

function ticketLabel(bet, legs) {
  const l = legs[bet.id] || [];
  const words = (x) => (getPro() ? x.label : plainLeg(x));
  if (l.length === 1) return words(l[0]);
  return `${l.length} picks (${l.map(words).join(', ')})`;
}

// Three Mario Kart style item slots. New items spin like a roulette before landing.
export default function ItemTray({ seat, me, items, players, bets, legsByBet, frozen }) {
  const toast = useToast();
  const held = useMemo(
    () => Object.values(items).filter((i) => i.player_id === me.id && i.status === 'held').sort((a, b) => new Date(a.created_at) - new Date(b.created_at)),
    [items, me.id],
  );
  const known = useRef(null);
  const [spinning, setSpinning] = useState({});
  useEffect(() => {
    if (known.current === null) {
      known.current = new Set(held.map((i) => i.id));
      return;
    }
    const fresh = held.filter((i) => !known.current.has(i.id));
    fresh.forEach((i) => known.current.add(i.id));
    if (fresh.length) {
      setSpinning((s) => ({ ...s, ...Object.fromEntries(fresh.map((i) => [i.id, true])) }));
      setTimeout(() => {
        setSpinning((s) => {
          const n = { ...s };
          fresh.forEach((i) => delete n[i.id]);
          return n;
        });
        fresh.forEach((i) => toast(`You got ${itemTitle(i.item, i.golden)}!`, 'item'));
      }, 1500);
    }
  }, [held, toast]);

  const [using, setUsing] = useState(null);
  const [target, setTarget] = useState(null);
  const [otherBet, setOtherBet] = useState(null);
  const [busy, setBusy] = useState(false);
  const golden = !!using?.golden;
  const item = using ? { ...ITEMS[using.item], ...(golden ? GOLDEN[using.item] : {}) } : null;
  const pickSwap = golden && using?.item === 'swap';

  const myOpen = Object.values(bets).filter((b) => b.player_id === me.id && b.status === 'pending');
  const theirOpen = Object.values(bets).filter((b) => b.player_id !== me.id && b.status === 'pending' && !b.jinxed_by);
  const others = Object.values(players).filter((p) => p.id !== me.id);
  const leader = [...others].sort((a, b) => b.bankroll - a.bankroll || new Date(a.created_at) - new Date(b.created_at))[0];

  const open = (it) => {
    if (spinning[it.id]) return;
    setUsing(it);
    setTarget(null);
    setOtherBet(null);
  };
  const close = () => setUsing(null);

  const needs = item?.target;
  const ready =
    (needs === 'none' || (needs === 'leader' && leader) || ((needs === 'own-ticket' || needs === 'other-ticket' || needs === 'player') && target)) &&
    (!pickSwap || otherBet);

  const fire = async () => {
    setBusy(true);
    try {
      const res = await api.useItem(seat, using.id, {
        targetPlayer: needs === 'player' ? target : null,
        targetBet: needs === 'own-ticket' || needs === 'other-ticket' ? target : null,
        otherBet: pickSwap ? otherBet : null,
      });
      toast(res.message, res.blocked ? 'warn' : 'item', 4200);
      close();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className={`item-tray ${frozen ? 'frozen' : ''}`} aria-label="Your items">
        {held.length === 0 && (
          <button
            type="button"
            className="slot empty"
            aria-label="No items yet. How to win one"
            onClick={() => toast('Make a pick of 25+ Bucks or get a Quick Call right to win an item box 🎁', 'item', 4200)}
          >
            🎁
            <small>Items</small>
          </button>
        )}
        {held.slice(0, 3).map((it) => {
          const meta = ITEMS[it.item];
          return (
            <button
              key={it.id}
              type="button"
              className={`slot ${spinning[it.id] ? 'spinning' : 'ready'} ${it.golden && !spinning[it.id] ? 'golden' : ''}`}
              style={{ '--item': meta.color }}
              onClick={() => open(it)}
              aria-label={spinning[it.id] ? 'Item box opening' : `Use ${meta.name}`}
            >
              {spinning[it.id] ? (
                <span className="roulette" aria-hidden="true">
                  {[...ITEM_KEYS, ...ITEM_KEYS].map((k, n) => (
                    <i key={n}>{ITEMS[k].emoji}</i>
                  ))}
                </span>
              ) : (
                <span className="slot-emoji">{meta.emoji}</span>
              )}
            </button>
          );
        })}
      </div>

      <Sheet open={!!using} onClose={close} title={using ? itemTitle(using.item, golden) : ''} tone="item">
        {item && (
          <div className={`use-item ${golden ? 'golden' : ''}`} style={{ '--item': golden ? 'var(--gold)' : item.color }}>
            <p className="use-blurb">{item.blurb}</p>
            {pickSwap && <h4 className="pick-step">1. Your ticket to give away</h4>}

            {needs === 'own-ticket' &&
              (myOpen.length ? (
                <ul className="pick-list">
                  {myOpen.map((b) => (
                    <li key={b.id}>
                      <button type="button" className={`pick ${target === b.id ? 'on' : ''}`} onClick={() => setTarget(b.id)}>
                        <span>{ticketLabel(b, legsByBet)}</span>
                        <b>{fmtBucks(b.stake)}</b>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">You need an open ticket first. Place a bet, then come back.</p>
              ))}

            {needs === 'other-ticket' &&
              (theirOpen.length ? (
                <ul className="pick-list">
                  {theirOpen.map((b) => (
                    <li key={b.id}>
                      <button type="button" className={`pick ${target === b.id ? 'on' : ''}`} onClick={() => setTarget(b.id)}>
                        <Avatar avatar={players[b.player_id]?.avatar} size={36} />
                        <span>
                          <b>{players[b.player_id]?.nickname}</b> {ticketLabel(b, legsByBet)}
                        </span>
                        <b>{fmtBucks(b.stake)}</b>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">Nobody has an open ticket to jinx right now.</p>
              ))}

            {needs === 'player' &&
              (others.length ? (
                <ul className="pick-grid">
                  {others.map((p) => (
                    <li key={p.id}>
                      <button type="button" className={`pick-player ${target === p.id ? 'on' : ''}`} onClick={() => setTarget(p.id)}>
                        <Avatar avatar={p.avatar} size={56} shielded={p.shielded} />
                        <span>{p.nickname}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">Nobody else is here yet.</p>
              ))}

            {needs === 'leader' &&
              (leader ? (
                <div className="shell-target">
                  <Avatar avatar={leader.avatar} size={72} shielded={leader.shielded} />
                  <p>
                    Locked on <b>{leader.nickname}</b>, sitting at {fmtBucks(leader.bankroll)}.{' '}
                    {leader.shielded && !golden ? 'Heads up: they have a shield.' : `That's −${fmtBucks(Math.round(leader.bankroll * (golden ? 20 : 10)) / 100)}${golden && leader.shielded ? ', straight through their shield' : ''}.`}
                  </p>
                </div>
              ) : (
                <p className="muted">Nobody to hit yet.</p>
              ))}

            {pickSwap && (
              <>
                <h4 className="pick-step">2. The ticket you want</h4>
                {Object.values(bets).filter((b) => b.player_id !== me.id && b.status === 'pending').length ? (
                  <ul className="pick-list">
                    {Object.values(bets)
                      .filter((b) => b.player_id !== me.id && b.status === 'pending')
                      .map((b) => (
                        <li key={b.id}>
                          <button type="button" className={`pick ${otherBet === b.id ? 'on' : ''}`} onClick={() => setOtherBet(b.id)}>
                            <Avatar avatar={players[b.player_id]?.avatar} size={36} shielded={players[b.player_id]?.shielded} />
                            <span>
                              <b>{players[b.player_id]?.nickname}</b> {ticketLabel(b, legsByBet)}
                            </span>
                            <b>{fmtBucks(b.potential_payout)}</b>
                          </button>
                        </li>
                      ))}
                  </ul>
                ) : (
                  <p className="muted">Nobody else has an open ticket right now.</p>
                )}
              </>
            )}
            <button type="button" className="btn btn-item big" disabled={!ready || busy} onClick={fire}>
              {busy ? 'Throwing…' : item.verb}
            </button>
          </div>
        )}
      </Sheet>
    </>
  );
}
