// Shared visual primitives for myredbookshelf, matching the design handoff.
// Each one is small and dumb: the screens compose them.

import { useTranslation } from '../../i18n/LanguageContext';
import { brand, slate, danger, radius, shadow, font, genreColors, cefrColors, coverColors } from '../theme';

/* ------------------------------------------------------------------ logo */

// The logo is artwork now, not CSS shapes.
//
// It was three coloured bars and the word fat**alli**.com set in Source Serif,
// which stood in until there was a real one. There is: an open book with a bird
// rising out of it, and "Fatalli" in its own two-tone lettering. Both are cut
// from the same drawing by tools/make_brand_assets.py — see
// public/brand/ — so the pieces are the artwork rather than an
// impression of it, and a new logo is one command rather than a rewrite here.
//
// `size` is the rendered HEIGHT in px for both. The mark is landscape, about
// 4:3, so its width follows from that; nothing here should set both.
//
// objectFit is the safety net. `width: auto` is not enough on its own: inside
// a column flex container, which is what a footer brand block usually is, the
// default align-items stretches a child to the container's full width, and an
// image with a fixed height then renders 320px wide and squashed. objectFit
// keeps the artwork's own proportions whatever box it is handed. The caller
// should still set alignSelf so the box is the right size — see Landing's
// footer — but a logo that is merely padded beats one that is stretched.
const art = {
  width: 'auto',
  maxWidth: '100%',
  objectFit: 'contain',
  objectPosition: 'left center',
  display: 'block',
  flexShrink: 0,
};

// The word on its own. No ".com" — the logo does not carry one, and a wordmark
// that disagrees with the logo beside it is worse than a missing domain.
export function Wordmark({ size = 22, light = false }) {
  return (
    <img
      src={light ? '/brand/wordmark-light.webp' : '/brand/wordmark.webp'}
      alt="Fatalli"
      style={{ ...art, height: size }}
    />
  );
}

// The mark on its own. `light` is the version recoloured for the navy staff
// sidebar: the navy half of the artwork goes white and the teal half pale,
// because the drawing as it stands is dark on dark there.
export function LogoMark({ size = 36, light = false }) {
  return (
    <img
      src={light ? '/brand/mark-light.webp' : '/brand/mark.webp'}
      alt=""
      aria-hidden="true"
      style={{ ...art, height: size }}
    />
  );
}

// public/brand/lockup.webp is the two stacked, as the logo is actually drawn.
// Nothing in the app uses it — every place the logo appears is a horizontal
// bar, where a vertical lockup is the wrong shape — but it is the cleanly
// trimmed version to hand to a slide or a letterhead.

/* ----------------------------------------------------------------- chips */

export function CefrBadge({ level, size = 11 }) {
  if (!level) return null;
  const [bg, fg] = cefrColors(level);
  return (
    <span style={{
      background: bg, color: fg, fontSize: size, fontWeight: 800,
      padding: '3px 7px', borderRadius: 6, letterSpacing: '0.04em', whiteSpace: 'nowrap',
    }}>{level}</span>
  );
}

export function GenreChip({ genre, dotOnly = false }) {
  if (!genre) return null;
  const [dot, bg, fg] = genreColors(genre);
  if (dotOnly) {
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: slate.body }}>
        <span style={{ width: 8, height: 8, borderRadius: '50%', background: dot, flexShrink: 0 }} />
        {genre}
      </span>
    );
  }
  return (
    <span style={{
      background: bg, color: fg, fontSize: 11, fontWeight: 700,
      padding: '4px 9px', borderRadius: 999, whiteSpace: 'nowrap',
    }}>{genre}</span>
  );
}

/* ----------------------------------------------------------------- stars */

// Half-star rating: two stacked "★★★★★" layers, the top one clipped to
// rating/5 of the width. Exactly the technique the handoff specifies.
export function Stars({ value = 0, size = 13 }) {
  const pct = Math.max(0, Math.min(5, Number(value) || 0)) / 5 * 100;
  return (
    <span style={{ position: 'relative', display: 'inline-block', lineHeight: 1, fontSize: size, letterSpacing: '1px', flexShrink: 0 }}>
      <span style={{ color: slate.border2 }}>★★★★★</span>
      <span style={{
        position: 'absolute', left: 0, top: 0, width: pct + '%',
        overflow: 'hidden', whiteSpace: 'nowrap', color: brand.primary,
      }}>★★★★★</span>
    </span>
  );
}

// Ratings do not exist until the social layer is built. Saying so is better
// than rendering an empty five stars, which reads as "rated zero".
export function RatingLine({ rating, count, size = 13 }) {
  const { t } = useTranslation();
  if (rating == null) {
    return <span style={{ fontSize: 12, color: slate.muted }}>{t('mrb.noRatingsTitle')}</span>;
  }
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <Stars value={rating} size={size} />
      <span style={{ fontSize: 12, fontWeight: 700, color: slate.strong }}>{Number(rating).toFixed(1)}</span>
      {count ? <span style={{ fontSize: 12, color: slate.muted }}>· {count}</span> : null}
    </span>
  );
}

