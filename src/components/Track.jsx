import { useLayoutEffect, useRef, useState } from 'react';
import Avatar from './Avatar.jsx';
import { fmtBucks } from '../lib/format.js';
import { ITEMS } from '../lib/items.js';
import { laneOrder, places, standing } from '../lib/race.js';

const ORDINAL = ['1st', '2nd', '3rd'];
const ord = (n) => ORDINAL[n] || `${n + 1}th`;

// The race: one lane per player (join order keeps lanes stable), characters slide
// toward the finish flag as their bankroll grows. Thrown items fly lane to lane.
export default function Track({ players, room, online, moods, projectiles, clearShot, meId, pending, big = false }) {
  const { lanes, pinned } = laneOrder(players, pending, meId);
  const place = places(players, pending);
  const vals = players.map((p) => standing(p, pending));
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const pos = (p) => (max === min ? 0.5 : (standing(p, pending) - min) / (max - min));
  const now = Date.now();
  const laneH = big ? 104 : 74;
  const size = big ? 92 : 64;

  const wrap = useRef(null);
  const [width, setWidth] = useState(600);
  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const tagW = big ? 170 : 116;
  const runway = Math.max(80, width - size - 56 - 30);
  const xOf = (p) => 56 + pos(p) * runway;
  const laneIndex = Object.fromEntries(lanes.map((p, i) => [p.id, i]));
  const centerOf = (id) => {
    const p = players.find((x) => x.id === id);
    if (!p) return null;
    return { x: xOf(p) + size / 2, y: laneIndex[id] * laneH + laneH / 2 };
  };

  return (
    <div className={`track ${big ? 'track-big' : ''}`} ref={wrap} style={{ '--lane-h': `${laneH}px` }}>
      <div className="track-finish" aria-hidden="true" />
      <div className="track-start" aria-hidden="true" />
      <ol className="track-lanes" aria-label="Standings">
        {lanes.map((p) => {
          const r = place[p.id].rank;
          const asleep = !p.is_bot && !online.has(p.id);
          const frozen = p.frozen_until && new Date(p.frozen_until).getTime() > now;
          const delta = standing(p, pending) - Number(room.starting_bank);
          return (
            <li key={p.id} className={`lane ${p.id === meId ? 'lane-me' : ''} ${pinned === p.id ? 'lane-pinned' : ''}`}>
              <div className="lane-runner" style={{ transform: `translateX(${xOf(p)}px)` }}>
                <Avatar
                  avatar={p.avatar}
                  size={size}
                  asleep={asleep}
                  frozen={frozen}
                  shielded={p.shielded}
                  shieldCharges={p.shield_charges}
                  onFire={p.streak >= 3}
                  react={moods[p.id]}
                />
              </div>
              <div
                className={`lane-tag ${pos(p) > 0.5 ? 'tag-left' : ''}`}
                style={{ width: tagW, transform: `translateX(${pos(p) > 0.5 ? Math.max(0, xOf(p) - tagW - 4) : xOf(p) + size + 6}px)` }}
              >
                <span className={`rank rank-${r}`}>
                  {place[p.id].tied ? 'T-' : ''}
                  {ord(r)}
                </span>
                <span className="lane-name">
                  {p.nickname}
                  {p.is_bot && <span className="bot-tag" aria-label="computer player"> 🤖</span>}
                  {p.id === meId && <span className="you"> (you)</span>}
                </span>
                <span className="lane-bank">
                  {fmtBucks(standing(p, pending))}
                  {Math.abs(delta) >= 0.01 && (
                    <span className={delta > 0 ? 'up' : 'down'}>
                      {' '}
                      {delta > 0 ? '+' : '−'}
                      {fmtBucks(Math.abs(delta))}
                    </span>
                  )}
                </span>
                {pending?.[p.id] > 0 && <span className="lane-risk">🎟️ {fmtBucks(pending[p.id])} in play</span>}
              </div>
            </li>
          );
        })}
      </ol>
      {projectiles.map((s) => {
        const a = centerOf(s.from);
        const b = centerOf(s.to);
        if (!a || !b) return null;
        return (
          <span
            key={s.id}
            className={`projectile ${s.blocked ? 'blocked' : ''} ${s.golden ? 'golden' : ''}`}
            style={{ '--x0': `${a.x}px`, '--y0': `${a.y}px`, '--x1': `${b.x}px`, '--y1': `${b.y}px` }}
            onAnimationEnd={() => clearShot(s.id)}
            aria-hidden="true"
          >
            {ITEMS[s.item]?.emoji || '💥'}
          </span>
        );
      })}
    </div>
  );
}
