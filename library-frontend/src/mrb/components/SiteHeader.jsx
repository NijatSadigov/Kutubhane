// The site header, from the prototype's `isApp` block (line 23).
//
// The design uses **one** header for signed-in and logged-out visitors: same
// logo, same nav, same search with its quick filters. Only the tail differs —
// a streak pill and avatar for a member, "Log in / Join" for a guest. The
// landing page used to carry a second, search-less header of its own, which is
// why the guest view did not match the prototype.

import { useEffect, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import axios from 'axios';
import api, { API_ORIGIN, assetUrl } from '../../api/axios';
import { useTranslation } from '../../i18n/LanguageContext';
import { brand, slate, font, layout, shadow } from '../theme';
import { LogoMark, Wordmark, BookCover } from './primitives';

// Guests must not send the auth interceptor's Authorization header.
const pub = axios.create({ baseURL: API_ORIGIN + '/api' });

const QUICK_FILTERS = ['title', 'author', 'genre', 'cefr'];

// The member nav is the app; the guest nav is the design's public one. Both
// end at the same places — a guest may browse the catalogue and read reviews.
const MEMBER_NAV = [
  { key: 'discover', path: '/app', labelKey: 'mrb.nav.discover' },
  { key: 'catalogue', path: '/app/catalogue', labelKey: 'mrb.nav.catalogue' },
  { key: 'challenges', path: '/app/challenges', labelKey: 'mrb.nav.challenges' },
  { key: 'shelf', path: '/app/shelf', labelKey: 'mrb.nav.shelf' },
  // The workspace half of a reader's own pages: what is out, reserved,
  // requested, and the diary.
  //
  // The design puts a count on this item, and it should have one — but the
  // header fetches nothing today, and two requests per page render to learn
  // that nothing is overdue is the wrong trade. Until one endpoint can answer
  // it, the count lives where the data already is: the amber strip on the
  // profile, and the tab on the page itself.
  { key: 'books', path: '/app/books', labelKey: 'mrb.nav.books' },
];

export default function SiteHeader({ guest = false, tail = null, schoolPill = null, onNavigateHome }) {
  const { t, lang, setLang } = useTranslation();
  const nav = useNavigate();
  const loc = useLocation();

  const [q, setQ] = useState('');
  const [field, setField] = useState('title');
  const [hits, setHits] = useState([]);
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);

  useEffect(() => {
    const onDown = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  // Typing shows up to 6 matches. Debounced so a fast typist does not fire a
  // request per keystroke.
  useEffect(() => {
    const term = q.trim();
    const id = setTimeout(async () => {
      if (term.length < 2) { setHits([]); setOpen(false); return; }
      try {
        const res = guest
          ? await pub.get('/public/catalog', { params: { q: term } })
          : await api.get('/catalog/browse', { params: { scope: 'library', q: term } });
        setHits((res.data.items || []).slice(0, 6));
        setOpen(true);
      } catch { setHits([]); }
    }, 220);
    return () => clearTimeout(id);
  }, [q, guest]);

  const catalogue = guest ? '/catalogue' : '/app/catalogue';
  const bookPath = (id) => (guest ? `/book/${id}` : `/app/book/${id}`);

  const goSearch = () => {
    setOpen(false);
    nav(`${catalogue}?q=${encodeURIComponent(q)}&field=${field}`);
  };

  const toSection = (id) => () => {
    if (loc.pathname !== '/') { nav('/'); setTimeout(() => scrollTo(id), 80); return; }
    scrollTo(id);
  };
  const scrollTo = (id) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });

  const guestNav = [
    { key: 'explore', labelKey: 'mrb.land.nav.explore', onClick: () => nav(catalogue) },
    { key: 'challenges', labelKey: 'mrb.nav.challenges', onClick: toSection('open-challenge') },
    { key: 'clubs', labelKey: 'mrb.land.nav.clubs', onClick: toSection('reading-together') },
    { key: 'places', labelKey: 'mrb.land.nav.places', onClick: toSection('places') },
    { key: 'schools', labelKey: 'mrb.land.nav.forSchools', onClick: toSection('for-schools') },
  ];

  // Below 860px the nav scrolls sideways rather than wrapping (responsive.css),
  // and with five destinations roughly a third of it is off-screen on a phone.
  // Starting that scroller at nought means a reader standing on Kitablarım
  // cannot see which page they are on. So the current one is scrolled into
  // view — the ordinary behaviour of a scrolling tab bar, and the thing that
  // makes the fifth item discoverable at all until the mobile header gets the
  // menu button and badged shortcut the design gives it.
  const navRef = useRef(null);
  const activeNavRef = useRef(null);

  const activeKey = loc.pathname === '/app' ? 'discover'
    : MEMBER_NAV.find((n) => n.path !== '/app' && loc.pathname.startsWith(n.path))?.key
    || (loc.pathname.startsWith('/app/book') ? 'catalogue' : '');

  useEffect(() => {
    let cancelled = false;
    const bring = () => {
      const nav = navRef.current;
      const el = activeNavRef.current;
      if (cancelled || !nav || !el || nav.scrollWidth <= nav.clientWidth) return;
      // Measured as rectangles rather than offsetLeft: the nav sets no
      // position, so offsetLeft is counted from the header and centring on
      // it lands in the wrong place.
      const navBox = nav.getBoundingClientRect();
      const elBox = el.getBoundingClientRect();
      // Set outright rather than scrollBy({behavior:'smooth'}): this lands
      // during the first paints of a page, where the re-render that follows
      // cancels an animated scroll before it arrives. There is nothing to
      // animate anyway — the reader has only just got here.
      nav.scrollLeft += (elBox.left - navBox.left) - (navBox.width - elBox.width) / 2;
    };
    // After the webfonts land, not before. Noto Sans arrives from Google and
    // the labels are measurably wider in it than in the fallback: run this on
    // mount alone and the nav does not overflow yet, so it decides there is
    // nothing to scroll and the reader never sees the page they are on.
    bring();
    if (document.fonts?.ready) document.fonts.ready.then(bring);
    return () => { cancelled = true; };
    // guest is in here because the ref only attaches to a member's nav: while
    // AuthContext is still refetching the user this renders as a guest, the
    // active item has no ref, and an effect keyed on activeKey alone would
    // have run and given up before the real nav existed.
  }, [activeKey, guest]);


  return (
    <header style={{
      position: 'sticky', top: 0, zIndex: 30,
      background: 'rgba(255,255,255,0.94)', backdropFilter: 'blur(8px)',
      borderBottom: '1px solid ' + slate.border,
    }}>
      <div className="mrb-header-inner" style={{
        maxWidth: layout.maxWidth, margin: '0 auto',
        padding: '12px var(--mrb-gutter)',
        display: 'flex', alignItems: 'center', gap: '12px 24px', flexWrap: 'wrap',
      }}>
        <button
          onClick={onNavigateHome || (() => nav(guest ? '/' : '/app'))}
          style={{
            display: 'flex', alignItems: 'center', gap: 10, background: 'none',
            border: 0, padding: 0, cursor: 'pointer', flexShrink: 0,
          }}
        >
          <LogoMark size={34} />
          <span className="mrb-wordmark"><Wordmark size={20} /></span>
        </button>

        {schoolPill}

        <nav className="mrb-nav" ref={navRef} style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {(guest ? guestNav : MEMBER_NAV).map((n) => {
            const active = !guest && activeKey === n.key;
            return (
              <button
                key={n.key} className="mrb-tap"
                ref={active ? activeNavRef : undefined}
                onClick={n.onClick || (() => nav(n.path))}
                style={{
                  background: active ? brand.tint100 : 'transparent',
                  color: active ? brand.deep : slate.body,
                  border: 0, padding: '8px 14px', borderRadius: 8,
                  fontSize: 14, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap',
                  fontFamily: font.ui,
                }}
              >{t(n.labelKey)}</button>
            );
          })}
        </nav>

        {/* search */}
        <div ref={boxRef} className="mrb-header-search"
          style={{ flex: '1 1 420px', minWidth: 240, position: 'relative', order: 3 }}>
          <div style={{
            display: 'flex', alignItems: 'center', gap: 8, background: slate.surface,
            border: '1px solid ' + slate.border, borderRadius: 12, padding: '5px 5px 5px 14px',
          }}>
            <span style={{ color: slate.dim, fontSize: 15 }}>⌕</span>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') goSearch(); }}
              onFocus={() => hits.length && setOpen(true)}
              placeholder={t('mrb.searchPlaceholder')}
              style={{
                flex: 1, minWidth: 60, border: 0, background: 'transparent',
                outline: 'none', fontSize: 14, color: slate.text, padding: '6px 0', fontFamily: font.ui,
              }}
            />
            <div className="mrb-quickfilters" style={{ display: 'flex', gap: 2, flexShrink: 0 }}>
              {QUICK_FILTERS.map((f) => (
                <button key={f} onClick={() => setField(f)} style={{
                  background: field === f ? '#fff' : 'transparent',
                  color: field === f ? brand.deep : slate.dim,
                  border: field === f ? '1px solid ' + slate.border : '1px solid transparent',
                  padding: '5px 9px', borderRadius: 8, fontSize: 11, fontWeight: 700,
                  cursor: 'pointer', fontFamily: font.ui, whiteSpace: 'nowrap',
                }}>{t('mrb.field.' + f)}</button>
              ))}
            </div>
          </div>

          {open && hits.length > 0 && (
            <div style={{
              position: 'absolute', top: 'calc(100% + 6px)', left: 0, right: 0,
              background: '#fff', border: '1px solid ' + slate.border, borderRadius: 12,
              boxShadow: shadow.card, overflow: 'hidden', zIndex: 40,
            }}>
              {hits.map((h) => (
                <button key={h.edition_id} onClick={() => { setOpen(false); nav(bookPath(h.edition_id)); }}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 10, width: '100%', textAlign: 'left',
                    background: 'none', border: 0, borderBottom: '1px solid ' + slate.border,
                    padding: '9px 12px', cursor: 'pointer', fontFamily: font.ui,
                  }}>
                  <div style={{ width: 28, flexShrink: 0 }}>
                    <BookCover title={h.title} src={h.cover_url ? assetUrl(h.cover_url) : ''} radiusPx={4} fontScale={0.4} />
                  </div>
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: 13, fontWeight: 600, color: slate.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{h.title}</span>
                    <span style={{ display: 'block', fontSize: 11, color: slate.muted }}>{h.author || '—'}</span>
                  </span>
                </button>
              ))}
              <button onClick={goSearch} style={{
                display: 'block', width: '100%', textAlign: 'left', background: brand.tint50,
                border: 0, padding: '10px 12px', fontSize: 12, fontWeight: 700,
                color: brand.deep, cursor: 'pointer', fontFamily: font.ui,
              }}>{t('mrb.seeAllResults')} →</button>
            </div>
          )}
        </div>

        {/* language */}
        <div className="mrb-header-lang" style={{ display: 'flex', gap: 2, flexShrink: 0 }}>
          {['az', 'tr', 'en'].map((l) => (
            <button key={l} onClick={() => setLang(l)} style={{
              background: lang === l ? brand.deep : 'transparent',
              color: lang === l ? '#fff' : slate.dim,
              border: 0, padding: '5px 9px', borderRadius: 7,
              fontSize: 11, fontWeight: 800, cursor: 'pointer', fontFamily: font.ui,
            }}>{l.toUpperCase()}</button>
          ))}
        </div>

        <span className="mrb-header-tail" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {tail}
        </span>
      </div>
    </header>
  );
}

// The guest tail: log in, or join with a school code. There is no individual
// sign-up — every reader comes in through their school.
export function GuestTail() {
  const { t } = useTranslation();
  const nav = useNavigate();
  return (
    <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
      <button onClick={() => nav('/login')} className="mrb-tap" style={{
        background: '#fff', color: brand.deep, border: '1px solid ' + brand.tint200,
        borderRadius: 10, padding: '8px 14px', fontSize: 14, fontWeight: 700,
        cursor: 'pointer', whiteSpace: 'nowrap', fontFamily: font.ui,
      }}>{t('mrb.land.login')}</button>
      <button onClick={() => nav('/register')} className="mrb-tap" style={{
        background: brand.primary, color: '#fff', border: 0,
        borderRadius: 10, padding: '8px 16px', fontSize: 14, fontWeight: 700,
        cursor: 'pointer', whiteSpace: 'nowrap', fontFamily: font.ui,
      }}>
        <span className="mrb-long">{t('mrb.land.joinWithCode')}</span>
        <span className="mrb-short">{t('mrb.land.join')}</span>
      </button>
    </div>
  );
}