/* ----------------------------------------------------------------- cover */

// A book cover. Real cover images win; otherwise the typographic placeholder
// from the prototype — a coloured block with the title, author at the foot,
// and a lighter spine down the left edge.
export function BookCover({ title, author, src, width = '100%', ratio = 1.5, radiusPx = 8, fontScale = 1 }) {
  const [bg, fg] = coverColors(title);
  const common = {
    width, aspectRatio: `1 / ${ratio}`, borderRadius: radiusPx,
    boxShadow: `${shadow.cover}, inset 4px 0 0 rgba(255,255,255,.14)`,
    overflow: 'hidden', flexShrink: 0, display: 'block',
  };

  if (src) {
    return <img src={src} alt={title} style={{ ...common, objectFit: 'cover', background: slate.surface }} />;
  }

  return (
    <div style={{
      ...common, background: bg, color: fg, position: 'relative',
      padding: `${14 * fontScale}px ${12 * fontScale}px`,
      display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
    }}>
      <div style={{
        fontFamily: font.display, fontWeight: 700, fontSize: 17 * fontScale,
        lineHeight: 1.18, letterSpacing: '-0.01em',
        display: '-webkit-box', WebkitLineClamp: 4, WebkitBoxOrient: 'vertical', overflow: 'hidden',
      }}>{title}</div>
      {author ? (
        <div style={{
          fontSize: 9 * fontScale, fontWeight: 700, letterSpacing: '0.08em',
          textTransform: 'uppercase', opacity: 0.85,
          display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
        }}>{author}</div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------- availability pill */

// Availability as the design states it: sky when a copy is free, coral when
// every copy is on loan, slate when the library does not hold the book.
export function AvailabilityPill({ heldHere, availableCopies, copies, t }) {
  let bg = slate.surface, fg = slate.body, label = t('mrb.notHeld');
  if (heldHere && availableCopies > 0) {
    bg = brand.tint100; fg = brand.deep;
    label = t('mrb.availableN', { n: availableCopies, total: copies });
  } else if (heldHere) {
    bg = danger.tint; fg = danger.text;
    label = t('mrb.allOnLoan');
  }
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 6, background: bg, color: fg,
      fontSize: 12, fontWeight: 700, padding: '5px 11px', borderRadius: 999, whiteSpace: 'nowrap',
    }}>
      <span style={{ width: 7, height: 7, borderRadius: '50%', background: 'currentColor', opacity: 0.8 }} />
      {label}
    </span>
  );
}

/* --------------------------------------------------------------- buttons */

export function Button({ kind = 'primary', children, style, ...rest }) {
  const kinds = {
    primary: { background: brand.primary, color: '#fff', border: '1px solid ' + brand.primary },
    secondary: { background: '#fff', color: slate.strong, border: '1px solid ' + slate.border },
    soft: { background: brand.tint100, color: brand.deep, border: '1px solid transparent' },
    ghost: { background: 'transparent', color: slate.body, border: '1px solid transparent' },
  };
  return (
    <button
      {...rest}
      style={{
        ...kinds[kind], padding: '9px 14px', borderRadius: radius.button,
        fontSize: 13, fontWeight: 700, cursor: rest.disabled ? 'not-allowed' : 'pointer',
        opacity: rest.disabled ? 0.55 : 1, fontFamily: font.ui,
        // No fixed widths anywhere: AZ and TR labels run 35–50% longer than EN.
        whiteSpace: 'nowrap', ...style,
      }}
    >{children}</button>
  );
}

export function Card({ children, style, padding = 24 }) {
  return (
    <div style={{
      background: '#fff', border: '1px solid ' + slate.border,
      borderRadius: radius.card, boxShadow: shadow.card, padding, ...style,
    }}>{children}</div>
  );
}

export function SectionTitle({ children, sub }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <h2 style={{ fontFamily: font.display, fontSize: 26, fontWeight: 700, margin: 0, letterSpacing: '-0.01em' }}>{children}</h2>
      {sub ? <div style={{ fontSize: 13, color: slate.dim, marginTop: 4 }}>{sub}</div> : null}
    </div>
  );
}

// What a shelf says when there is nothing on it.
//
// Shared because Mənim rəfim and Kitablarım are two screens of mostly empty
// lists for a reader who joined last week, and an empty list that looks
// different on each of them reads as two different products.
export function EmptyCard({ children }) {
  return (
    <div style={{
      border: '1px dashed ' + brand.tint200, background: brand.tint50,
      borderRadius: radius.card, padding: 40, textAlign: 'center',
      fontSize: 14, color: slate.body, lineHeight: 1.6,
    }}>{children}</div>
  );
}

/* ----------------------------------------------------------------- toast */

export function Toast({ message }) {
  if (!message) return null;
  return (
    <div style={{
      position: 'fixed', bottom: 28, left: '50%', transform: 'translateX(-50%)',
      background: slate.text, color: '#fff', padding: '11px 18px', borderRadius: 12,
      fontSize: 13, fontWeight: 600, zIndex: 100, boxShadow: shadow.modal,
    }}>{message}</div>
  );
}
