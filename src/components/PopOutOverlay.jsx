import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

export const canPopOut = () => typeof window !== 'undefined' && 'documentPictureInPicture' in window;

export function useWindowSize(win) {
  const [size, setSize] = useState(() => (win ? { w: win.innerWidth, h: win.innerHeight } : null));
  useEffect(() => {
    if (!win) return undefined;
    const on = () => setSize({ w: win.innerWidth, h: win.innerHeight });
    on();
    win.addEventListener('resize', on);
    return () => win.removeEventListener('resize', on);
  }, [win]);
  return size;
}

// Opens an always-on-top window (Document Picture-in-Picture, Chrome/Edge desktop)
// that floats over the game, even full screen. The overlay lives in this page's
// React tree and is portaled into the floating window, so it stays live.
// render(win, layout) returns the overlay; layout flips to "rail" if the window is tall.
export default function PopOutOverlay({ render }) {
  const [pip, setPip] = useState(null);
  const [error, setError] = useState(null);
  const size = useWindowSize(pip);

  const open = async () => {
    setError(null);
    try {
      const win = await window.documentPictureInPicture.requestWindow({ width: 860, height: 190 });
      for (const node of document.head.querySelectorAll('link[rel="stylesheet"], style')) {
        const copy = node.cloneNode(true);
        if (copy.tagName === 'LINK') copy.href = node.href; // absolute, for the new document
        win.document.head.appendChild(copy);
      }
      win.document.title = 'Bad Beat Club overlay';
      win.document.body.className = 'pip-body';
      win.addEventListener('pagehide', () => setPip(null), { once: true });
      setPip(win);
    } catch (e) {
      setError('Could not open the overlay. Click the button again.');
    }
  };

  useEffect(() => () => pip?.close(), [pip]);

  if (!canPopOut()) {
    return (
      <p className="popout-note">
        The floating overlay needs Chrome or Edge on a computer. On a TV with split screen, use the rail view instead.
      </p>
    );
  }

  return (
    <div className="popout">
      {pip ? (
        <>
          <p className="popout-note">The overlay is open. Put the game in full screen; the overlay stays on top. Drag its edges to resize it.</p>
          <button type="button" className="btn btn-ghost" onClick={() => pip.close()}>
            Close overlay
          </button>
        </>
      ) : (
        <button type="button" className="btn btn-go" onClick={open}>
          Pop out overlay
        </button>
      )}
      {error && <p className="error">{error}</p>}
      {pip && size && createPortal(render(pip, size.h > size.w * 1.1 ? 'rail' : 'strip'), pip.document.body)}
    </div>
  );
}
