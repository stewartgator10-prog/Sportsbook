import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import QRCode from 'qrcode';
import { useRoom } from '../hooks/useRoom.js';
import { usePresence } from '../hooks/usePresence.js';
import { useNow } from '../hooks/useNow.js';
import { LiveOverlay } from '../components/Overlay.jsx';
import { useWindowSize } from '../components/PopOutOverlay.jsx';

// /r/CODE/rail: a tall, narrow view for a TV's split screen (Multi View) or a
// tablet propped next to the TV. Standings plus big-moment banners.
export default function Rail() {
  const { code } = useParams();
  const r = useRoom(code);
  useNow(5000);
  const online = usePresence(r.room?.id, null);
  const size = useWindowSize(window);
  const layout = size && size.w > size.h * 1.6 ? 'strip' : 'rail'; // short & wide → strip
  const [qr, setQr] = useState(null);
  useEffect(() => {
    QRCode.toDataURL(`${window.location.origin}/r/${code.toUpperCase()}`, { margin: 1, width: 240, color: { dark: '#20123A', light: '#FFFFFF' } })
      .then(setQr)
      .catch(() => {});
  }, [code]);

  if (r.status !== 'ready') return <main className="center-page"><div className="loader" aria-label="Loading" /></main>;
  return (
    <main className={`rail-page rail-${layout}`}>
      <LiveOverlay win={window} room={r.room} players={r.players} online={online} events={r.events} layout={layout} />
      {qr && layout === 'rail' && <img className="rail-qr" src={qr} alt={`QR code to join room ${r.room.code}`} />}
    </main>
  );
}
