import { useEffect, useState } from 'react';
import { ITEMS } from '../lib/items.js';

// Full-screen "you got hit" moments, plus a frost overlay while you're frozen.
export default function HitFlash({ react, frozenUntil, now }) {
  const [flash, setFlash] = useState(null);
  useEffect(() => {
    if (!react || react.mood !== 'ouch' || !ITEMS[react.fx]) return undefined;
    setFlash({ fx: react.fx, golden: !!react.golden, key: react.until });
    const t = setTimeout(() => setFlash(null), 1600);
    if (navigator.vibrate) {
      try {
        navigator.vibrate([60, 40, 120]);
      } catch {
        /* not supported */
      }
    }
    return () => clearTimeout(t);
  }, [react?.until]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!flash) return undefined;
    document.body.classList.add('shake');
    const t = setTimeout(() => document.body.classList.remove('shake'), 650);
    return () => {
      clearTimeout(t);
      document.body.classList.remove('shake');
    };
  }, [flash]);

  const frozenLeft = frozenUntil ? Math.ceil((new Date(frozenUntil).getTime() - now) / 1000) : 0;
  const copy = {
    shell: 'Blue Shelled!',
    jinx: 'Jinxed!',
    freeze: 'Frozen!',
    swap: 'Swapped!',
  };

  return (
    <>
      {flash && (
        <div key={flash.key} className={`hit-flash hit-${flash.fx} ${flash.golden ? 'hit-golden' : ''}`} aria-live="assertive">
          <span className="hit-emoji">{ITEMS[flash.fx].emoji}</span>
          <span className="hit-text">
            {flash.golden ? '🌟 Golden ' : ''}
            {copy[flash.fx] || 'Hit!'}
          </span>
        </div>
      )}
      {frozenLeft > 0 && (
        <div className="frost" aria-hidden="true">
          <span className="frost-timer">🧊 Thaws in {Math.floor(frozenLeft / 60)}:{String(frozenLeft % 60).padStart(2, '0')}</span>
        </div>
      )}
    </>
  );
}
