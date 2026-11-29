import { useNavigate, useLocation } from 'react-router-dom';

// The corner "Start playing" button (same look as the one on /watch/). Takes you to the
// home page's Host a room form and puts the cursor in the nickname box.
export function goToStart() {
  const form = document.getElementById('start');
  if (!form) return false;
  form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  setTimeout(() => form.querySelector('input[required]')?.focus({ preventScroll: true }), 450);
  return true;
}

export default function StartPlaying({ corner = 'top', label = 'Start playing' }) {
  const nav = useNavigate();
  const { pathname } = useLocation();
  return (
    <a
      className={`start-playing ${corner}`}
      href="/#start"
      onClick={(e) => {
        e.preventDefault();
        if (pathname === '/' && goToStart()) return;
        nav('/#start');
      }}
    >
      ▶ {label}
    </a>
  );
}
