// A shelf of books you pull out, rather than a row of flat cards.
//
// Ported from a component written for shadcn + Tailwind + TypeScript +
// motion/react, none of which this app has. The illusion is the part worth
// keeping and it is pure CSS: each book is its own 3D scene, the spine faces
// the reader, and the cover runs back into the shelf at a right angle. Open
// one and it pulls toward the viewer, then turns its cover round a beat
// later; close it and the move plays in reverse. Everything else here is
// this codebase's own idiom — inline styles, the mrb palette, real covers
// from the catalogue.
//
// motion/react was left out deliberately. It is ~50KB gzipped on a bundle
// already over 500KB, carried by children opening this on a phone, and every
// move below is a transform with a transition on it. The one thing it would
// have bought — shading tied to the live rotation angle so an interrupted
// turn stays in step — is approximated by running the shade on the same
// curve and duration as the turn.
//
// The Web Audio half of the original (friction noise as a book slides, a
// woody tock as it seats) is not here either. It is a few hundred lines and
// a separate decision; this is about how the shelf looks.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { coverColors } from '../theme';
import { assetUrl } from '../../api/axios';

const DEFAULT_THICKNESS = 34;
const PERSPECTIVE = 1600;
// How far the open book comes toward the viewer, past the spines.
const PULL_DEPTH = 40;
// Hover: a finger hooks the top of the spine, lifts it and tips it out.
const HOVER_LIFT = 8;
const HOVER_DEPTH = 10;
const HOVER_TIP = 5;
// Shade on a face turned side-on to the viewer.
const SIDE_SHADE = 0.5;
// Books rest against the left end, the way they do on a shelf somebody is
// still filling. Centred, two books float in the middle of a wide panel and
// read as a mistake; stacked from one end, the gap reads as room to grow.
const SHELF_PAD = 26;
// The board the books stand on. Its top edge is their baseline.
const BOARD_H = 9;
// Clear air above and below the books, inside the shelf's own frame.
const FRAME_PAD = 22;
// Three books on a wide board still read as a shelf somebody emptied. The
// rest of the run gets the outline of the books that are not there yet, so
// the gap says "room for more" rather than "something is missing".
//
// A bookend was the other idea, and it looked like a stray dark stick: it
// stops the row without filling it, which is the half of the problem that
// was not the problem.
const GHOST_GAP = 9;
const GHOST_WIDTHS = [31, 38, 27, 43, 33, 29, 40, 35];
const GHOST_HEIGHTS = [0.94, 0.87, 0.97, 0.9, 0.84, 0.95, 0.89];

// A drag starts after this many px sideways, so a tap stays a tap.
const DRAG_SLOP = 6;
// How far a released drag keeps gliding: velocity (px/s) times this.
const FLING = 0.22;
// Past either end, the row follows the finger at this fraction.
const RUBBER = 0.3;

// A book turning in 3D reads as a physical object, so it gets a little more
// time than a UI transition. The pull leads and the turn follows by LAG, so
// the book comes off the shelf before it swings round.
const EASE_OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';
const PULL_MS = 420;
const TURN_MS = 500;
const LAG_MS = 80;

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

function readableText(hex) {
  const m = String(hex).trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return '#FAFAF9';
  const full = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.55 ? '#1C1917' : '#FAFAF9';
}

// Where each book sits along the shelf. The open one takes a cover's width
// instead of a spine's, and its neighbours step aside by openGap.
function layout(books, openIndex, cover, gap, openGap) {
  const slots = [];
  let x = 0;
  books.forEach((b, i) => {
    const isOpen = i === openIndex;
    if (i > 0) x += isOpen || i - 1 === openIndex ? openGap : gap;
    slots.push(x);
    x += isOpen ? cover : (b.thickness || DEFAULT_THICKNESS);
  });
  return { slots, width: x };
}

