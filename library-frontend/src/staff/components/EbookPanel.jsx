// An e-book, as the librarian prepares it: the PDF in, pages out.
//
// Readers are never sent the PDF (see handlers/ebook_pages.go). They are sent
// one picture of one page at a time, so the PDF has to become pictures first —
// and that happens here, in the librarian's browser, with pdf.js. The server
// cannot do it: one of the ways it ships is a single binary on cPanel, where no
// PDF renderer can be installed. The librarian already holds the file, so
// rendering it on their machine gives nothing away.
//
// Each page goes up as a JPEG with the number printed on it and where each of
// its words sits. The words themselves stay on the server; readers only get
// the boxes, to snap a highlighter to and to light up the word being read.

import { useCallback, useEffect, useRef, useState } from 'react';
import api, { API_ORIGIN } from '../../api/axios';
import { ink, shell, radius } from '../theme';
import { Btn, Input } from './StaffShell';
import AudioTracks from './AudioTracks';

const PAGE_WIDTH = 1400;   // px; sharp at full width on a laptop, ~250 KB a page
const JPEG_QUALITY = 0.85;
const PARALLEL = 3;        // pages rendering and uploading at once

// The characters Go's strings.Fields splits on. The server counts words that
// way and refuses a page whose boxes and words disagree, so this has to split
// exactly the same — JavaScript's \s differs by two characters.
const SPACE = /[\t\n\v\f\r \u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+/;

async function loadPdfJs() {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs;
}

const clamp = (v) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
const round = (v) => Math.round(clamp(v) * 10000) / 10000;

// Words and their boxes, as fractions of the page, from pdf.js's text items.
// An item is a run of text in one font; its width is shared out over its
// characters evenly, which is near enough to put a highlight on a word.
function wordsOf(items, viewport, Util) {
  const words = [];
  const boxes = [];
  for (const it of items) {
    const str = (it.str || '').replace(/\ufeff/g, '');
    if (!str.trim()) continue;
    const m = Util.transform(viewport.transform, it.transform);
    const size = Math.hypot(m[2], m[3]) || Math.abs(it.height) || 10;
    const x = m[4];
    const top = m[5] - size * 0.9;
    const per = (it.width * viewport.scale) / str.length;
    const re = new RegExp(SPACE.source, 'g');
    let at = 0;
    const parts = [];
    for (let hit; (hit = re.exec(str)); ) {
      if (hit.index > at) parts.push([at, hit.index]);
      at = hit.index + hit[0].length;
    }
    if (at < str.length) parts.push([at, str.length]);
    for (const [a, b] of parts) {
      words.push(str.slice(a, b));
      boxes.push([
        round((x + a * per) / viewport.width),
        round(top / viewport.height),
        round(((b - a) * per) / viewport.width),
        round((size * 1.15) / viewport.height),
      ]);
    }
  }
  return { text: words.join(' '), boxes };
}

async function send(path, form, tries = 3) {
  for (let i = 1; ; i += 1) {
    try {
      return await api.post(path, form);
    } catch (e) {
      const status = e.response?.status || 0;
      if (i >= tries || (status >= 400 && status < 500)) throw e;
      await new Promise((r) => setTimeout(r, 800 * i));
    }
  }
}

// pdfToPages turns the PDF in data into the book's pages on the server.
// firstPrinted is the PDF page that has "1" printed on it; a PDF that numbers
// its own pages (page labels) is taken at its word instead.
async function pdfToPages({ data, bookId, firstPrinted, onProgress, cancelled }) {
  const pdfjs = await loadPdfJs();
  // In pdf.js 6 the loading task, not the document, is what frees the
  // worker; it is destroyed however this ends, cancelled or failed included.
  const task = pdfjs.getDocument({ data });
  try {
    return await makePages(pdfjs, await task.promise, { bookId, firstPrinted, onProgress, cancelled });
  } finally {
    task.destroy().catch(() => {});
  }
}

async function makePages(pdfjs, doc, { bookId, firstPrinted, onProgress, cancelled }) {
  const total = doc.numPages;
  const labels = await doc.getPageLabels().catch(() => null);
  const labelOf = (seq) => {
    if (labels && labels[seq - 1] != null) return String(labels[seq - 1]).trim();
    return seq >= firstPrinted ? String(seq - firstPrinted + 1) : '';
  };

  await api.post(`/ebook/${bookId}/pages/start`, { page_count: total });
  let next = 1;
  let done = 0;
  onProgress?.(0, total);

  const worker = async () => {
    while (next <= total) {
      if (cancelled?.()) throw new Error('cancelled');
      const seq = next;
      next += 1;
      const page = await doc.getPage(seq);
      const base = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: PAGE_WIDTH / base.width });

      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(vp.width);
      canvas.height = Math.floor(vp.height);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; // a JPEG has no transparency; blank is paper
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      // 'print' makes pdf.js draw straight through instead of a frame at a
      // time: a background tab gets no animation frames, and a librarian
      // who switched tabs would come back to a conversion that had stopped.
      await page.render({ canvasContext: ctx, viewport: vp, canvas, intent: 'print' }).promise;
      const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', JPEG_QUALITY));

      const { text, boxes } = wordsOf((await page.getTextContent()).items, base, pdfjs.Util);
      const form = new FormData();
      form.append('image', blob, `${seq}.jpg`);
      form.append('label', labelOf(seq));
      form.append('text', text);
      form.append('words', JSON.stringify(boxes));
      await send(`/ebook/${bookId}/pages/${seq}`, form);

      page.cleanup();
      canvas.width = 0;
      done += 1;
      onProgress?.(done, total);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  await api.post(`/ebook/${bookId}/pages/finish`);
  return total;
}

export default function EbookPanel({ book, t, say, onSaved }) {
  const [info, setInfo] = useState(null);
  const [first, setFirst] = useState('1');
  const [progress, setProgress] = useState(null);
  const [err, setErr] = useState('');
  const gone = useRef(false);

  const load = useCallback(() => (
    api.get(`/ebook/${book.id}/info`).then((r) => setInfo(r.data)).catch(() => setInfo(null))
  ), [book.id]);
  useEffect(() => { load(); }, [load]);
  // Closing the dialog stops the upload; the half-made pages stay hidden
  // (PROCESSING) until it is run again.
  // Reset on mount as well: React mounts twice in development, and a flag
  // only ever set would cancel every upload before its first page.
  useEffect(() => {
    gone.current = false;
    return () => { gone.current = true; };
  }, []);

  const convert = async (data) => {
    setErr('');
    setProgress({ done: 0, total: 0 });
    try {
      await pdfToPages({
        data,
        bookId: book.id,
        firstPrinted: Math.max(1, parseInt(first, 10) || 1),
        onProgress: (done, total) => { if (!gone.current) setProgress({ done, total }); },
        cancelled: () => gone.current,
      });
      if (gone.current) return;
      say(t('staff.eb.done'));
      onSaved?.();
    } catch (e) {
      if (!gone.current) setErr(e.response?.data?.error || t('staff.eb.failed'));
    } finally {
      if (!gone.current) {
        setProgress(null);
        load();
      }
    }
  };

  // A new PDF: keep it (only staff can ever fetch it back), then make pages.
  const choose = async (file) => {
    if (!file) return;
    setErr('');
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await api.post('/upload/ebook', form);
      await api.put('/books/' + book.id, { ebook_url: res.data?.url || res.data?.path });
    } catch {
      setErr(t('msg.opFailed'));
      return;
    }
    await convert(new Uint8Array(await file.arrayBuffer()));
  };

  // A PDF uploaded before e-books were pages: fetch it back and make pages.
  const fromStored = async () => {
    setErr('');
    try {
      const res = await fetch(`${API_ORIGIN}/api/ebook/${book.id}`, {
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
      });
      if (!res.ok) throw new Error('fetch');
      await convert(new Uint8Array(await res.arrayBuffer()));
    } catch {
      setErr(t('staff.eb.failed'));
    }
  };

  const busy = !!progress;
  let status;
  if (busy) {
    status = progress.total
      ? t('staff.eb.making', { done: progress.done, total: progress.total })
      : t('staff.eb.reading');
  } else if (info?.ready) {
    status = t('staff.eb.ready', { n: info.digital?.page_count ?? '' });
  } else if (info?.digital_status === 'PROCESSING') {
    status = t('staff.eb.stopped');
  } else if (info?.has_pdf) {
    status = t('staff.eb.pdfOnly');
  } else {
    status = t('staff.eb.none');
  }

  return (
    <section style={{
      border: '1px solid ' + shell.border, borderRadius: radius.card, padding: 14,
      display: 'flex', flexDirection: 'column', gap: 10,
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
        <strong style={{ fontSize: 14 }}>{t('staff.inv.ebook')}</strong>
        {info?.ready && !busy && (
          <a href={`/app/read/${book.id}`} target="_blank" rel="noreferrer"
            style={{ fontSize: 13, fontWeight: 700, color: '#0E3159' }}>
            {t('staff.eb.open')} →
          </a>
        )}
      </div>
      <div style={{ fontSize: 13, color: ink.body, lineHeight: 1.5 }}>{status}</div>
      {busy && progress.total > 0 && (
        <div style={{ height: 6, background: shell.border, borderRadius: 99, overflow: 'hidden' }}>
          <div style={{
            width: `${(progress.done / progress.total) * 100}%`, height: '100%',
            background: '#0E3159', transition: 'width .3s',
          }} />
        </div>
      )}
      {err && <div role="alert" style={{ fontSize: 13, color: '#B91C1C' }}>{err}</div>}

      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 600, color: ink.strong }}>
          {t('staff.eb.firstPrinted')}
          <Input type="number" min="1" value={first} disabled={busy}
            onChange={(e) => setFirst(e.target.value)} style={{ width: 90 }} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 600, color: ink.strong }}>
          {t('staff.eb.upload')}
          <input type="file" accept="application/pdf" disabled={busy}
            onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }}
            style={{ fontSize: 12 }} />
        </label>
        {info?.has_pdf && !busy && (
          <Btn kind="secondary" onClick={fromStored}>
            {info.ready ? t('staff.eb.remake') : t('staff.eb.make')}
          </Btn>
        )}
      </div>
      <div style={{ fontSize: 12, color: ink.dim, lineHeight: 1.5 }}>{t('staff.eb.firstHint')}</div>

      {info?.ready && !busy && (
        <AudioTracks book={book} pages={info.digital?.pages || []} t={t} say={say} />
      )}
    </section>
  );
}
