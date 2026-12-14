// The reader's marks, drawn over one page, and the tools that make them.
//
// Everything here is in fractions of the page, never pixels: x runs 0–1 across
// the page and y 0–1 down it. The SVG's own coordinates are x 0–1 and y
// 0–ratio, so the page keeps its shape and a pen stroke is as thick on a phone
// as on a laptop, relative to the page.
//
// The highlighter snaps to whole words, from the word boxes the server sends
// (it never sends the words). A scanned page has no boxes, and there the
// highlighter draws a plain rectangle instead.

import { useRef, useState } from 'react';

const HIGHLIGHT_ALPHA = 0.34;
const NOTE_R = 0.016;

// The word under a point, or the nearest one on its line, within reason.
function wordAt(words, [x, y]) {
  let best = null;
  let bestD = 0.03 * 0.03;
  for (let i = 0; i < words.length; i += 1) {
    const [wx, wy, ww, wh] = words[i];
    if (x >= wx && x <= wx + ww && y >= wy && y <= wy + wh) return i;
    const dx = x < wx ? wx - x : x > wx + ww ? x - wx - ww : 0;
    const dy = y < wy ? wy - y : y > wy + wh ? y - wy - wh : 0;
    const d = dx * dx + dy * dy * 4; // a line above or below is further than a word beside
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

const r4 = (v) => Math.round(Math.min(1, Math.max(0, v)) * 10000) / 10000;

function Highlight({ boxes, color, ratio, onDown, erasable }) {
  return (
    <g fill={color} opacity={HIGHLIGHT_ALPHA} style={{ mixBlendMode: 'multiply', cursor: erasable ? 'pointer' : undefined }}
      onPointerDown={onDown}>
      {boxes.map(([x, y, w, h], i) => (
        <rect key={i} x={x - 0.002} y={y * ratio} width={w + 0.004} height={h * ratio} rx={0.003} />
      ))}
    </g>
  );
}

function Stroke({ points, color, width, ratio, onDown, erasable }) {
  const pts = [];
  for (let i = 0; i + 1 < points.length; i += 2) pts.push(points[i] + ',' + points[i + 1] * ratio);
  const line = pts.join(' ');
  return (
    <g onPointerDown={onDown} style={{ cursor: erasable ? 'pointer' : undefined }}>
      {erasable && (
        <polyline points={line} stroke="transparent" strokeWidth={Math.max(width, 0.02)} fill="none" pointerEvents="stroke" />
      )}
      <polyline points={line} stroke={color} strokeWidth={width} fill="none"
        strokeLinecap="round" strokeLinejoin="round" pointerEvents={erasable ? 'stroke' : 'none'} />
    </g>
  );
}

export default function MarksLayer({
  meta, words, marks, tool, color, penWidth, onCreate, onErase, onOpenNote, onNewNote,
}) {
  const ratio = meta.height / meta.width;
  const svg = useRef(null);
  const [draft, setDraft] = useState(null);
  const erasable = tool === 'eraser';

  const at = (e) => {
    const r = svg.current.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  };

  const down = (e) => {
    if (tool === 'read' || tool === 'eraser' || e.button > 0) return;
    e.preventDefault();
    const p = at(e);
    if (tool === 'note') { onNewNote({ x: r4(p[0]), y: r4(p[1]) }); return; }
    svg.current.setPointerCapture?.(e.pointerId);
    if (tool === 'highlight') {
      if (words?.length) {
        const i = wordAt(words, p);
        if (i != null) setDraft({ kind: 'words', from: i, to: i });
      } else {
        setDraft({ kind: 'rect', a: p, b: p });
      }
    } else if (tool === 'pen') {
      setDraft({ kind: 'pen', pts: [r4(p[0]), r4(p[1])] });
    }
  };

  const move = (e) => {
    if (!draft) return;
    const p = at(e);
    if (draft.kind === 'words') {
      const i = wordAt(words, p);
      if (i != null && i !== draft.to) setDraft({ ...draft, to: i });
    } else if (draft.kind === 'rect') {
      setDraft({ ...draft, b: p });
    } else if (draft.kind === 'pen') {
      const n = draft.pts.length;
      const dx = p[0] - draft.pts[n - 2];
      const dy = p[1] - draft.pts[n - 1];
      if (dx * dx + dy * dy > 0.0015 * 0.0015) setDraft({ ...draft, pts: [...draft.pts, r4(p[0]), r4(p[1])] });
    }
  };

  const up = () => {
    if (!draft) return;
    if (draft.kind === 'words') {
      const lo = Math.min(draft.from, draft.to);
      const hi = Math.max(draft.from, draft.to);
      const list = [];
      for (let i = lo; i <= hi; i += 1) list.push(i);
      onCreate({ kind: 'HIGHLIGHT', color, data: { words: list } });
    } else if (draft.kind === 'rect') {
      const x = Math.min(draft.a[0], draft.b[0]);
      const y = Math.min(draft.a[1], draft.b[1]);
      const w = Math.abs(draft.a[0] - draft.b[0]);
      const h = Math.abs(draft.a[1] - draft.b[1]);
      if (w > 0.005 && h > 0.003) onCreate({ kind: 'HIGHLIGHT', color, data: { rects: [[r4(x), r4(y), r4(w), r4(h)]] } });
    } else if (draft.kind === 'pen' && draft.pts.length >= 4) {
      onCreate({ kind: 'PEN', color, data: { width: penWidth, strokes: [draft.pts] } });
    }
    setDraft(null);
  };

  const boxesOf = (m) => {
    if (m.data?.words && words) return m.data.words.map((i) => words[i]).filter(Boolean);
    return m.data?.rects || [];
  };
  const eraseOr = (m, other) => (e) => {
    if (erasable) { e.stopPropagation(); onErase(m); } else if (other) { e.stopPropagation(); other(m); }
  };

  let preview = null;
  if (draft?.kind === 'words') {
    const lo = Math.min(draft.from, draft.to);
    const hi = Math.max(draft.from, draft.to);
    preview = <Highlight boxes={words.slice(lo, hi + 1)} color={color} ratio={ratio} />;
  } else if (draft?.kind === 'rect') {
    const x = Math.min(draft.a[0], draft.b[0]);
    const y = Math.min(draft.a[1], draft.b[1]);
    preview = <Highlight boxes={[[x, y, Math.abs(draft.a[0] - draft.b[0]), Math.abs(draft.a[1] - draft.b[1])]]} color={color} ratio={ratio} />;
  } else if (draft?.kind === 'pen') {
    preview = <Stroke points={draft.pts} color={color} width={penWidth} ratio={ratio} />;
  }

  const cursor = { read: 'default', highlight: 'text', pen: 'crosshair', note: 'copy', eraser: 'pointer' }[tool];

  return (
    <svg ref={svg} viewBox={`0 0 1 ${ratio}`}
      style={{
        position: 'absolute', left: 0, top: 0, width: '100%', height: '100%',
        touchAction: tool === 'read' ? 'auto' : 'none', cursor,
      }}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDraft(null)}>
      {marks.filter((m) => m.kind === 'HIGHLIGHT').map((m) => (
        <Highlight key={m.client_id} boxes={boxesOf(m)} color={m.color || '#FACC15'} ratio={ratio}
          erasable={erasable} onDown={erasable ? eraseOr(m) : undefined} />
      ))}
      {marks.filter((m) => m.kind === 'PEN').map((m) => (
        (m.data?.strokes || []).map((s, i) => (
          <Stroke key={m.client_id + i} points={s} color={m.color || '#2563EB'} width={m.data.width || 0.004}
            ratio={ratio} erasable={erasable} onDown={erasable ? eraseOr(m) : undefined} />
        ))
      ))}
      {preview}
      {marks.filter((m) => m.kind === 'NOTE').map((m) => (
        <g key={m.client_id} transform={`translate(${m.data?.x ?? 0.95} ${(m.data?.y ?? 0.05) * ratio})`}
          style={{ cursor: 'pointer' }} onPointerDown={eraseOr(m, onOpenNote)}>
          <circle r={NOTE_R} fill={m.color || '#F59E0B'} stroke="#fff" strokeWidth={0.004} />
          <path d={`M ${-NOTE_R * 0.45} ${-NOTE_R * 0.2} h ${NOTE_R * 0.9} M ${-NOTE_R * 0.45} ${NOTE_R * 0.2} h ${NOTE_R * 0.6}`}
            stroke="#fff" strokeWidth={0.003} strokeLinecap="round" />
        </g>
      ))}
    </svg>
  );
}
