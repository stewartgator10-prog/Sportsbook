import { useEffect, useState } from 'react';
import { fmtLength } from './LengthPicker.jsx';

const KEY = 'bbc:tutorial-seen';
export const tutorialSeen = () => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return true; // storage blocked: don't nag every visit
  }
};
const markSeen = () => {
  try {
    localStorage.setItem(KEY, '1');
  } catch {
    /* private mode */
  }
};

function lengthLine(room) {
  if (room?.length_minutes) return `This game runs ${fmtLength(room.length_minutes)}.`;
  if (room?.end_game_id) return 'This game runs until the featured game goes final.';
  return 'The host ends the night when the games are done.';
}

// A five-card walkthrough the first time someone sits down in a room: why you're here and how it works.
export default function Tutorial({ open, onClose, room, avatar = 'goat', bank }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (open) setStep(0);
  }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') close();
      if (e.key === 'ArrowRight') setStep((s) => Math.min(s + 1, STEPS.length - 1));
      if (e.key === 'ArrowLeft') setStep((s) => Math.max(s - 1, 0));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  if (!open) return null;

  const close = () => {
    markSeen();
    onClose();
  };
  const STEPS = [
    {
      art: <img src={`/avatars/${avatar}-cheer.webp`} alt="" className="tut-av" />,
      title: 'Welcome to the club',
      body: (
        <>
          <p>You&apos;re here to watch the game with your buddies and find out <b>who really knows ball</b>.</p>
          <p>
            Everyone starts with <b>{bank ? Number(bank).toLocaleString() : 'the same'} Bucks</b>. It&apos;s play money: no deposits, no cash-outs, just bragging rights.
          </p>
        </>
      ),
    },
    {
      art: <div className="tut-art">🎟️</div>,
      title: 'Pick your lines',
      body: (
        <>
          <p>Open the <b>Board</b> and tap any odds to add them to your slip. Go with a single, stack a parlay, or build a same-game parlay.</p>
          <p>Game already on? Hit <b>🔴 Go live</b> for a 90-second live betting window.</p>
        </>
      ),
    },
    {
      art: <div className="tut-art items">🍄🧊🍌🔵</div>,
      title: 'Mess with your friends',
      body: (
        <>
          <p>Tickets of 25+ Bucks can drop an <b>item box</b>.</p>
          <p><b>Boost</b> your own ticket, <b>Freeze</b> a buddy, <b>Jinx</b> their parlay, or launch a <b>Blue Shell</b> at whoever is in first.</p>
        </>
      ),
    },
    {
      art: <div className="tut-art">⚡</div>,
      title: 'Make the call',
      body: (
        <>
          <p><b>Quick Calls</b> pop up during the game: run or pass, who scores next, stat over/unders. Answer fast for Bucks.</p>
          <p>Get five right in a row and you earn a <b>Golden box</b> 🌟</p>
        </>
      ),
    },
    {
      art: <div className="tut-art">🏆</div>,
      title: 'Win the night',
      body: (
        <>
          <p>The <b>Track</b> shows the race. Talk trash in the feed. {lengthLine(room)}</p>
          <p><b>Biggest bankroll at the final whistle takes the crown.</b></p>
        </>
      ),
    },
  ];
  const s = STEPS[step];
  const last = step === STEPS.length - 1;

  return (
    <div className="tut-backdrop" role="dialog" aria-modal="true" aria-labelledby="tut-title" onClick={(e) => e.target === e.currentTarget && close()}>
      <div className="tut-card" key={step}>
        <button type="button" className="tut-skip link" onClick={close}>
          Skip
        </button>
        <div className="tut-art-wrap">{s.art}</div>
        <p className="tut-step">
          {step + 1} of {STEPS.length}
        </p>
        <h2 id="tut-title">{s.title}</h2>
        <div className="tut-body">{s.body}</div>
        <div className="tut-dots" aria-hidden="true">
          {STEPS.map((_, i) => (
            <i key={i} className={i === step ? 'on' : ''} />
          ))}
        </div>
        <div className="tut-actions">
          {step > 0 ? (
            <button type="button" className="btn btn-ghost" onClick={() => setStep(step - 1)}>
              Back
            </button>
          ) : (
            <a className="btn btn-ghost" href="/watch/" target="_blank" rel="noreferrer">
              ▶ 1-min video
            </a>
          )}
          <button type="button" className="btn btn-go" onClick={() => (last ? close() : setStep(step + 1))}>
            {last ? "Let's play" : 'Next'}
          </button>
        </div>
      </div>
    </div>
  );
}
