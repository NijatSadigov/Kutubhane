// A reader's own marks in one book — highlights, pen strokes, notes,
// bookmarks — kept on the server, so they are there on any device next time.
//
// Every change shows at once and is sent straight away. One that cannot be
// sent (no connection, the server away) waits in this device's storage and is
// sent again: every 30 seconds, when the connection comes back, and the next
// time the book is opened. Each mark carries an id made here, so sending it
// twice updates it rather than making a second one.

import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../../api/axios';

export function newMarkId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
}

const parse = (m) => {
  let data = m.data;
  if (typeof data === 'string') {
    try { data = JSON.parse(data); } catch { data = {}; }
  }
  return { client_id: m.client_id, page_seq: m.page_seq, kind: m.kind, color: m.color, text: m.text || '', data: data || {} };
};

export default function useMarks(bookId, enabled) {
  const [marks, setMarks] = useState([]);
  const [waiting, setWaiting] = useState(0); // changes not yet on the server
  const pending = useRef(new Map());          // client_id -> { op, mark }
  const flushing = useRef(false);
  const key = `kutubhane.pendingMarks.${bookId}`;

  const persist = useCallback(() => {
    try { localStorage.setItem(key, JSON.stringify([...pending.current.values()])); } catch { /* full or private */ }
    setWaiting(pending.current.size);
  }, [key]);

  const flush = useCallback(async () => {
    if (flushing.current || !pending.current.size) return;
    flushing.current = true;
    try {
      for (const item of [...pending.current.values()]) {
        const { op, mark } = item;
        try {
          if (op === 'del') {
            await api.delete(`/ebook/${bookId}/annotations/${mark.client_id}`);
          } else {
            await api.put(`/ebook/${bookId}/annotations/${mark.client_id}`, {
              page_seq: mark.page_seq, kind: mark.kind, color: mark.color, data: mark.data, text: mark.text,
            });
          }
          if (pending.current.get(mark.client_id) === item) pending.current.delete(mark.client_id);
        } catch (e) {
          const s = e.response?.status || 0;
          // Refused for what it is — saying it again will not help.
          if (s >= 400 && s < 500 && s !== 401 && s !== 429) pending.current.delete(mark.client_id);
          else break; // offline or the server is away: try later, in order
        }
      }
    } finally {
      flushing.current = false;
      persist();
    }
  }, [bookId, persist]);

  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    try {
      const saved = JSON.parse(localStorage.getItem(key) || '[]');
      pending.current = new Map(saved.map((it) => [it.mark.client_id, it]));
    } catch { pending.current = new Map(); }
    setWaiting(pending.current.size);

    api.get(`/ebook/${bookId}/annotations`).then((r) => {
      if (!alive) return;
      const byId = new Map((r.data || []).map((m) => [m.client_id, parse(m)]));
      // What this device changed and has not sent yet wins.
      for (const { op, mark } of pending.current.values()) {
        if (op === 'del') byId.delete(mark.client_id);
        else byId.set(mark.client_id, mark);
      }
      setMarks([...byId.values()]);
      flush();
    }).catch(() => {});

    const timer = setInterval(flush, 30 * 1000);
    window.addEventListener('online', flush);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener('online', flush);
    };
  }, [bookId, enabled, key, flush]);

  const save = useCallback((mark) => {
    setMarks((list) => [...list.filter((m) => m.client_id !== mark.client_id), mark]);
    pending.current.set(mark.client_id, { op: 'put', mark });
    persist();
    flush();
  }, [persist, flush]);

  const remove = useCallback((mark) => {
    setMarks((list) => list.filter((m) => m.client_id !== mark.client_id));
    pending.current.set(mark.client_id, { op: 'del', mark });
    persist();
    flush();
  }, [persist, flush]);

  return { marks, save, remove, waiting };
}