export default function Bookshelf({
  books,
  value,
  onValueChange,
  height = 210,
  coverRatio = 0.68,
  gap = 3,
  openGap = 16,
  label,
  emptyNote,
}) {
  const reduce = usePrefersReducedMotion();
  const canHover = useHoverCapable();

  const [uncontrolled, setUncontrolled] = useState(null);
  const openId = value !== undefined ? value : uncontrolled;
  const openIndex = books.findIndex((b) => b.id === openId);

  // The book that just closed keeps painting above its neighbours until it is
  // back on the shelf, so it never slips under them mid-turn.
  const [closingId, setClosingId] = useState(null);
  const setOpen = useCallback((id) => {
    if (id === openId) return;
    setClosingId(openId);
    if (value === undefined) setUncontrolled(id);
    onValueChange?.(id);
  }, [openId, value, onValueChange]);

  useEffect(() => {
    if (closingId === null) return;
    const h = setTimeout(() => setClosingId(null), PULL_MS + TURN_MS);
    return () => clearTimeout(h);
  }, [closingId]);

  const cover = Math.round(height * coverRatio);
  const closed = layout(books, -1, cover, gap, openGap);
  const shelf = layout(books, openIndex, cover, gap, openGap);

  // How much room the row has. A row longer than that is swiped, never
  // shrunk: scaling each shelf to its own contents made a reader's four
  // shelves disagree with one another, five books coming out full size and
  // fifteen coming out small in cards of exactly the same width. A book is
  // the same size on every shelf now, and a long shelf runs off the edge
  // the way a long shelf does.
  const frameRef = useRef(null);
  const [frameWidth, setFrameWidth] = useState(0);
  useLayoutEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    setFrameWidth(el.clientWidth);
    const ro = new ResizeObserver(([e]) => setFrameWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const visible = frameWidth || shelf.width;
  const run = visible - 2 * SHELF_PAD;
  // Static per width, so the edge fade does not pop in and out as books open.
  const canOverflow = frameWidth > 0 && closed.width > run;
  const overflowing = frameWidth > 0 && shelf.width > run;

  // Books start at the left end and stay there. Opening one near the far
  // end of a long row slides the row along to bring it into view.
  const start = -visible / 2 + SHELF_PAD;
  let rowX = start;
  if (overflowing && openIndex >= 0) {
    const centre = shelf.slots[openIndex] + cover / 2;
    rowX = clamp(-centre, visible / 2 - SHELF_PAD - shelf.width, start);
  }
  // Does the row leave bare board beside it? Drives the empty slots.
  const roomToSpare = !canOverflow
    && closed.width + GHOST_GAP + GHOST_WIDTHS[0] < run;

  // Outlines for the books that are not there yet, filling the bare run to
  // the right. Sized off the closed row so opening one does not add or drop
  // a slot under the reader's hand.
  const ghosts = [];
  if (roomToSpare) {
      let free = run - closed.width - GHOST_GAP;
    let x = 0;
    // The two lists are different lengths on purpose: cycled together they
    // take 24 slots to repeat, so a long run never shows an obvious pattern.
    for (let i = 0; i < 40; i++) {
      const w = GHOST_WIDTHS[i % GHOST_WIDTHS.length];
      if (free <= w) break;
      ghosts.push({
        key: i, x, w,
        h: Math.round(height * GHOST_HEIGHTS[i % GHOST_HEIGHTS.length]),
      });
      x += w + gap;
      free -= w + gap;
    }
  }

  // Swipe, drag or scroll sideways to reach books past the edge. This used
  // to need a book to be open before it would move, so a shelf of fifty
  // closed books was a wall you could not get past.
  const [pan, setPan] = useState(0);
  const panRef = useRef(0);
  const [panning, setPanning] = useState(false);
  const panMin = overflowing ? visible / 2 - SHELF_PAD - shelf.width - rowX : 0;
  const panMax = overflowing ? start - rowX : 0;
  const range = useRef({ min: panMin, max: panMax });
  range.current = { min: panMin, max: panMax };

  const movePan = useCallback((v) => { panRef.current = v; setPan(v); }, []);
  useEffect(() => {
    // Re-centre on every open, close or switch; the row's own move runs on
    // the same timing, so the two read as one.
    void openId;
    if (panRef.current !== 0) movePan(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId]);

  const drag = useRef(null);
  const swallowClick = useRef(false);

  const onPointerDown = (e) => {
    swallowClick.current = false;
    if (!overflowing) return;
    drag.current = {
      id: e.pointerId, x: e.clientX, y: e.clientY, pan: panRef.current,
      dragging: false, lastX: e.clientX, lastT: performance.now(), vx: 0,
    };
  };

  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    if (!d.dragging) {
      if (Math.abs(dx) < DRAG_SLOP || Math.abs(dx) < Math.abs(e.clientY - d.y)) return;
      d.dragging = true;
      setPanning(true);
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    }
    const { min, max } = range.current;
    const raw = d.pan + dx;
    // Past either end the row still follows, but reluctantly.
    const over = raw > max ? raw - max : raw < min ? raw - min : 0;
    movePan(raw - over + over * RUBBER);
    const now = performance.now();
    const dt = now - d.lastT;
    if (dt > 0) d.vx = ((e.clientX - d.lastX) / dt) * 1000;
    d.lastX = e.clientX;
    d.lastT = now;
  };

  const onPointerUp = (e) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (!d.dragging) return;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch { /* capture already dropped */ }
    // A swipe that ends on a book must not open it.
    swallowClick.current = true;
    setPanning(false);
    const { min, max } = range.current;
    movePan(clamp(panRef.current + d.vx * FLING, min, max));
  };

  const onWheel = (e) => {
    if (!overflowing || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    const { min, max } = range.current;
    movePan(clamp(panRef.current - e.deltaX, min, max));
  };

  const buttons = useRef([]);
  const onKeyDown = (e) => {
    const i = buttons.current.indexOf(e.target);
    if (i < 0) return;
    let next = i;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = i + 1;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = i - 1;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = books.length - 1;
    else if (e.key === 'Escape' && openId !== null) { e.preventDefault(); setOpen(null); return; }
    else return;
    e.preventDefault();
    next = clamp(next, 0, books.length - 1);
    buttons.current[next]?.focus();
    // Browsing with a book open keeps one open, like pulling out the next.
    if (openId !== null) setOpen(books[next].id);
  };

  const [hoverId, setHoverId] = useState(null);

  if (books.length === 0) {
    return emptyNote ?? null;
  }

  // Neighbours make room as the open book turns, so they share its lag.
  const slideDelay = openIndex >= 0 ? LAG_MS : 0;

  return (
    <div
      ref={frameRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onWheel={onWheel}
      onClickCapture={(e) => {
        if (!swallowClick.current) return;
        swallowClick.current = false;
        e.preventDefault();
        e.stopPropagation();
      }}
      style={{
        position: 'relative', width: '100%', touchAction: 'pan-y',
        // Both, and they are not the same job: clipPath stops the paint,
        // overflow stops the layout. An empty slot past the right edge is
        // invisible either way, but without the second it still widens the
        // document, and on a phone that is a page that scrolls sideways.
        clipPath: 'inset(0)', overflow: 'hidden',
        userSelect: 'none', WebkitTouchCallout: 'none',
        // Books cut by the edge fade out, so the row reads as continuing.
        ...(canOverflow ? {
          maskImage: 'linear-gradient(90deg,transparent,#000 28px,#000 calc(100% - 28px),transparent)',
          WebkitMaskImage: 'linear-gradient(90deg,transparent,#000 28px,#000 calc(100% - 28px),transparent)',
        } : null),
        // Room above and below for the open book and its shadow.
        // Room above for a hovered book's lift and below for the shadow
        // the open one casts. It was 64, which on a half-width card was a
        // band of white as tall as the heading above it.
        height: height + FRAME_PAD * 2,
      }}
    >
      {/* The shelf the books stand on. Painted before them, so a book that
          comes forward and the shadow it casts both fall across it.

          The baseline sits FRAME_PAD above the floor of the frame: the
          row is centred vertically in a frame that much taller. */}
      <div aria-hidden="true" style={{
        position: 'absolute', left: 0, right: 0,
        bottom: FRAME_PAD - BOARD_H, height: BOARD_H,
        borderRadius: '1px 1px 4px 4px',
        background: 'linear-gradient(#CBB894 0 2px,#BBA178 2px,#A98D62)',
        boxShadow: '0 7px 16px -6px rgba(15,23,42,0.28)',
      }} />

      <div style={{
        position: 'absolute', top: '50%', left: '50%', width: 0, height,
        marginTop: -height / 2,
      }}>
        {/* Flat on purpose: each book is its own 3D scene, painted in
            z-index order, so an open book always sits in front of its
            neighbours. The vanishing point is the centre of the frame. */}
        <ul
          aria-label={label}
          onKeyDown={onKeyDown}
          style={{
            position: 'absolute', top: 0, left: 0, margin: 0, padding: 0,
            width: 0, height, listStyle: 'none',
            perspective: PERSPECTIVE, perspectiveOrigin: '0 50%',
          }}
        >
          {books.map((b, i) => (
            <Book
              key={b.id}
              book={b}
              x={rowX + shelf.slots[i] + pan}
              slideDelay={slideDelay}
              instantSlide={panning}
              open={i === openIndex}
              closing={b.id === closingId}
              hovered={canHover && hoverId === b.id && i !== openIndex}
              reduce={reduce}
              height={height}
              cover={cover}
              buttonRef={(el) => { buttons.current[i] = el; }}
              onToggle={() => setOpen(i === openIndex ? null : b.id)}
              onHover={(over) => setHoverId((id) => (over ? b.id : id === b.id ? null : id))}
            />
          ))}
        </ul>

        {/* Counted from the closed row so the number never changes as a
            book opens — they only slide aside, the way the real ones do. */}
        {ghosts.map((g) => (
          <span key={g.key} aria-hidden="true" style={{
            position: 'absolute', bottom: 0, height: g.h, width: g.w,
            left: rowX + shelf.width + pan + GHOST_GAP + g.x,
            borderRadius: '2px 2px 1px 1px',
            border: '1px dashed rgba(15,23,42,0.13)',
            background: 'rgba(15,23,42,0.025)',
            pointerEvents: 'none',
            transition: panning || reduce
              ? 'none'
              : `transform ${TURN_MS}ms ${EASE_OUT} ${slideDelay}ms`,
          }} />
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ book */

function Book({
  book, x, slideDelay, instantSlide, open, closing, hovered,
  reduce, height, cover, buttonRef, onToggle, onHover,
}) {
  const thickness = book.thickness || DEFAULT_THICKNESS;
  const colour = book.color || coverColors(book.title || '')[0];
  const text = book.textColor || readableText(colour);
  const turned = open && !reduce;
  const lifted = hovered && !reduce;
  // Offset that keeps the turned cover inside its slot and level with the
  // spines: the box turns around its middle, then shifts by this much.
  const turn = (cover - thickness) / 2;

  // Paint order follows the turn. A book more than half round is in front of
  // its neighbours; side-on again, its cover runs back into the shelf and
  // must stay behind the next spine instead of painting across it.
  const zIndex = open ? 3 : closing ? 2 : 1;

  const ease = (ms, delay = 0) =>
    reduce ? 'none' : `transform ${ms}ms ${EASE_OUT} ${delay}ms`;

  return (
    <li style={{
      position: 'absolute', top: 0, left: 0, width: thickness, height, zIndex,
      transformStyle: 'preserve-3d',
      transform: `translateX(${x}px)`,
      transition: instantSlide || reduce
        ? 'none'
        : `transform ${TURN_MS}ms ${EASE_OUT} ${slideDelay}ms`,
    }}>
      {/* The book is picture only. A browser hit-tests a 3D-turned cover
          only inside its parent's box, which is the spine's, so the open
          cover would ignore most clicks. A flat button over the book's
          footprint takes the input instead. */}
      <span aria-hidden="true" style={{
        position: 'absolute', inset: 0, display: 'block', transformStyle: 'preserve-3d',
        pointerEvents: 'none',
      }}>
        {/* Pull: off the shelf toward the viewer, or a lift and tip on hover. */}
        <span style={{
          position: 'absolute', top: 0, left: 0, display: 'block',
          width: thickness, height, transformStyle: 'preserve-3d',
          // Tips on the front-bottom edge, like a book hooked by its top.
          transformOrigin: '50% 100% 0',
          transform: turned
            ? `translateZ(${PULL_DEPTH}px)`
            : lifted
              ? `translateY(${-HOVER_LIFT}px) translateZ(${HOVER_DEPTH}px) rotateX(${-HOVER_TIP}deg)`
              : 'none',
          transition: ease(PULL_MS, closing && !open ? LAG_MS : 0),
        }}>
          <Shadow open={open} cover={cover} height={height} reduce={reduce} />
          {/* Turn: spine to cover, around the middle of the book. */}
          <span style={{
            position: 'absolute', top: 0, left: 0, display: 'block',
            width: thickness, height, transformStyle: 'preserve-3d',
            transformOrigin: `${thickness / 2}px 50% ${-cover / 2}px`,
            transform: turned
              ? `translateX(${turn}px) translateZ(${turn}px) rotateY(-90deg)`
              : 'none',
            transition: ease(TURN_MS, open ? LAG_MS : 0),
          }}>
            <Spine
              book={book} colour={colour} text={text} thickness={thickness}
              height={height} hidden={open && reduce} shaded={turned && !reduce}
            />
            <Cover
              book={book} colour={colour} text={text} thickness={thickness}
              width={cover} height={height} reduce={reduce} open={open}
              shaded={!turned && !reduce}
            />
          </span>
        </span>
      </span>

      <button
        ref={buttonRef}
        type="button"
        aria-label={book.author ? `${book.title} — ${book.author}` : book.title}
        aria-pressed={open}
        onClick={onToggle}
        onPointerEnter={(e) => { if (e.pointerType === 'mouse') onHover(true); }}
        onPointerLeave={() => onHover(false)}
        style={{
          position: 'absolute', top: 0, left: 0, width: open ? cover : thickness,
          height, border: 0, background: 'transparent', padding: 0, cursor: 'pointer',
        }}
      />
    </li>
  );
}

// A soft pool under the open book that spreads as it comes off the shelf. It
// sits where the turned cover lands, and paints first so the book covers its
// top edge.
function Shadow({ open, cover, height, reduce }) {
  return (
    <span style={{
      position: 'absolute', left: 0, top: height - 12, display: 'block',
      width: cover, height: 28, pointerEvents: 'none',
      background: 'radial-gradient(closest-side,rgba(0,0,0,0.42),rgba(0,0,0,0))',
      // A hair behind the cover's plane, so the two never fight for depth.
      transform: `translateZ(-2px) scaleX(${open || reduce ? 1 : 0.6})`,
      opacity: open ? 1 : 0,
      transition: reduce ? 'none' : `opacity ${PULL_MS}ms ${EASE_OUT}, transform ${PULL_MS}ms ${EASE_OUT}`,
    }} />
  );
}

// Each face darkens as it turns side-on to the viewer and lights up as it
// comes round. Run on the turn's own curve and duration so the two stay
// together.
//
// Which face that is depends on the book: closed, you are looking at the
// spine and the cover is edge-on; open, they have swapped. Shading both on
// the same flag put half a stop of black over every spine on the shelf,
// which is why the books looked muddier than the design they came from.
function Shade({ on }) {
  return (
    <span style={{
      position: 'absolute', inset: 0, background: '#000', pointerEvents: 'none',
      opacity: on ? SIDE_SHADE : 0,
      transition: `opacity ${TURN_MS}ms ${EASE_OUT}`,
    }} />
  );
}

function Spine({ book, colour, text, thickness, height, hidden, shaded }) {
  return (
    <span style={{
      position: 'absolute', top: 0, left: 0, width: thickness, height,
      display: 'flex', flexDirection: 'column', alignItems: 'center',
      overflow: 'hidden', borderRadius: 2, padding: '12px 0',
      backfaceVisibility: 'hidden', background: colour, color: text,
      opacity: hidden ? 0 : 1, transition: 'opacity 200ms ' + EASE_OUT,
    }}>
      {/* Rounded cloth: a dark rim on each edge and a soft highlight. */}
      <span style={{
        position: 'absolute', inset: 0, pointerEvents: 'none',
        background: 'linear-gradient(90deg,rgba(0,0,0,0.28),rgba(255,255,255,0.14) 28%,rgba(255,255,255,0) 55%,rgba(0,0,0,0.22))',
      }} />
      <span style={{ position: 'absolute', left: 0, right: 0, top: 8, height: 1, background: 'currentColor', opacity: 0.3 }} />
      <span style={{ position: 'absolute', left: 0, right: 0, bottom: 8, height: 1, background: 'currentColor', opacity: 0.3 }} />
      {book.author ? (
        <span style={{
          position: 'relative', maxHeight: '30%', minHeight: 0, overflow: 'hidden',
          textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 10,
          textTransform: 'uppercase', letterSpacing: '0.14em', opacity: 0.75,
          writingMode: 'vertical-rl',
        }}>{book.author}</span>
      ) : null}
      <span style={{
        position: 'relative', marginTop: 12, minHeight: 0, flex: 1, overflow: 'hidden',
        textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        fontFamily: "'Source Serif 4', Georgia, serif", fontSize: 13, lineHeight: 1,
        writingMode: 'vertical-rl',
      }}>{book.title}</span>
      <Shade on={shaded} />
    </span>
  );
}

function Cover({ book, colour, text, thickness, width, height, reduce, open, shaded }) {
  // Closed, the cover runs back from the spine's right edge into the shelf.
  // With reduced motion the book never turns: the cover lies flat and fades
  // in over the spine instead.
  const flat = reduce;
  const src = book.coverImage ? assetUrl(book.coverImage) : '';
  return (
    <span style={{
      position: 'absolute', top: 0, left: 0, width, height,
      display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
      overflow: 'hidden', borderRadius: '2px 3px 3px 2px', padding: 16,
      textAlign: 'left', backfaceVisibility: 'hidden',
      background: colour, color: text, transformOrigin: '0 50%',
      transform: flat ? 'none' : `translateX(${thickness}px) rotateY(90deg)`,
      opacity: flat && !open ? 0 : 1, transition: 'opacity 200ms ' + EASE_OUT,
    }}>
      {src ? (
        <img
          src={src} alt="" draggable={false}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
        />
      ) : (
        <>
          <span style={{
            position: 'relative', fontFamily: "'Source Serif 4', Georgia, serif",
            fontSize: 18, lineHeight: 1.2, display: '-webkit-box',
            WebkitLineClamp: 4, WebkitBoxOrient: 'vertical', overflow: 'hidden',
          }}>{book.title}</span>
          {book.author ? (
            <span style={{
              position: 'relative', fontSize: 10, textTransform: 'uppercase',
              letterSpacing: '0.14em', opacity: 0.75,
            }}>{book.author}</span>
          ) : null}
        </>
      )}
      {/* Hinge: the board folds into the spine a few px in from the edge. */}
      <span style={{
        position: 'absolute', inset: 0, pointerEvents: 'none',
        background: 'linear-gradient(90deg,rgba(0,0,0,0.35),rgba(255,255,255,0.1) 3%,rgba(0,0,0,0.12) 5%,rgba(0,0,0,0) 9%)',
      }} />
      <Shade on={shaded} />
      {/* The face at a closed book's right is not its cover: it is the edges
          of the pages. Leaving the artwork there put a pale slab beside every
          last-on-the-shelf book, which is the cover seen almost edge-on and
          reads as a sheet of card leaning against it. Paints above the shade
          because page edges catch the light rather than hide from it. */}
      {!flat && (
        <span aria-hidden="true" style={{
          position: 'absolute', inset: 0, pointerEvents: 'none',
          background: 'repeating-linear-gradient(90deg,#F7F2E7 0 2px,#DED4C0 2px 3px)',
          boxShadow: 'inset 7px 0 12px -7px rgba(0,0,0,0.5), inset -5px 0 9px -6px rgba(0,0,0,0.35)',
          opacity: open ? 0 : 1,
          transition: `opacity ${TURN_MS}ms ${EASE_OUT}`,
        }} />
      )}
    </span>
  );
}

/* ----------------------------------------------------------------- hooks */

// True only where there is a real hover. A touch device fires a phantom
// :hover on tap that sticks until you tap elsewhere, which would leave a
// book lifted off the shelf with nothing holding it.
function useHoverCapable() {
  const [can, setCan] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)');
    const update = () => setCan(mq.matches);
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, []);
  return can;
}

function usePrefersReducedMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduce(mq.matches);
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, []);
  return reduce;
}
