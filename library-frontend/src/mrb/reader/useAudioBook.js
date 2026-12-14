// The audio book: a narration that turns the pages.
//
// The sound leads and the page follows. Every timed page has a start in one of
// the narration's parts (see models/ebook_pages.go, AudioMark):
//
//   - play on a page: jump to that page's start and play;
//   - while playing: when the sound passes the next page's start, turn to it;
//   - turn the page yourself while it plays: the sound jumps to that page;
//   - the end of a part: the next part carries on.
//
// The links to the sound are signed for this reader and last a few hours, so
// a book left open overnight needs opening again before it plays.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { API_ORIGIN } from '../../api/axios';

export default function useAudioBook({ tracks, page, setPage }) {
  const [trackIdx, setTrackIdx] = useState(0);
  const track = tracks?.[trackIdx] || null;
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [failed, setFailed] = useState(false);
  const audio = useRef(null);
  const partRef = useRef(null);    // the part loaded into the player
  const pageRef = useRef(page);
  const turnedBySound = useRef(false);

  const marksByPage = useMemo(() => new Map((track?.marks || []).map((m) => [m.page_seq, m])), [track]);
  const parts = useMemo(() => new Map((track?.parts || []).map((p) => [p.seq, p])), [track]);

  useEffect(() => {
    const a = new Audio();
    a.preload = 'metadata';
    audio.current = a;
    return () => { a.pause(); a.removeAttribute('src'); a.load(); };
  }, []);

  const loadPart = useCallback((seq) => {
    const a = audio.current;
    const p = parts.get(seq);
    if (!a || !p) return false;
    if (partRef.current !== seq) {
      partRef.current = seq;
      a.src = API_ORIGIN + p.url;
    }
    return true;
  }, [parts]);

  // Jump to where a page starts; play from there if asked.
  const seek = useCallback((pageSeq, andPlay) => {
    const a = audio.current;
    const m = marksByPage.get(pageSeq);
    if (!a || !m || !loadPart(m.part_seq)) return false;
    const go = () => {
      a.currentTime = m.start_ms / 1000;
      if (andPlay) a.play().catch(() => setFailed(true));
    };
    if (a.readyState >= 1) go();
    else a.addEventListener('loadedmetadata', go, { once: true });
    return true;
  }, [marksByPage, loadPart]);

  // The sound moving on: turn the page, or start the next part.
  useEffect(() => {
    const a = audio.current;
    if (!a || !track) return undefined;
    const onTime = () => {
      const ms = a.currentTime * 1000;
      for (const m of track.marks) {
        if (m.part_seq === partRef.current && ms >= m.start_ms && ms < m.end_ms) {
          if (m.page_seq !== pageRef.current) {
            turnedBySound.current = true;
            pageRef.current = m.page_seq;
            setPage(m.page_seq);
          }
          return;
        }
      }
    };
    const onEnded = () => {
      const next = (partRef.current || 0) + 1;
      if (parts.has(next) && loadPart(next)) {
        a.currentTime = 0;
        a.play().catch(() => setFailed(true));
      } else {
        setPlaying(false);
      }
    };
    const onPlay = () => { setPlaying(true); setFailed(false); };
    const onPause = () => setPlaying(false);
    const onError = () => { setPlaying(false); setFailed(true); };
    a.addEventListener('timeupdate', onTime);
    a.addEventListener('ended', onEnded);
    a.addEventListener('play', onPlay);
    a.addEventListener('pause', onPause);
    a.addEventListener('error', onError);
    return () => {
      a.removeEventListener('timeupdate', onTime);
      a.removeEventListener('ended', onEnded);
      a.removeEventListener('play', onPlay);
      a.removeEventListener('pause', onPause);
      a.removeEventListener('error', onError);
    };
  }, [track, parts, loadPart, setPage]);

  // The reader turning the page while it plays: the sound follows.
  useEffect(() => {
    if (turnedBySound.current) {
      turnedBySound.current = false;
      return;
    }
    pageRef.current = page;
    const a = audio.current;
    if (a && !a.paused && !seek(page, true)) a.pause();
  }, [page, seek]);

  useEffect(() => { if (audio.current) audio.current.playbackRate = rate; }, [rate]);

  // Another narration: stop, and start again from the page.
  useEffect(() => {
    const a = audio.current;
    if (a) a.pause();
    partRef.current = null;
  }, [trackIdx]);

  const play = useCallback(() => {
    const a = audio.current;
    const m = marksByPage.get(pageRef.current);
    if (!a || !m) return;
    // Paused part-way through this page: carry on from there.
    const ms = a.currentTime * 1000;
    if (partRef.current === m.part_seq && ms >= m.start_ms && ms < m.end_ms) {
      a.play().catch(() => setFailed(true));
    } else {
      seek(pageRef.current, true);
    }
  }, [marksByPage, seek]);

  const pause = useCallback(() => audio.current?.pause(), []);

  return {
    available: !!track,
    hasPage: marksByPage.has(page),
    playing, play, pause, rate, setRate, failed,
    tracks: tracks || [], trackIdx, setTrackIdx,
  };
}
