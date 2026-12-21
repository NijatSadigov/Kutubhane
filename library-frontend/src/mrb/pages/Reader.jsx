// The e-reader — a book read in the browser, one page at a time.
//
// What this protects, said plainly, because it is easy to oversell:
// **a web page cannot stop a screenshot.** No browser gives a page that power;
// the black screenshots of a streaming service come from video protection,
// which only covers video. Somebody with the book open can photograph their
// screen and there is no defeating that from here.
//
// What it does do:
//
//   - the book never comes to the browser. Only the picture of the page being
//     read does (and the next one, ready to turn to), at a reading pace — the
//     server refuses a script pulling pages faster than anyone reads;
//   - the reader's name, their number and the date are drawn into every
//     picture on the server. A screenshot, a saved file or a photograph says
//     whose account the page came out of. That is the part that changes
//     behaviour;
//   - there is no text on the page to select and copy. The highlighter snaps
//     to words from their boxes; the words stay on the server.
//
// The rest — no right-click, no printing, the page blurring when the window
// loses focus — is friction rather than protection, and is treated as such.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import api, { API_ORIGIN } from '../../api/axios';
import { useTranslation } from '../../i18n/LanguageContext';
import { brand, slate, font, radius } from '../theme';
import MarksLayer from '../reader/MarksLayer';
import useMarks, { newMarkId } from '../reader/useMarks';
import useAudioBook from '../reader/useAudioBook';

// A page counts as read once it has been open this long, and what has been
// read is reported after this long with nothing happening.
const DWELL_MS = 20 * 1000;
const IDLE_MS = 10 * 60 * 1000;

const HIGHLIGHTS = ['#FACC15', '#4ADE80', '#F472B6', '#60A5FA'];
const INKS = ['#1D4ED8', '#DC2626', '#15803D', '#0F172A'];
const PEN_WIDTHS = [0.0025, 0.005, 0.009];

const auth = () => ({ Authorization: `Bearer ${localStorage.getItem('token')}` });

