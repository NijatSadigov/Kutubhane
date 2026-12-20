import { coverColors } from './theme';

// The palette and small helpers shared by the two halves of a reader's own
// pages: Mənim rəfim (who they are) and Kitablarım (what they owe).
//
// They were one screen until the design split them, and the palette lived as a
// `const C` at the top of it. Copying that block into the second page would
// have left two lists of the same eighteen colours to keep in step, which is
// the drift the project's one-token-one-place rule exists to prevent.
//
// These are the mrb theme's values, named for how this pair of screens uses
// them. theme.js stays the source: if a colour changes there, change it here.

export const C = {
  ink: '#0F172A', body: '#475569', slate: '#334155', dim: '#64748B', mute: '#94A3B8',
  line: '#E2E8F0', line2: '#CBD5E1', wash: '#F8FAFC', surface: '#F1F5F9',
  tint: '#F1F8F7', sky100: '#DCECEC', sky200: '#AFD4D4',
  deep: '#0E3159', brand: '#397D7D', brandHi: '#2E6565',
  coralBg: '#FFF1EE', coralBorder: '#FFD6CF', coralFg: '#B4232A',
  warnBg: '#FEF3C7', warnBorder: '#FDE68A', warnFg: '#92400E',
  noteBg: '#FFFDF5', noteBorder: '#FDE68A',
};

export const SERIF = "'Source Serif 4', Georgia, serif";

export const CARD_SHADOW = '0 1px 2px rgba(15,23,42,0.04), 0 8px 24px rgba(15,23,42,0.04)';

// A translation with a fallback, for keys that may not be in every language
// yet — t() returns the key itself when it misses, which is not something to
// show a child.
export function tr(t, key, fallback) {
  const out = t(key);
  return out === key ? fallback : out;
}

// How many things on Kitablarım are actually asking the reader to do
// something. It drives the badge in the top bar, so it counts only what a
// child could act on today: a book that is late, and a reservation waiting to
// be collected. A reservation still in the queue is not news.
//
// Both halves need this — the profile shows the same facts as a "Sizi
// gözləyir" strip — so it is here rather than in either page.
export function attentionItems(loans, reservations) {
  const now = Date.now();
  const late = (loans || []).filter(
    (l) => !l.return_date && l.due_date && new Date(l.due_date).getTime() < now,
  );
  const ready = (reservations || []).filter((r) => r.status_code === 'APPROVED');
  return { late, ready, count: late.length + ready.length };
}

// Spine widths vary so a shelf does not read as a comb. Derived from the
// title, so a given book is always the same width — a thickness that changed
// between two loads of the same shelf would be unsettling.
export function thicknessFor(title) {
  let h = 0;
  for (let i = 0; i < (title || '').length; i++) h = (h * 31 + title.charCodeAt(i)) % 997;
  return 26 + (h % 5) * 6; // 26, 32, 38, 44, 50
}

// Turn a shelf row into books. Exported so every caller builds them the same
// way: spine colour from the same hash the flat covers used, so a book keeps
// its colour wherever it is shown.
export function toShelfBooks(items) {
  return (items || []).map((it, i) => ({
    id: String(it.key || it.id || it.work_id || i),
    title: it.title || '—',
    author: it.author || '',
    color: coverColors(it.title || '')[0],
    coverImage: it.cover_url || '',
    thickness: thicknessFor(it.title || ''),
    item: it,
  }));
}
