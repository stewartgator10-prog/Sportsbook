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

function lengthLine(room, endLabel) {
  if (room?.length_minutes) return `This game runs ${fmtLength(room.length_minutes)}.`;
  if (room?.end_game_id) return `The night ends when ${endLabel || 'tonight’s last game'} goes final.`;
  return 'The host ends the night when the games are done.';
}

// A five-card walkthrough the first time someone sits down in a room: why you're here and how it works.
export default function Tutorial({ open, onClose, room, avatar = 'goat', bank, endLabel = null }) {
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

  const close = (how) => {
    markSeen();
    onClose(how);
  };
  const STEPS = [
    {
      art: <img src={`/avatars/${avatar}-cheer.webp`} alt="" className="tut-av" />,
      title: 'Welcome to game night',
      body: (
        <>
          <p>Make picks on tonight&apos;s games with your friends. Most Bucks at the end wins.</p>
          <p>
            Everyone starts with <b>{bank ? Number(bank).toLocaleString() : 'the same'} Bucks</b>. It&apos;s play money: no deposits, no cash-outs, just bragging rights.
          </p>
        </>
      ),
    },
    {
      art: <div className="tut-art">👆</div>,
      title: 'Tap who wins',
      body: (
        <>
          <p>On the <b>Board</b>, tap the team you think wins, choose how many Bucks, done.</p>
          <p>“10 → 26” means 10 Bucks gets 26 back if you&apos;re right. No sports knowledge needed: go with your gut, the colors, or the cuter mascot.</p>
        </>
      ),
    },
    {
      art: <div className="tut-art items">🍄🧊🍌🔵</div>,
      title: 'Mess with your friends',
      body: (
        <>
          <p>Picks of 25+ Bucks can win an <b>item</b>: Freeze a friend, Jinx their pick, or throw a Blue Shell at whoever&apos;s in first.</p>
        </>
      ),
    },
    {
      art: <div className="tut-art">⚡</div>,
      title: 'Quick Calls',
      body: (
        <>
          <p>During the game, quick questions pop up (“Run or pass?”). Tap an answer fast for free Bucks.</p>
        </>
      ),
    },
    {
      art: <div className="tut-art">🏆</div>,
      title: 'Win the night',
      body: (
        <>
          <p>The <b>Track</b> is the race: the leader runs out front. {lengthLine(room, endLabel)}</p>
          <p className="tut-pro">For the bettors: switch the Board to <b>Pro odds</b> for spreads, parlays and live betting.</p>
        </>
      ),
    },
  ];
  const s = STEPS[step];
  const last = step === STEPS.length - 1;

  return (
    <div className="tut-backdrop" role="dialog" aria-modal="true" aria-labelledby="tut-title" onClick={(e) => e.target === e.currentTarget && close()}>
      <div className="tut-card" key={step}>
        <button type="button" className="tut-skip link" onClick={() => close()}>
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
          <button type="button" className="btn btn-go" onClick={() => (last ? close('play') : setStep(step + 1))}>
            {last ? 'Make my first pick' : 'Next'}
          </button>
        </div>
      </div>
    </div>
  );
}