export default function Reader() {
  const { id } = useParams();
  const [query] = useSearchParams();
  const { t } = useTranslation();
  const nav = useNavigate();

  const [info, setInfo] = useState(null);
  const [err, setErr] = useState('');
  const [page, setPage] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [dark, setDark] = useState(false);
  const [veiled, setVeiled] = useState(false);
  const [slow, setSlow] = useState(false);
  const [shown, setShown] = useState(null);   // { seq, bitmap }
  const [words, setWords] = useState({});     // seq -> boxes
  const [wrapW, setWrapW] = useState(800);
  const [tool, setTool] = useState('read');
  const [hl, setHl] = useState(HIGHLIGHTS[0]);
  const [ink, setInk] = useState(INKS[0]);
  const [penW, setPenW] = useState(PEN_WIDTHS[1]);
  const [note, setNote] = useState(null);      // the note being written or read
  const [drawer, setDrawer] = useState(false);
  const [jump, setJump] = useState('');
  const canvasRef = useRef(null);
  const wrapRef = useRef(null);
  const bitmaps = useRef(new Map());

  const pages = useMemo(() => info?.digital?.pages || [], [info]);
  const total = pages.length;
  const meta = pages[page - 1];
  const allowed = !!info?.allowed;

  // 1. May this reader open it, what are its pages, and where were they.
  useEffect(() => {
    let alive = true;
    api.get(`/ebook/${id}/info`)
      .then((r) => {
        if (!alive) return;
        setInfo(r.data);
        const n = r.data?.digital?.pages?.length || 0;
        const asked = parseInt(query.get('page') || '', 10);
        const start = asked >= 1 && asked <= n ? asked : r.data?.position || 1;
        setPage(Math.min(Math.max(1, start), Math.max(1, n)));
      })
      .catch((e) => { if (alive) setErr(e.response?.data?.error || t('msg.opFailed')); });
    return () => { alive = false; };
  }, [id, t]); // eslint-disable-line react-hooks/exhaustive-deps

  const { marks, save, remove, waiting } = useMarks(id, allowed);
  const audio = useAudioBook({ tracks: info?.audio, page, setPage });

  // 2. The page's picture, fetched with the token and drawn onto a canvas. It
  //    never becomes a link or an <img>, so there is no "save image as".
  const fetchPage = useCallback(async (seq) => {
    if (bitmaps.current.has(seq)) return bitmaps.current.get(seq);
    const res = await fetch(`${API_ORIGIN}/api/ebook/${id}/pages/${seq}/image`, { headers: auth() });
    if (res.status === 429) { const e = new Error('slow'); e.slow = true; throw e; }
    if (!res.ok) throw new Error('page');
    const bmp = await createImageBitmap(await res.blob());
    bitmaps.current.set(seq, bmp);
    for (const k of [...bitmaps.current.keys()]) {
      if (Math.abs(k - seq) > 2) { bitmaps.current.get(k)?.close?.(); bitmaps.current.delete(k); }
    }
    return bmp;
  }, [id]);

  useEffect(() => {
    if (!allowed || !page) return undefined;
    let alive = true;
    let retry;
    const load = () => {
      fetchPage(page)
        .then((bmp) => {
          if (!alive) return;
          setSlow(false);
          setShown({ seq: page, bitmap: bmp });
          // The next page, ready to turn to. Not the one before: going back
          // is rarer, and every page fetched counts against the pace.
          if (page < total) fetchPage(page + 1).catch(() => {});
        })
        .catch((e) => {
          if (!alive) return;
          if (e.slow) { setSlow(true); retry = setTimeout(load, 4000); } else setErr(t('mrb.read.failed'));
        });
    };
    load();
    if (!words[page]) {
      api.get(`/ebook/${id}/pages/${page}/words`)
        .then((r) => { if (alive) setWords((w) => ({ ...w, [page]: r.data?.words || [] })); })
        .catch(() => {});
    }
    return () => { alive = false; clearTimeout(retry); };
  }, [allowed, page, total, id, fetchPage, t]); // eslint-disable-line react-hooks/exhaustive-deps

  // The page's width follows the window, and the zoom.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setWrapW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [allowed]);

  const cssW = Math.round(Math.min(wrapW - 24, 900) * zoom);
  const cssH = meta ? Math.round(cssW * (meta.height / meta.width)) : 0;

  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !shown || shown.seq !== page) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(cssW * dpr);
    c.height = Math.round(cssH * dpr);
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(shown.bitmap, 0, 0, c.width, c.height);
  }, [shown, page, cssW, cssH]);

  const go = useCallback((n) => {
    setNote(null);
    setPage((p) => Math.min(Math.max(1, typeof n === 'function' ? n(p) : n), Math.max(1, total)));
  }, [total]);

  // Arrow keys turn pages; print and save do nothing.
  useEffect(() => {
    if (!allowed) return undefined;
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && ['p', 's'].includes(e.key.toLowerCase())) { e.preventDefault(); return; }
      if (e.target.closest?.('textarea, input')) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') go((n) => n + 1);
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') go((n) => n - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [allowed, go]);

  // The page blurs while the window is not the one in front. Some screen
  // capture tools take the front first; and a page nobody is looking at has
  // no need to be legible.
  useEffect(() => {
    const off = () => setVeiled(true);
    const on = () => setVeiled(false);
    window.addEventListener('blur', off);
    window.addEventListener('focus', on);
    return () => { window.removeEventListener('blur', off); window.removeEventListener('focus', on); };
  }, []);

  // Where the reader is, so the book opens there next time, on any device.
  useEffect(() => {
    if (!allowed || !page) return undefined;
    const timer = setTimeout(() => {
      api.put(`/ebook/${id}/position`, { page_seq: page }).catch(() => {});
    }, 1500);
    return () => clearTimeout(timer);
  }, [allowed, page, id]);

  // 3. The reading diary. A page counts once it has been open DWELL_MS —
  //    flicking through to a chapter is not reading it — and counts as
  //    listened to rather than read if the narration was playing on it. The
  //    furthest of each is sent on leaving the book, the tab being hidden, or
  //    IDLE_MS with nothing happening; the server keeps one entry per book,
  //    per day, per way of reading, and turns the page into the number printed
  //    on it.
  const furthest = useRef({ read: 0, heard: 0 });
  const sent = useRef({ read: 0, heard: 0 });
  const pageRef = useRef(page);
  const shownAt = useRef(0); // set when each page is shown
  const heardHere = useRef(false);
  useEffect(() => { if (audio.playing) heardHere.current = true; }, [audio.playing, page]);

  const credit = (seq) => {
    if (!seq || Date.now() - shownAt.current < DWELL_MS) return;
    const k = heardHere.current ? 'heard' : 'read';
    furthest.current[k] = Math.max(furthest.current[k], seq);
  };

  const flush = useCallback(() => {
    if (!allowed) return;
    credit(pageRef.current);
    for (const k of ['read', 'heard']) {
      const n = furthest.current[k];
      if (n <= sent.current[k]) continue;
      sent.current[k] = n;
      // keepalive, so the report survives the tab closing under it. Not
      // sendBeacon: that cannot carry the token, and the server has to know
      // whose diary this is.
      fetch(`${API_ORIGIN}/api/ebook/${id}/reading-log`, {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json', ...auth() },
        body: JSON.stringify({ seq: n, mode: k === 'heard' ? 'audio' : '' }),
      }).then((r) => { if (!r.ok) sent.current[k] = 0; })
        .catch(() => { sent.current[k] = 0; });
    }
  }, [id, allowed]);

  useEffect(() => {
    pageRef.current = page;
    shownAt.current = Date.now();
    heardHere.current = !!audio.playing;
    return () => credit(page);
  }, [page]); // eslint-disable-line react-hooks/exhaustive-deps

  const flushRef = useRef(flush);
  useEffect(() => { flushRef.current = flush; }, [flush]);
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') flushRef.current();
      else shownAt.current = Date.now();
    };
    const onPageHide = () => flushRef.current();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
      flushRef.current();
    };
  }, []);

  useEffect(() => {
    if (!allowed) return undefined;
    let timer = setTimeout(() => flushRef.current(), IDLE_MS);
    const poke = () => {
      clearTimeout(timer);
      timer = setTimeout(() => flushRef.current(), IDLE_MS);
    };
    const events = ['keydown', 'pointerdown', 'wheel', 'touchstart'];
    events.forEach((e) => window.addEventListener(e, poke, { passive: true }));
    return () => {
      clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, poke));
    };
  }, [allowed, page]);

  // 4. Marks.
  const pageMarks = useMemo(() => marks.filter((m) => m.page_seq === page), [marks, page]);
  const bookmark = pageMarks.find((m) => m.kind === 'BOOKMARK');
  const create = (m) => save({ client_id: newMarkId(), page_seq: page, text: '', ...m });
  const toggleBookmark = () => {
    if (bookmark) remove(bookmark);
    else create({ kind: 'BOOKMARK', color: '#D97706', data: {} });
  };
  const labelOf = (seq) => pages[seq - 1]?.label || '';

  const shell = {
    minHeight: '100vh', fontFamily: font.ui,
    background: dark ? '#0B1220' : slate.bg,
    color: dark ? '#E2E8F0' : slate.text,
    display: 'flex', flexDirection: 'column',
  };

  if (err || (info && !info.allowed)) {
    let message = err || t('mrb.read.notYours');
    if (!err && info?.has_ebook && !info.ready) message = t('mrb.read.preparing');
    return (
      <div style={{ ...shell, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <div style={{
          maxWidth: 420, textAlign: 'center', background: '#fff', color: slate.text,
          border: '1px solid ' + slate.border, borderRadius: radius.card, padding: 28,
        }}>
          <div style={{ fontSize: 40, marginBottom: 8 }}>📕</div>
          <h1 style={{ margin: '0 0 8px', fontSize: 19 }}>{t('mrb.read.cannot')}</h1>
          <p style={{ margin: '0 0 16px', fontSize: 14, color: slate.body, lineHeight: 1.5 }}>{message}</p>
          <button onClick={() => nav(-1)} style={btn(true)}>{t('common.back')}</button>
        </div>
      </div>
    );
  }

  const tools = [
    ['read', '☞', t('mrb.read.tool.read')],
    ['highlight', '▍', t('mrb.read.tool.highlight')],
    ['pen', '✎', t('mrb.read.tool.pen')],
    ['note', '🗨', t('mrb.read.tool.note')],
    ['eraser', '⌫', t('mrb.read.tool.eraser')],
  ];
  const label = labelOf(page);
  const ready = shown && shown.seq === page && meta;

  return (
    <div style={shell} onContextMenu={(e) => e.preventDefault()}>
      <style>{`
        @media print { body { display: none !important; } }
        .mrb-reader, .mrb-reader * { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
        .mrb-reader canvas { -webkit-user-drag: none; pointer-events: none; }
        .mrb-reader textarea { -webkit-user-select: text; user-select: text; }
        .mrb-reader-tools { scrollbar-width: none; }
        .mrb-reader-tools::-webkit-scrollbar { display: none; }
        @media (max-width: 640px) {
          .mrb-reader-wm { position: static !important; max-width: none !important; text-align: center !important; padding: 0 16px 96px; }
          .mrb-reader-printed { display: none; }
        }
      `}</style>

      <header style={{
        position: 'sticky', top: 0, zIndex: 10,
        background: dark ? 'rgba(11,18,32,.94)' : 'rgba(255,255,255,.94)',
        backdropFilter: 'blur(8px)',
        borderBottom: '1px solid ' + (dark ? '#1E293B' : slate.border),
        padding: '8px 14px', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
      }}>
        <button onClick={() => nav(-1)} style={btn(false, dark)}>← {t('common.back')}</button>
        <strong style={{
          flex: '1 1 140px', minWidth: 0, fontSize: 15,
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>{info?.title || ''}</strong>

        <div className="mrb-reader-tools" style={{
          display: 'flex', alignItems: 'center', gap: 8, maxWidth: '100%', overflowX: 'auto',
        }}>
        <span role="toolbar" aria-label={t('mrb.read.tools')} style={{ display: 'flex', gap: 4, flex: '0 0 auto' }}>
          {tools.map(([k, icon, name]) => (
            <button key={k} onClick={() => { setTool(k); setNote(null); }} title={name} aria-label={name}
              aria-pressed={tool === k}
              style={{ ...btn(tool === k, dark), padding: '6px 10px', minWidth: 36 }}>{icon}</button>
          ))}
        </span>
        {(tool === 'highlight' || tool === 'pen') && (
          <span style={{ display: 'flex', gap: 4, alignItems: 'center', flex: '0 0 auto' }}>
            {(tool === 'highlight' ? HIGHLIGHTS : INKS).map((c) => (
              <button key={c} onClick={() => (tool === 'highlight' ? setHl(c) : setInk(c))}
                aria-label={c} style={{
                  width: 22, height: 22, borderRadius: 99, background: c, cursor: 'pointer',
                  border: (tool === 'highlight' ? hl : ink) === c ? '3px solid ' + (dark ? '#fff' : slate.text) : '2px solid transparent',
                }} />
            ))}
            {tool === 'pen' && PEN_WIDTHS.map((w, i) => (
              <button key={w} onClick={() => setPenW(w)} aria-label={t('mrb.read.thickness', { n: i + 1 })}
                style={{ ...btn(penW === w, dark), padding: '4px 8px' }}>
                <span style={{ display: 'inline-block', width: 14, height: 3 + i * 3, background: 'currentColor', borderRadius: 3 }} />
              </button>
            ))}
          </span>
        )}

        <span style={{ display: 'flex', alignItems: 'center', gap: 4, flex: '0 0 auto' }}>
          <button onClick={toggleBookmark} style={btn(!!bookmark, dark)}
            title={bookmark ? t('mrb.read.unbookmark') : t('mrb.read.bookmark')}
            aria-label={bookmark ? t('mrb.read.unbookmark') : t('mrb.read.bookmark')}>🔖</button>
          <button onClick={() => setDrawer((d) => !d)} style={btn(drawer, dark)}>
            {t('mrb.read.marks')}{marks.length ? ` · ${marks.length}` : ''}
          </button>
          <button onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.15).toFixed(2)))}
            style={btn(false, dark)} aria-label={t('mrb.read.zoomOut')}>−</button>
          <span style={{ fontSize: 12, minWidth: 40, textAlign: 'center' }}>{Math.round(zoom * 100)}%</span>
          <button onClick={() => setZoom((z) => Math.min(2.5, +(z + 0.15).toFixed(2)))}
            style={btn(false, dark)} aria-label={t('mrb.read.zoomIn')}>+</button>
          <button onClick={() => setDark((d) => !d)} style={btn(false, dark)}>{dark ? '☀' : '☾'}</button>
        </span>
        </div>
      </header>

      <main ref={wrapRef} className="mrb-reader" style={{
        flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center',
        padding: '20px 12px 110px', gap: 12, overflowX: 'auto',
      }}>
        {slow && (
          <div role="status" style={{
            fontSize: 13, background: '#FEF3C7', color: '#92400E', borderRadius: 10, padding: '8px 12px',
          }}>{t('mrb.read.slow')}</div>
        )}
        {!meta ? (
          <div style={{ padding: 60, fontSize: 14, color: dark ? '#94A3B8' : slate.dim }}>{t('common.loading')}</div>
        ) : (
          <div style={{
            position: 'relative', width: cssW, height: cssH, flex: '0 0 auto',
            borderRadius: 10, overflow: 'hidden', background: '#fff',
            boxShadow: dark ? '0 8px 30px rgba(0,0,0,.6)' : '0 8px 30px rgba(15,23,42,.14)',
          }}>
            <canvas ref={canvasRef} style={{
              width: cssW, height: cssH, display: 'block',
              opacity: ready ? 1 : 0.35, transition: 'filter .15s, opacity .15s',
              filter: [dark && 'invert(0.9) hue-rotate(180deg)', veiled && 'blur(16px)'].filter(Boolean).join(' ') || 'none',
            }} />
            {ready && (
              <MarksLayer meta={meta} words={words[page]} marks={pageMarks} tool={tool}
                color={tool === 'pen' ? ink : hl} penWidth={penW}
                onCreate={create} onErase={remove}
                onOpenNote={(m) => setNote({ ...m })}
                onNewNote={({ x, y }) => setNote({ client_id: newMarkId(), page_seq: page, kind: 'NOTE', color: '#F59E0B', data: { x, y }, text: '', fresh: true })}
              />
            )}
            {note && note.page_seq === page && (
              <NoteCard note={note} cssW={cssW} cssH={cssH} t={t}
                onChange={(text) => setNote({ ...note, text })}
                onSave={() => {
                  if (note.text.trim()) {
                    const { fresh, ...m } = note; // eslint-disable-line no-unused-vars
                    save(m);
                  }
                  setNote(null);
                }}
                onDelete={note.fresh ? null : () => { remove(note); setNote(null); }}
                onClose={() => setNote(null)} />
            )}
          </div>
        )}
      </main>

      {drawer && (
        <MarksDrawer marks={marks} labelOf={labelOf} t={t} dark={dark}
          onGo={(seq) => { go(seq); setDrawer(false); }} onClose={() => setDrawer(false)} />
      )}

      {meta && (
        <nav style={{
          position: 'fixed', bottom: 16, left: 12, right: 12, width: 'fit-content', marginInline: 'auto',
          display: 'flex', alignItems: 'center', gap: 8, zIndex: 20, flexWrap: 'wrap', justifyContent: 'center',
          background: dark ? 'rgba(15,23,42,.96)' : 'rgba(255,255,255,.96)',
          border: '1px solid ' + (dark ? '#1E293B' : slate.border),
          borderRadius: 999, padding: '8px 12px',
          boxShadow: '0 10px 30px rgba(15,23,42,.18)',
        }}>
          <button onClick={() => go((n) => n - 1)} disabled={page <= 1} style={btn(false, dark)}
            aria-label={t('mrb.read.prev')}>‹</button>
          <form onSubmit={(e) => { e.preventDefault(); const n = parseInt(jump, 10); if (n) go(n); setJump(''); }}
            style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <input value={jump} onChange={(e) => setJump(e.target.value.replace(/\D/g, ''))}
              placeholder={String(page)} aria-label={t('mrb.read.goto')} inputMode="numeric"
              style={{
                width: 46, textAlign: 'center', fontSize: 13, padding: '5px 4px', borderRadius: 8,
                border: '1px solid ' + (dark ? '#334155' : slate.border), background: 'transparent', color: 'inherit',
              }} />
            <span style={{ fontSize: 13, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
              / {total}
              {label && label !== String(page) && (
                <span className="mrb-reader-printed">{' · ' + t('mrb.read.printed', { n: label })}</span>
              )}
            </span>
          </form>
          <button onClick={() => go((n) => n + 1)} disabled={page >= total} style={btn(false, dark)}
            aria-label={t('mrb.read.next')}>›</button>

          {audio.available && (
            <span style={{ display: 'flex', alignItems: 'center', gap: 6, borderLeft: '1px solid ' + (dark ? '#334155' : slate.border), paddingLeft: 8 }}>
              <button onClick={audio.playing ? audio.pause : audio.play}
                disabled={!audio.playing && !audio.hasPage}
                title={audio.hasPage || audio.playing ? '' : t('mrb.read.noAudioHere')}
                style={{ ...btn(true, dark), borderRadius: 99, minWidth: 40 }}
                aria-label={audio.playing ? t('mrb.read.pause') : t('mrb.read.listen')}>
                {audio.playing ? '❚❚' : '▶'}
              </button>
              <select value={audio.rate} onChange={(e) => audio.setRate(Number(e.target.value))}
                aria-label={t('mrb.read.speed')} style={{
                  fontSize: 12, borderRadius: 8, padding: '4px 2px', background: 'transparent', color: 'inherit',
                  border: '1px solid ' + (dark ? '#334155' : slate.border),
                }}>
                {[0.75, 1, 1.25, 1.5].map((r) => <option key={r} value={r}>{r}×</option>)}
              </select>
              {audio.tracks.length > 1 && (
                <select value={audio.trackIdx} onChange={(e) => audio.setTrackIdx(Number(e.target.value))}
                  aria-label={t('mrb.read.narration')} style={{
                    fontSize: 12, borderRadius: 8, padding: '4px 2px', background: 'transparent', color: 'inherit',
                    border: '1px solid ' + (dark ? '#334155' : slate.border),
                  }}>
                  {audio.tracks.map((tr, i) => (
                    <option key={tr.id} value={i}>{tr.language.toUpperCase()}{tr.narrator ? ' · ' + tr.narrator : ''}</option>
                  ))}
                </select>
              )}
              {audio.failed && <span style={{ fontSize: 11, color: '#B91C1C' }}>{t('mrb.read.audioFailed')}</span>}
            </span>
          )}
        </nav>
      )}

      {/* Said out loud rather than hidden: the reader knows their name is on
          the page. A deterrent nobody notices deters nobody. */}
      {info?.watermark && meta && (
        <div className="mrb-reader-wm" style={{
          position: 'fixed', bottom: 16, right: 16, zIndex: 15,
          fontSize: 11, color: dark ? '#64748B' : slate.muted, maxWidth: 220, textAlign: 'right',
        }}>
          {t('mrb.read.watermarked', { name: info.watermark })}
          {waiting > 0 && <div>{t('mrb.read.unsynced', { n: waiting })}</div>}
        </div>
      )}
    </div>
  );
}

function NoteCard({ note, cssW, cssH, t, onChange, onSave, onDelete, onClose }) {
  const w = Math.min(260, cssW - 16);
  const left = Math.min(Math.max(8, note.data.x * cssW - w / 2), cssW - w - 8);
  const top = Math.min(note.data.y * cssH + 16, cssH - 170);
  return (
    <div onPointerDown={(e) => e.stopPropagation()} style={{
      position: 'absolute', left, top: Math.max(8, top), width: w, zIndex: 5,
      background: '#FFFBEB', border: '1px solid #FCD34D', borderRadius: 12, padding: 10,
      boxShadow: '0 10px 30px rgba(15,23,42,.2)', display: 'flex', flexDirection: 'column', gap: 8,
    }}>
      <textarea autoFocus value={note.text} onChange={(e) => onChange(e.target.value)} rows={4} maxLength={2000}
        placeholder={t('mrb.read.notePlaceholder')}
        style={{ resize: 'vertical', fontSize: 14, fontFamily: 'inherit', border: '1px solid #FDE68A', borderRadius: 8, padding: 8, background: '#fff', color: '#0F172A' }} />
      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
        {onDelete && <button onClick={onDelete} style={{ ...btn(false), color: '#B91C1C', marginRight: 'auto' }}>{t('common.delete')}</button>}
        <button onClick={onClose} style={btn(false)}>{t('common.cancel')}</button>
        <button onClick={onSave} style={btn(true)}>{t('common.save')}</button>
      </div>
    </div>
  );
}

function MarksDrawer({ marks, labelOf, t, dark, onGo, onClose }) {
  const kinds = ['BOOKMARK', 'NOTE', 'HIGHLIGHT', 'PEN'];
  const sorted = [...marks].sort((a, b) => a.page_seq - b.page_seq || kinds.indexOf(a.kind) - kinds.indexOf(b.kind));
  const icon = { BOOKMARK: '🔖', NOTE: '🗨', HIGHLIGHT: '▍', PEN: '✎' };
  return (
    <aside style={{
      position: 'fixed', top: 0, right: 0, bottom: 0, width: 'min(340px, 92vw)', zIndex: 30,
      background: dark ? '#0F172A' : '#fff', borderLeft: '1px solid ' + (dark ? '#1E293B' : slate.border),
      boxShadow: '-10px 0 30px rgba(15,23,42,.15)', display: 'flex', flexDirection: 'column',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 16px', borderBottom: '1px solid ' + (dark ? '#1E293B' : slate.border) }}>
        <strong style={{ fontSize: 15 }}>{t('mrb.read.marks')}</strong>
        <button onClick={onClose} style={btn(false, dark)} aria-label={t('common.close')}>✕</button>
      </div>
      <div style={{ overflowY: 'auto', padding: 8 }}>
        {!sorted.length && <p style={{ fontSize: 13, color: slate.dim, padding: 8, lineHeight: 1.5 }}>{t('mrb.read.noMarks')}</p>}
        {sorted.map((m) => (
          <button key={m.client_id} onClick={() => onGo(m.page_seq)} style={{
            display: 'flex', gap: 10, width: '100%', textAlign: 'left', alignItems: 'flex-start',
            background: 'transparent', border: 0, borderRadius: 10, padding: '9px 8px', cursor: 'pointer',
            color: 'inherit', fontFamily: 'inherit',
          }}>
            <span style={{ width: 22, textAlign: 'center', color: m.color || undefined, fontSize: 15 }}>{icon[m.kind]}</span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: 12, fontWeight: 700 }}>
                {t('mrb.read.kind.' + m.kind)} · {t('mrb.read.pageN', { n: labelOf(m.page_seq) || m.page_seq })}
              </span>
              {m.kind === 'NOTE' && (
                <span style={{ display: 'block', fontSize: 13, lineHeight: 1.45, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{m.text}</span>
              )}
            </span>
          </button>
        ))}
      </div>
    </aside>
  );
}

function btn(primary, dark) {
  return {
    background: primary ? brand.primary : (dark ? '#1E293B' : '#fff'),
    color: primary ? '#fff' : (dark ? '#E2E8F0' : slate.text),
    border: primary ? 0 : '1px solid ' + (dark ? '#334155' : slate.border),
    borderRadius: 10, padding: '7px 12px', fontSize: 13, fontWeight: 700,
    cursor: 'pointer', fontFamily: 'inherit',
  };
}
