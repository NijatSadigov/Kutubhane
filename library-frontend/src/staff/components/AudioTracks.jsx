// The audio book, as the librarian makes it: a narration in chapter-sized
// files, and where each page starts in them.
//
// The page timings are tapped in by hand: play the narration, and press "next
// page" (or Space) as the narrator reaches the top of each page. Once through
// the book is enough. It gives pages and not words — a computer voice, or an
// alignment tool, would give words too, and the server already has a place for
// them (AudioMark.Words).

import { useCallback, useEffect, useRef, useState } from 'react';
import api, { API_ORIGIN } from '../../api/axios';
import { ink, shell, radius } from '../theme';
import { Btn, Input } from './StaffShell';

const LANGS = ['az', 'tr', 'en'];

function durationOf(file) {
  return new Promise((resolve, reject) => {
    const a = new Audio();
    a.preload = 'metadata';
    a.onloadedmetadata = () => { URL.revokeObjectURL(a.src); resolve(a.duration); };
    a.onerror = () => { URL.revokeObjectURL(a.src); reject(new Error('audio')); };
    a.src = URL.createObjectURL(file);
  });
}

const clock = (ms) => {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, '0');
  return (h ? h + ':' : '') + mm + ':' + String(s % 60).padStart(2, '0');
};

export default function AudioTracks({ book, pages, t, say }) {
  const [tracks, setTracks] = useState([]);
  const [lang, setLang] = useState('az');
  const [narrator, setNarrator] = useState('');
  const [busy, setBusy] = useState('');
  const [timing, setTiming] = useState(null); // the track being timed

  const load = useCallback(() => (
    api.get(`/ebook/${book.id}/audio`).then((r) => setTracks(r.data?.tracks || [])).catch(() => setTracks([]))
  ), [book.id]);
  useEffect(() => { load(); }, [load]);

  const fail = (e) => say(e.response?.data?.error || t('msg.opFailed'));

  const create = async () => {
    setBusy('create');
    try {
      await api.post(`/ebook/${book.id}/audio`, { language: lang, narrator });
      setNarrator('');
      await load();
    } catch (e) { fail(e); } finally { setBusy(''); }
  };

  const addPart = async (track, file) => {
    if (!file) return;
    setBusy('part' + track.id);
    try {
      const secs = await durationOf(file);
      if (!Number.isFinite(secs) || secs <= 0) throw new Error('length');
      const form = new FormData();
      form.append('file', file);
      form.append('duration_ms', String(Math.round(secs * 1000)));
      await api.post(`/audio/${track.id}/parts`, form);
      await load();
    } catch (e) {
      say(e.response?.data?.error || t('staff.au.badFile'));
    } finally { setBusy(''); }
  };

  const act = async (fn) => {
    try { await fn(); await load(); } catch (e) { fail(e); }
  };

  if (timing) {
    const fresh = tracks.find((x) => x.track.id === timing) || null;
    return fresh ? (
      <Timer entry={fresh} pages={pages} t={t} say={say}
        onDone={() => { setTiming(null); load(); }} />
    ) : null;
  }

  return (
    <div style={{ borderTop: '1px solid ' + shell.border, paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <strong style={{ fontSize: 14 }}>{t('staff.au.title')}</strong>
      <div style={{ fontSize: 12, color: ink.dim, lineHeight: 1.5 }}>{t('staff.au.hint')}</div>

      {tracks.map(({ track, parts, marks }) => (
        <div key={track.id} style={{
          border: '1px solid ' + shell.border, borderRadius: radius.control, padding: 10,
          display: 'flex', flexDirection: 'column', gap: 8,
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: 13, fontWeight: 700 }}>
              {track.language.toUpperCase()} · {track.narrator || t('staff.au.noNarrator')}
            </span>
            <span style={{
              fontSize: 11, fontWeight: 700, borderRadius: 99, padding: '2px 8px',
              background: track.status === 'READY' ? '#DCFCE7' : '#F1F5F9',
              color: track.status === 'READY' ? '#166534' : ink.body,
            }}>{track.status === 'READY' ? t('staff.au.live') : t('staff.au.draft')}</span>
          </div>
          <div style={{ fontSize: 12, color: ink.body }}>
            {t('staff.au.summary', { parts: parts.length, time: clock(track.duration_ms), timed: marks.length, pages: pages.length })}
          </div>
          {parts.length > 0 && (
            <ol style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: ink.body }}>
              {parts.map((p) => (
                <li key={p.seq} style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
                  <span>{p.title} · {clock(p.duration_ms)}</span>
                  <Btn kind="danger" style={{ padding: '2px 8px', fontSize: 11 }}
                    onClick={() => act(() => api.delete(`/audio/${track.id}/parts/${p.seq}`))}>
                    {t('staff.au.removePart')}
                  </Btn>
                </li>
              ))}
            </ol>
          )}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <label style={{ fontSize: 12, fontWeight: 600, color: ink.strong, display: 'flex', flexDirection: 'column', gap: 4 }}>
              {t('staff.au.addPart')}
              <input type="file" accept="audio/*,.mp3,.m4a,.aac,.ogg,.opus,.webm,.wav"
                disabled={!!busy} style={{ fontSize: 12 }}
                onChange={(e) => { addPart(track, e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            {busy === 'part' + track.id && <span style={{ fontSize: 12, color: ink.dim }}>{t('common.loading')}</span>}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Btn kind="secondary" disabled={!parts.length} onClick={() => setTiming(track.id)}>
              {marks.length ? t('staff.au.retime') : t('staff.au.time')}
            </Btn>
            {track.status === 'READY' ? (
              <Btn kind="secondary" onClick={() => act(() => api.put(`/audio/${track.id}`, { status: 'DRAFT' }))}>
                {t('staff.au.unpublish')}
              </Btn>
            ) : (
              <Btn disabled={!parts.length || !marks.length}
                onClick={() => act(() => api.put(`/audio/${track.id}`, { status: 'READY' }))}>
                {t('staff.au.publish')}
              </Btn>
            )}
            <Btn kind="danger" onClick={() => act(() => api.delete(`/audio/${track.id}`))}>
              {t('staff.au.delete')}
            </Btn>
          </div>
        </div>
      ))}

      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <label style={{ fontSize: 12, fontWeight: 600, color: ink.strong, display: 'flex', flexDirection: 'column', gap: 4 }}>
          {t('staff.au.language')}
          <select value={lang} onChange={(e) => setLang(e.target.value)} style={{
            border: '1px solid ' + shell.control, borderRadius: radius.control, padding: '7px 8px', fontSize: 13,
          }}>
            {LANGS.map((l) => <option key={l} value={l}>{l.toUpperCase()}</option>)}
          </select>
        </label>
        <label style={{ fontSize: 12, fontWeight: 600, color: ink.strong, display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 180px' }}>
          {t('staff.au.narrator')}
          <Input value={narrator} onChange={(e) => setNarrator(e.target.value)} />
        </label>
        <Btn kind="secondary" onClick={create} disabled={busy === 'create'}>{t('staff.au.new')}</Btn>
      </div>
    </div>
  );
}

// Timer: play the narration and tap as each page begins.
function Timer({ entry, pages, t, say, onDone }) {
  const { track, parts } = entry;
  const firstOne = Math.max(1, (pages.find((p) => p.label === '1') || pages[0] || { seq: 1 }).seq);
  const [startPage, setStartPage] = useState(String(firstOne));
  const [marks, setMarks] = useState([]);
  const [part, setPart] = useState(0);   // index into parts
  const [playing, setPlaying] = useState(false);
  const [saving, setSaving] = useState(false);
  const audio = useRef(null);
  const partRef = useRef(0);

  const labelOf = (seq) => pages.find((p) => p.seq === seq)?.label || '';
  const nextPage = marks.length
    ? marks[marks.length - 1].page_seq + 1
    : Math.max(1, parseInt(startPage, 10) || 1);
  const done = nextPage > pages.length;

  const tap = useCallback(() => {
    const a = audio.current;
    if (!a || done) return;
    const part_seq = parts[partRef.current].seq;
    const start_ms = Math.round(a.currentTime * 1000);
    setMarks((m) => {
      const last = m[m.length - 1];
      // A page cannot begin before the one ahead of it; the server would
      // refuse the whole list at Save.
      if (last && (last.part_seq > part_seq || (last.part_seq === part_seq && last.start_ms >= start_ms))) return m;
      return [...m, { page_seq: nextPage, part_seq, start_ms }];
    });
  }, [done, nextPage, parts]);

  // Winding the sound back un-times every page that began after the new
  // spot, so the next tap carries on from there and the order holds.
  const onSeeked = () => {
    const a = audio.current;
    if (!a || !parts.length) return;
    const seq = parts[partRef.current].seq;
    const at = Math.round(a.currentTime * 1000);
    setMarks((m) => m.filter((k) => k.part_seq < seq || (k.part_seq === seq && k.start_ms < at)));
  };

  useEffect(() => {
    const onKey = (e) => {
      if (e.code === 'Space' && playing) { e.preventDefault(); tap(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tap, playing]);

  const load = (i, autoplay) => {
    partRef.current = i;
    setPart(i);
    const a = audio.current;
    a.src = API_ORIGIN + parts[i].url;
    if (autoplay) a.play().catch(() => {});
  };

  useEffect(() => {
    if (audio.current && parts.length) load(0, false);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const start = () => {
    const a = audio.current;
    if (!marks.length) {
      // The first page starts where the sound does.
      setMarks([{ page_seq: nextPage, part_seq: parts[partRef.current].seq, start_ms: Math.round(a.currentTime * 1000) }]);
    }
    a.play().catch(() => {});
  };

  const save = async () => {
    setSaving(true);
    try {
      await api.put(`/audio/${track.id}/marks`, marks);
      say(t('staff.au.saved', { n: marks.length }));
      onDone();
    } catch (e) {
      say(e.response?.data?.error || t('msg.opFailed'));
    } finally { setSaving(false); }
  };

  return (
    <div style={{ borderTop: '1px solid ' + shell.border, paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <strong style={{ fontSize: 14 }}>{t('staff.au.timingTitle')}</strong>
      <div style={{ fontSize: 12, color: ink.dim, lineHeight: 1.5 }}>{t('staff.au.timingHint')}</div>
      {!marks.length && (
        <label style={{ fontSize: 12, fontWeight: 600, color: ink.strong, display: 'flex', flexDirection: 'column', gap: 4 }}>
          {t('staff.au.startPage')}
          <Input type="number" min="1" max={pages.length} value={startPage}
            onChange={(e) => setStartPage(e.target.value)} style={{ width: 90 }} />
        </label>
      )}
      <audio ref={audio} controls style={{ width: '100%' }}
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onSeeked={onSeeked}
        onEnded={() => { if (partRef.current + 1 < parts.length) load(partRef.current + 1, true); }} />
      <div style={{ fontSize: 13, color: ink.body }}>
        {t('staff.au.nowPart', { part: parts[part]?.title || '', n: part + 1, of: parts.length })}
      </div>
      <div style={{
        display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap',
        background: '#F8FAFC', borderRadius: radius.control, padding: 10,
      }}>
        {!playing ? (
          <Btn onClick={start}>{marks.length ? t('staff.au.resume') : t('staff.au.play')}</Btn>
        ) : (
          <Btn onClick={tap} disabled={done} style={{ minWidth: 200 }}>
            {done ? t('staff.au.allTimed') : t('staff.au.tap', { page: labelOf(nextPage) || nextPage })}
          </Btn>
        )}
        <Btn kind="secondary" disabled={!marks.length}
          onClick={() => setMarks((m) => m.slice(0, -1))}>{t('staff.au.undo')}</Btn>
        <span style={{ fontSize: 12, color: ink.dim }}>
          {t('staff.au.timedSoFar', { n: marks.length, of: pages.length })}
        </span>
      </div>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <Btn kind="secondary" onClick={onDone}>{t('common.cancel')}</Btn>
        <Btn onClick={save} disabled={!marks.length || saving}>{t('staff.au.saveTimes')}</Btn>
      </div>
    </div>
  );
}
