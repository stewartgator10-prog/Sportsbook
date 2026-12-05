import Ticket from './Ticket.jsx';
import { timeAgo } from '../lib/format.js';
import { ITEMS } from '../lib/items.js';
import { characterOf } from '../lib/characters.js';
import { dejargon, nick, partyWords, plainLeg } from '../lib/plain.js';
import { fmtAm } from '../lib/format.js';
import { usePro } from '../hooks/usePro.js';
import { potentialPayout } from './ticket-math.js';

// Just landed: rows this new get a one-time flash.
const isFresh = (e) => Date.now() - new Date(e.created_at).getTime() < 30_000;

// The live room feed: tickets as they're placed, item hits, Quick Calls, the Bookie.
export default function Feed({ events, bets, legsByBet, players, reactionsByBet, meId, onReact, games, limit = 60 }) {
  const [pro] = usePro();
  const shown = events.slice(0, limit);
  if (!shown.length) return <p className="empty">Nothing yet. Place a ticket or throw something.</p>;
  return (
    <ol className="feed">
      {shown.map((e) => {
        const p = e.player_id ? players[e.player_id] : null;
        if (e.kind === 'bet_placed' && e.bet_id && bets[e.bet_id]) {
          const b = bets[e.bet_id];
          const owner = players[b.player_id];
          // Computer players' tickets are one line, so the people (and their tickets) stand out.
          if (owner?.is_bot) {
            const legs = legsByBet[b.id] || [];
            const words = legs.map((l) => (pro ? l.label : plainLeg(l, games[l.game_id]?.sport_key))).join(' + ');
            return (
              <li key={e.id} className="feed-line feed-botbet">
                <img className="feed-av" src={`/avatars/${characterOf(owner.avatar).key}-idle.webp`} alt="" width="34" height="34" />
                <span className="feed-msg">
                  <b>{owner.nickname}</b> 🤖 {pro ? `${fmtAm(b.american_odds)} · ` : ''}
                  {words}
                  <small>
                    {' '}
                    · {Math.round(b.stake)} → {Math.round(potentialPayout(b))}
                  </small>
                </span>
                <time className="feed-time">{timeAgo(e.created_at)}</time>
              </li>
            );
          }
          return (
            <li key={e.id} className="feed-ticket">
              <Ticket
                bet={b}
                legs={legsByBet[b.id] || []}
                owner={players[b.player_id]}
                players={players}
                reactions={reactionsByBet[b.id]}
                meId={meId}
                onReact={onReact}
                games={games}
                compact
              />
              <time className="feed-time">{timeAgo(e.created_at)}</time>
            </li>
          );
        }
        const pl = e.payload || {};
        // Settled mid-game from the play-by-play: its own highlighted row.
        if (e.kind === 'ai_graded' && pl.live) {
          const m = String(e.message).match(/^\S+\s(.+?): (?:hit|missed)\. (.*)$/) || [];
          const label = pl.label || m[1] || e.message;
          const reason = pl.reason || m[2] || '';
          const won = pl.status === 'won';
          const holders = (pl.holders || []).map((n, i) => (pl.holder_ids?.[i] === meId ? 'you' : n));
          const matchup = pl.market === 'totals' && pl.event ? pl.event.split(' @ ').map((t) => nick(t, games?.[pl.game_id]?.sport_key)).join(' @ ') : null;
          return (
            <li key={e.id} className={`feed-line feed-livesettle ls-${won ? 'won' : 'lost'}${isFresh(e) ? ' fresh' : ''}`}>
              <span className="feed-icon" aria-hidden="true">
                {won ? '🎯' : '💥'}
              </span>
              <span className="feed-msg ls-body">
                <span className="ls-head">
                  <span className="live-tag">LIVE</span>
                  <span className="ls-stamp">{won ? 'HIT' : 'MISSED'}</span>
                </span>
                <b className="ls-label">
                  {label}
                  {matchup && <span className="ls-game"> · {matchup}</span>}
                </b>
                {reason && <small className="ls-why">{reason.replace(/^(Scored|First TD): /, '')}</small>}
                {holders.length > 0 && <small className="ls-who">{won ? 'Cashing for ' : 'Bad news for '}{holders.join(', ')}</small>}
              </span>
              <time className="feed-time">{timeAgo(e.created_at)}</time>
            </li>
          );
        }
        let cls = 'feed-line';
        let icon = null;
        if ((e.kind === 'bot_chat' || e.kind === 'chat') && p) {
          const mine = e.player_id === meId;
          return (
            <li key={e.id} className={`feed-chat ${mine ? 'mine' : ''}`}>
              <img className="feed-av" src={`/avatars/${characterOf(p.avatar).key}-${e.kind === 'bot_chat' ? 'cheer' : 'idle'}.webp`} alt="" width="34" height="34" />
              <span className="chat-bubble">
                <b>
                  {mine ? 'You' : p.nickname}
                  {e.kind === 'bot_chat' ? ' 🤖' : ''}
                </b>{' '}
                {e.kind === 'bot_chat' && !pro ? dejargon(e.message) : e.message}
              </span>
              <time className="feed-time">{timeAgo(e.created_at)}</time>
            </li>
          );
        }
        if (e.kind === 'item_used') {
          cls += ` feed-item item-${pl.item}${pl.blocked ? ' blocked' : ''}`;
          icon = ITEMS[pl.item]?.emoji;
        } else if (e.kind === 'item_drop') {
          cls += ' feed-drop';
        } else if (e.kind.startsWith('call_') || e.kind === 'calls_drafted' || e.kind === 'auto_calls') {
          cls += ' feed-call';
          icon = '⚡';
        } else if (e.kind === 'bet_settled') {
          cls += ` feed-settle settle-${pl.bad_beat ? 'badbeat' : pl.status}${pl.live ? ` settle-live${isFresh(e) ? ' fresh' : ''}` : ''}`;
        } else if (e.kind === 'props_added' || e.kind === 'bookie_error') {
          cls += ' feed-bookie';
          icon = '🎙️';
        } else if (e.kind === 'ai_graded' || e.kind === 'host_final') {
          cls += ' feed-bookie';
          icon = e.kind === 'ai_graded' ? '🤖' : '🏁';
        } else if (e.kind === 'host_void') {
          cls += ' feed-bookie';
          icon = '🧹';
        } else if (e.kind === 'props_config') {
          cls += ' feed-bookie';
          icon = '🏈';
        } else if (e.kind === 'game_length' || e.kind === 'last_call') {
          cls += ' feed-bookie';
          icon = e.kind === 'last_call' ? '⏰' : '⏱';
        } else if (e.kind === 'live_open') {
          cls += ' feed-live';
          icon = '🔴';
        } else if (e.kind === 'live_void') {
          cls += ' feed-bookie';
          icon = '📉';
        } else if (e.kind === 'room_closed') {
          cls += ' feed-closed';
          icon = '🏆';
        }
        return (
          <li key={e.id} className={cls}>
            {p && !icon ? (
              <img className="feed-av" src={`/avatars/${characterOf(p.avatar).key}-${e.kind === 'bet_settled' && pl.status === 'lost' ? 'ouch' : e.kind === 'bet_settled' && pl.status === 'won' ? 'cheer' : 'idle'}.webp`} alt="" width="34" height="34" />
            ) : (
              <span className="feed-icon" aria-hidden="true">
                {icon || '•'}
              </span>
            )}
            <span className="feed-msg">
              {e.kind === 'bet_settled' && pl.live && <span className="live-tag">LIVE</span>}
              {partyWords(['item_used', 'ai_graded', 'host_final', 'live_open', 'live_void', 'game_length', 'last_call', 'props_config', 'host_void'].includes(e.kind) ? e.message.replace(/^\S+\s/, '') : e.message.replace(/^⚡\s/, ''), pro)}
            </span>
            <time className="feed-time">{timeAgo(e.created_at)}</time>
          </li>
        );
      })}
    </ol>
  );
}
