import { useState } from 'react';
import { api } from '../lib/api.js';
import { useToast } from './Toasts.jsx';

// One-tap trash talk for thumbs mid-game; type anything else in the box.
const TAUNTS = ['🔒 Lock it in', '🥶 Ice cold', '💀 Bad beat incoming', '🙏 Sweating this one', '😂 Fade me', '🐐 Called it'];

export default function ChatBox({ seat }) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async (msg) => {
    const m = msg.trim();
    if (!m || busy) return;
    setBusy(true);
    try {
      await api.chat(seat, m);
      setText('');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="chatbox">
      <form
        className="chat-form"
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={140}
          placeholder="Talk some trash…"
          aria-label="Message the room"
          enterKeyHint="send"
        />
        <button type="submit" className="btn btn-go" disabled={busy || !text.trim()}>
          Send
        </button>
      </form>
      <div className="taunts" aria-label="Quick taunts">
        {TAUNTS.map((t) => (
          <button key={t} type="button" className="chip" disabled={busy} onClick={() => send(t)}>
            {t}
          </button>
        ))}
      </div>
    </div>
  );
}
