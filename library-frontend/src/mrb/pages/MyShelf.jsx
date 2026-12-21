// My Shelf — screen "02 Student Profile" of the handoff.
//
// Transcribed from the prototype's `isProfile` block: the 20px-radius banner
// with its 84px #DCECEC strip, the 104px avatar riding -44px over it on a 5px
// white ring, the pill row and pinned-badge medallions, and the divided stats
// strip whose cells are 34px serif figures over a 12px #2E6565 note; the badge
// card with an 84px clip-path medallion, its tier chip hung -8px below and a
// 6px progress rail for the locked ones; the 12px-radius tab bar; loan cards
// at 88px cover / 20px gap with a 10px #DCECEC progress rail; the diary as one
// card of 48/36/1fr/auto/auto rows under sticky month strips; the 150px want
// grid; the note cards; and the sidebar's genre mix and year goal.

import { useCallback, useContext, useEffect, useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import api, { assetUrl } from '../../api/axios';
import { AuthContext } from '../../context/AuthContext';
import { useTranslation } from '../../i18n/LanguageContext';
import { fmtDate, fmtMonthYear, fmtNum, daysUntil } from '../../i18n/dates';
import { coverColors, genreColors } from '../theme';
import { genreLabel } from '../../i18n/genres';
import { Toast, EmptyCard } from '../components/primitives';
import { ProfileDialog } from '../components/AccountMenu';
import { useSchoolLabel } from '../useSchoolLabel';
import { C, SERIF, CARD_SHADOW, tr, attentionItems, toShelfBooks } from '../shelfTheme';
import Bookshelf from '../components/Bookshelf';

const SHAPES = {
  circle: 'circle(50% at 50% 50%)',
  hex: 'polygon(25% 3%,75% 3%,100% 50%,75% 97%,25% 97%,0 50%)',
  shield: 'polygon(50% 0,100% 14%,100% 58%,50% 100%,0 58%,0 14%)',
  octa: 'polygon(30% 0,70% 0,100% 30%,100% 70%,70% 100%,30% 100%,0 70%,0 30%)',
  squircle: 'inset(0 round 26%)',
};

export default function MyShelf() {
  const { t } = useTranslation();
  const { user } = useContext(AuthContext);
  const nav = useNavigate();

  const [summary, setSummary] = useState(null);
  const [badges, setBadges] = useState([]);
  const [loans, setLoans] = useState([]);
  const [want, setWant] = useState([]);
  const [owned, setOwned] = useState([]);
  const [favorites, setFavorites] = useState([]);
  // Not shown here, only counted: the strip at the top says how many things
  // are waiting on Kitablarım so a reader learns it without going to look.
  const [reservations, setReservations] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [prefs, setPrefs] = useState(null);
  const [goal, setGoal] = useState(null);
  const [editing, setEditing] = useState(false);
  const [toast, setToast] = useState('');
  // The badge grid is long, so it remembers whether this reader keeps it open.
  const [badgesOpen, setBadgesOpen] = useState(
    () => { try { return localStorage.getItem('mrb.badgesOpen') === '1'; } catch { return false; } },
  );

  const say = useCallback((m) => { setToast(m); setTimeout(() => setToast(''), 2200); }, []);
  const school = useSchoolLabel();

  const toggleBadges = useCallback(() => {
    setBadgesOpen((v) => {
      try { localStorage.setItem('mrb.badgesOpen', v ? '0' : '1'); } catch { /* private mode */ }
      return !v;
    });
  }, []);

  // Bumping this refetches everything — used after logging pages, pinning a
  // badge, setting a goal or deleting a note.
  const [reloadKey, setReloadKey] = useState(0);
  const load = useCallback(() => setReloadKey((k) => k + 1), []);

  useEffect(() => {
    if (!user?.id) return undefined;
    let alive = true;
    (async () => {
      const [s, b, l, w, ow, fv, rv, gl, rw, pf] = await Promise.allSettled([
        api.get('/shelf/summary'),
        api.get('/shelf/badges'),
        api.get(`/my-library/${user.id}`),
        api.get('/shelf', { params: { status: 'WANT' } }),
        api.get('/shelf', { params: { status: 'OWNED' } }),
        api.get('/shelf', { params: { favorite: 'true' } }),
        api.get('/my-reservations'),
        api.get('/shelf/goal'),
        api.get('/reviews/mine'),
        api.get('/profile/settings'),
      ]);
      if (!alive) return;
      if (s.status === 'fulfilled') setSummary(s.value.data);
      if (b.status === 'fulfilled') setBadges(b.value.data || []);
      if (l.status === 'fulfilled') setLoans(l.value.data || []);
      if (w.status === 'fulfilled') setWant(w.value.data || []);
      if (rv.status === 'fulfilled') setReservations(rv.value.data || []);
      if (ow.status === 'fulfilled') setOwned(ow.value.data || []);
      if (fv.status === 'fulfilled') setFavorites(fv.value.data || []);
      if (gl.status === 'fulfilled') setGoal(gl.value.data);
      if (rw.status === 'fulfilled') setReviews(rw.value.data || []);
      if (pf.status === 'fulfilled') setPrefs(pf.value.data);
    })();
    return () => { alive = false; };
  }, [user, reloadKey]);

  const name = user?.student?.name || user?.librarian?.name || user?.manager?.name || user?.email || '';
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  // The design shows a handle beside the name. Nothing stores one, so it is
  // the local part of their address — stable, theirs, and not invented.
  const handle = user?.email ? '@' + user.email.split('@')[0] : '';

  // Their choices, or the defaults until they have made any.
  const settings = prefs?.settings;
  const avatarHex = prefs?.colors?.[settings?.avatar_color] || C.deep;
  const banner = (prefs?.banners || []).find((b) => b.key === settings?.banner_key)
    || (prefs?.banners || [])[0];
  // Only an approved photo. A pending one is the reader's to see on the
  // customise screen, where it is labelled as waiting; here it would read as
  // their avatar, which is exactly what it is not yet.
  const avatarPhoto = settings?.photo_status === 'APPROVED' ? settings.photo_url : '';

  const pinned = badges.filter((b) => b.pinned).slice(0, 3);
  const active = loans.filter((l) => !l.return_date);
  const waiting = attentionItems(loans, reservations);

  // Finished = returned, which is how readerMetrics counts the "books
  // finished" statistic above. One cover a book, though: a book read twice is
  // two loans, and two identical covers side by side only looks like a fault.
  //
  // The count stays the number of finishings, so the shelf and the statistic
  // beside it cannot show a reader two different numbers for the same thing;
  // the book read more than once carries a ×N instead.
  const finished = [];
  let finishedCount = 0;
  for (const l of loans) {
    if (!l.return_date) continue;
    finishedCount += 1;
    const key = l.edition_id || 't:' + (l.book_title || '');
    const seen = finished.find((f) => f.key === key);
    if (seen) { seen.times += 1; continue; }
    finished.push({
      key, id: l.id, title: l.book_title, author: l.author,
      cover_url: l.cover_url, edition_id: l.edition_id, times: 1,
    });
  }

  // The banner is the reader's own shelf seen end-on. Their books first, in
  // the order the shelves below show them, then filler so a new reader gets a
  // bookcase rather than three lonely spines.
  const spineTitles = [
    ...active.map((l) => l.book_title || ''),
    ...finished.map((f) => f.title || ''),
    ...favorites.map((f) => f.title || ''),
    ...want.map((w) => w.title || ''),
    ...owned.map((o) => o.title || ''),
  ].filter(Boolean);

  // The prototype's three pills: where they read, their year group, and the
  // level they actually read at. The streak is a statistic below and a pill in
  // the header already — it is not repeated here.
  const pills = [];
  if (school.label) pills.push({ label: school.label, bg: C.sky100, fg: C.deep });
  if (user?.student?.grade) {
    pills.push({
      label: t('mrb.shelf.gradeN', {
        n: user.student.grade + (user.student.class_group ? '-' + user.student.class_group : ''),
      }),
      bg: C.surface, fg: C.slate,
    });
  }
  if (summary?.reading_level) {
    pills.push({
      label: t('mrb.shelf.readingLevel', { level: summary.reading_level }),
      bg: C.surface, fg: C.slate,
    });
  }

  const earned = badges.filter((b) => b.earned).length;
  // "Next up" is the unearned badge closest to its target.
  const next = badges
    .filter((b) => !b.earned && b.target > 0)
    .sort((a, b) => (b.progress / b.target) - (a.progress / a.target))[0];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
      {/* --------------------------------------------------------- banner */}
      <section style={{
        background: '#fff', border: '1px solid ' + C.line, borderRadius: 20,
        overflow: 'hidden', boxShadow: CARD_SHADOW, order: 1,
      }}>
        <SpineBanner titles={spineTitles} banner={banner} />
        {/* Only the avatar rides up over the banner. Pulling the whole row up,
            which worked against an 84px strip, puts the name on top of the
            spines now that the banner is 132px and has something in it. */}
        <div className="mrb-banner-body" style={{
          padding: '0 32px 28px', display: 'flex', gap: 24, alignItems: 'flex-start',
          flexWrap: 'wrap',
        }}>
          {avatarPhoto ? (
            <img src={assetUrl(avatarPhoto)} alt="" style={{
              width: 104, height: 104, borderRadius: '50%', objectFit: 'cover',
              boxShadow: '0 0 0 5px #fff', flexShrink: 0, marginTop: -44, display: 'block',
            }} />
          ) : (
            <span style={{
              width: 104, height: 104, borderRadius: '50%', background: avatarHex, color: '#fff',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontFamily: SERIF, fontWeight: 700, fontSize: 36,
              boxShadow: '0 0 0 5px #fff', flexShrink: 0, marginTop: -44,
            }}>{initials || '·'}</span>
          )}

          <div style={{
            flex: 1, minWidth: 280, display: 'flex', flexDirection: 'column', gap: 8,
            paddingTop: 16,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h1 className="mrb-h-name" style={{
                margin: 0, fontFamily: SERIF, fontSize: 32, fontWeight: 700, letterSpacing: '-0.01em',
              }}>{name}</h1>
              {handle && <span style={{ fontSize: 14, color: C.dim }}>{handle}</span>}
            </div>

            {pills.length > 0 && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {pills.map((p) => (
                  <span key={p.label} style={{
                    background: p.bg, color: p.fg, borderRadius: 999, padding: '4px 12px',
                    fontSize: 12, fontWeight: 700,
                  }}>{p.label}</span>
                ))}
              </div>
            )}

            <Bio
              value={user?.student?.bio || ''} t={t} say={say}
              canEdit={!!user?.student} onSaved={load}
            />

            {pinned.length > 0 && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                {pinned.map((b) => (
                  <span key={b.id} title={tr(t, `mrb.badge.${b.code}.desc`, b.description)} style={{
                    display: 'flex', alignItems: 'center', gap: 7, background: b.tint,
                    border: '1px solid ' + b.ring, borderRadius: 999, padding: '3px 12px 3px 3px',
                    fontSize: 12, fontWeight: 700, color: b.ink,
                  }}>
                    <span style={{
                      width: 24, height: 24, background: b.fill, clipPath: SHAPES[b.shape] || SHAPES.circle,
                      color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: 12, fontFamily: SERIF, fontWeight: 700,
                    }}>{b.glyph}</span>
                    {tr(t, `mrb.badge.${b.code}.name`, b.name)}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Two different things, and they were one button. Name, address
              and password are an account; the avatar, the banner and who may
              look are a profile. */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 16 }}>
            <button onClick={() => nav('/app/customise')} style={{
              minHeight: 44, background: '#fff', color: C.slate, border: '1px solid ' + C.line,
              borderRadius: 8, padding: '9px 16px', fontSize: 13, fontWeight: 700,
              cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap',
            }}>{t('mrb.cust.title')}</button>
            {/* Settings described in words are easy to get wrong. This is
                the same page a classmate gets, so a child can check rather
                than guess. Only pupils have one: a librarian's profile is
                not a shelf anybody visits. */}
            {user?.student && (
              <button onClick={() => nav(`/app/reader/${user.id}`)} style={{
                minHeight: 44, background: 'none', color: C.slate, border: 0,
                padding: '9px 16px', fontSize: 13, fontWeight: 700,
                cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap',
              }}>{t('mrb.pub.previewLink')}</button>
            )}
            <button onClick={() => setEditing(true)} style={{
              minHeight: 44, background: 'none', color: C.brand, border: 0,
              padding: '9px 16px', fontSize: 13, fontWeight: 700,
              cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap',
            }}>{t('mrb.acct.editProfile')}</button>
          </div>
        </div>

      </section>

      {/* --------------------------------------------------- my statistics */}
      {/* Out of the identity card, into a strip of their own. A reader's
          pace, streak and position in their year are the part of a profile
          that should never have to be shown to a classmate, and saying so
          beside the figures is what makes the rest of the page shareable. */}
      <section style={{
        order: 1, background: '#fff', border: '1px solid ' + C.line, borderRadius: 16,
        overflow: 'hidden',
      }}>
        <div style={{
          display: 'flex', alignItems: 'center', gap: 6, padding: '10px 20px',
          borderBottom: '1px solid ' + C.surface, fontSize: 12, fontWeight: 700, color: C.dim,
        }}>
          <LockIcon />
          {t('mrb.shelf.statsPrivate')}
        </div>
        <div style={{
          display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
        }}>
          <Stat
            label={t('mrb.shelf.booksCompleted')}
            value={summary?.books_completed ?? '—'}
            note={summary?.books_this_month
              ? t('mrb.shelf.plusThisMonth', { n: summary.books_this_month }) : ''}
          />
          <Stat
            label={t('mrb.shelf.pagesConquered')}
            value={fmtNum(summary?.pages_read ?? 0)}
            note={summary?.member_since
              ? t('mrb.shelf.since', {
                date: fmtMonthYear(summary.member_since),
              }) : ''}
          />
          <Stat
            label={t('mrb.shelf.avgSpeed')}
            value={summary?.pages_per_day ?? '—'} unit={t('mrb.shelf.perDay')}
            note={summary?.grade_percentile
              ? t('mrb.shelf.topPct', { pct: summary.grade_percentile, grade: user?.student?.grade })
              : ''}
          />
          <Stat
            label={t('mrb.shelf.currentStreak')}
            value={summary ? '🔥 ' + summary.streak_days : '—'} unit={t('mrb.shelf.days')}
            note={summary?.best_streak
              ? t('mrb.shelf.bestStreak', { n: summary.best_streak }) : ''}
            last
          />
        </div>
      </section>

      {/* --------------------------------------------------------- badges */}
      {/* The prototype puts this straight under the profile at 160px a card,
          which fills the screen before the reader reaches what they are
          actually reading. On the buyer's instruction it sits below the
          shelves instead, at 120px, and folds away. */}
      <section style={{
        background: '#fff', border: '1px solid ' + C.line, borderRadius: 20,
        padding: badgesOpen ? '24px 28px' : '18px 28px',
        display: 'flex', flexDirection: 'column', gap: badgesOpen ? 20 : 0,
        boxShadow: CARD_SHADOW, order: 3,
      }}>
        <div style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end',
          gap: 16, flexWrap: 'wrap',
        }}>
          <button
            onClick={toggleBadges}
            aria-expanded={badgesOpen}
            style={{
              display: 'flex', alignItems: 'center', gap: 10, background: 'none',
              border: 0, padding: 0, cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit',
            }}
          >
            <span style={{
              width: 24, height: 24, borderRadius: 8, background: C.surface, color: C.deep,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 12, fontWeight: 800, flexShrink: 0,
              transform: badgesOpen ? 'rotate(90deg)' : 'none', transition: 'transform .15s',
            }}>›</span>
            <span>
              <h2 style={{ margin: 0, fontFamily: SERIF, fontSize: 26, fontWeight: 600 }}>
                {t('mrb.shelf.badges')}
              </h2>
              <span style={{ display: 'block', fontSize: 13, color: C.dim, marginTop: 2 }}>
                {t('mrb.shelf.badgeSummary', { n: earned, total: badges.length })}
              </span>
            </span>
          </button>
          {next && (
            <div style={{
              fontSize: 13, color: C.body, background: C.wash, border: '1px solid ' + C.line,
              borderRadius: 10, padding: '8px 12px',
            }}>
              {t('mrb.shelf.nextUp')} <strong style={{ color: C.ink }}>
                {tr(t, `mrb.badge.${next.code}.name`, next.name)}
              </strong>
            </div>
          )}
        </div>

        {badgesOpen && (
        <div style={{
          display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: 10,
        }}>
          {badges.map((b) => (
            <BadgeCard key={b.id} badge={b} t={t} onPin={async () => {
              try { await api.post(`/shelf/badges/${b.id}/pin`); load(); }
              catch (err) {
                say(err.response?.data?.code === 'PIN_LIMIT' ? t('mrb.shelf.pinLimit') : t('msg.opFailed'));
              }
            }} />
          ))}
        </div>
        )}
      </section>

      {/* ----------------------------------------------- what is waiting */}
      {/* The one place the workspace reaches back into the profile.
          Moving the late books and the ready reservations to another screen
          would otherwise mean a child only finds out a book is overdue by
          going to look, so the profile keeps the count and the way there —
          and nothing else: no list, no severity, no colour beyond the amber. */}
      {waiting.count > 0 && (
        <section style={{
          order: 1, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px 18px',
          background: C.warnBg, border: '1px solid ' + C.warnBorder, borderRadius: 12,
          padding: '12px 16px',
        }}>
          <span style={{ fontSize: 13, fontWeight: 800, color: C.warnFg }}>
            {t('mrb.shelf.waiting')}
          </span>
          {waiting.late.length > 0 && (
            <span style={{ fontSize: 13, color: C.warnFg }}>
              {t('mrb.shelf.waitingLate', { n: waiting.late.length })}
            </span>
          )}
          {waiting.ready.length > 0 && (
            <span style={{ fontSize: 13, color: C.warnFg }}>
              {t('mrb.shelf.waitingReady', { n: waiting.ready.length })}
            </span>
          )}
          <button onClick={() => nav('/app/books')} style={{
            marginLeft: 'auto', minHeight: 36, background: 'none', border: 0, padding: 0,
            color: C.warnFg, fontSize: 13, fontWeight: 800, cursor: 'pointer',
            fontFamily: 'inherit',
          }}>{t('mrb.shelf.waitingGo')}</button>
        </section>
      )}

      {/* ------------------------------------------------ tabs + sidebar */}
      <section style={{
        display: 'flex', flexWrap: 'wrap', gap: 28, alignItems: 'flex-start', order: 2,
      }}>
        <div style={{
          display: 'flex', flexDirection: 'column', gap: 20, flex: '999 1 560px', minWidth: 0,
        }}>
          {/* Stacked, not tabbed. Four tabs made a reader click to find out
              whether a shelf had anything on it; stacked, the whole shelf is
              one scroll, and a shelf with nothing on it says so instead of
              hiding behind a zero. */}
          <Panel title={t('mrb.shelf.reading')} count={active.length}>
            <CurrentlyReading loans={active} t={t} nav={nav} say={say} reload={load} />
          </Panel>

          {/* Two to a row. Full width, four shelves made the page a very
              long scroll for four small facts, and each board was mostly
              empty besides. Narrower cards are fuller cards.

              Exactly two, not as-many-as-fit: three fitted on a wide
              screen and each board then held fewer books than it showed
              gaps for, which is the thing being fixed. */}
          <div className="mrb-shelf-grid">
            <Shelf
              title={t('mrb.shelf.favorites')} items={favorites} empty={t('mrb.shelf.noFavorites')}
              t={t} nav={nav} say={say} reload={load} favoritesView
            />
            <Shelf
              title={t('mrb.shelf.finished')} items={finished} empty={t('mrb.shelf.noFinished')}
              count={finishedCount} t={t} nav={nav} say={say} reload={load} readOnly
            />
            <Shelf
              title={t('mrb.shelf.want')} items={want} empty={t('mrb.shelf.noWant')}
              t={t} nav={nav} say={say} reload={load}
            />
            <Shelf
              title={t('mrb.shelf.owned')} items={owned} empty={t('mrb.shelf.noOwned')}
              t={t} nav={nav} say={say} reload={load}
            />
          </div>

          <MyReviews reviews={reviews} t={t} nav={nav} />
        </div>

        <aside style={{ display: 'flex', flexDirection: 'column', gap: 20, flex: '1 1 300px' }}>
          <GenreMix mix={summary?.genre_mix || []} done={summary?.books_completed || 0} t={t} />
          <GoalCard goal={goal} t={t} say={say} reload={load} />
        </aside>
      </section>

      {editing && <ProfileDialog onClose={() => setEditing(false)} />}
      <Toast message={toast} />
    </div>
  );
}

/* --------------------------------------------------------------- pieces */

// The banner: the reader's own shelf seen end-on. Heights and widths come
// from the title, so a book keeps its spine from one visit to the next, and
// the colours are the same ones the generated covers use — a reader with no
// covers in their library still sees their own books up there.
//
// The design's preset banners, and the ones a badge unlocks, come with
// customisation; this is what everybody starts with.
function SpineBanner({ titles, banner }) {
  // A chosen banner replaces the reader's own covers with its two colours:
  // that is what choosing one means. The default, "Rəf", is their shelf.
  const preset = banner && banner.key !== 'shelf' ? banner : null;
  const pal = preset
    ? [preset.c1, preset.c2]
    : [C.deep, C.brand, '#7FC8C8', C.sky200, C.brandHi];
  const spines = [];
  for (let i = 0; i < 44; i++) {
    const title = titles[i % (titles.length || 1)] || '';
    const own = !preset && i < titles.length;
    // A hash of the title, so one book is one spine wherever it appears.
    let h = 0;
    for (let j = 0; j < title.length; j++) h = (h * 31 + title.charCodeAt(j)) % 9973;
    const seed = own ? h : i * 37;
    spines.push({
      w: 10 + (seed % 12),
      h: 52 + (seed % 40),
      c: own ? coverColors(title)[0] : pal[i % pal.length],
      o: own || preset ? 1 : 0.5,
    });
  }
  return (
    <div aria-hidden="true" style={{
      height: 132, background: preset ? preset.bg : C.sky100,
      borderBottom: '1px solid ' + (preset ? preset.bg : C.sky200),
      display: 'flex', alignItems: 'flex-end', gap: 3, padding: '0 32px', overflow: 'hidden',
    }}>
      {spines.map((s, i) => (
        <span key={i} style={{
          width: s.w, height: s.h, background: s.c, opacity: s.o,
          borderRadius: '3px 3px 0 0', flexShrink: 0,
        }} />
      ))}
    </div>
  );
}

// Every stacked section on the page: a serif heading, the count beside it,
// and whatever the section is.
function Panel({ title, count, children }) {
  return (
    <section style={{
      background: '#fff', border: '1px solid ' + C.line, borderRadius: 16, padding: 20,
      display: 'flex', flexDirection: 'column', gap: 14,
    }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0, fontFamily: SERIF, fontSize: 22, fontWeight: 600 }}>{title}</h2>
        <span style={{ fontSize: 13, color: C.dim }}>{count}</span>
      </div>
      {children}
    </section>
  );
}

function LockIcon() {
  return (
    <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

function Stat({ label, value, unit, note, last }) {
  return (
    <div className="mrb-stat-cell" style={{ padding: '20px 32px', borderRight: last ? 'none' : '1px solid ' + C.line }}>
      <div style={{ fontSize: 13, color: C.dim }}>{label}</div>
      <div style={{ fontFamily: SERIF, fontSize: 34, fontWeight: 700, color: C.ink }}>
        {value}
        {unit ? <span style={{ fontSize: 16, fontWeight: 600, color: C.dim }}> {unit}</span> : null}
      </div>
      <div style={{ fontSize: 12, color: C.brandHi, fontWeight: 600, minHeight: 18 }}>{note}</div>
    </div>
  );
}

function BadgeCard({ badge: b, t, onPin }) {
  const clip = SHAPES[b.shape] || SHAPES.circle;
  const pct = b.target > 0 ? Math.min(100, (b.progress / b.target) * 100) : 0;

  return (
    <div
      title={tr(t, `mrb.badge.${b.code}.desc`, b.description)}
      style={{
        display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 8,
        padding: '14px 10px 12px', borderRadius: 14,
        background: b.earned ? b.tint : '#fff',
        border: '1px solid ' + (b.earned ? b.ring : C.line),
      }}>
      <div style={{
        width: 56, height: 56, position: 'relative',
        filter: b.earned ? 'none' : 'grayscale(1)', opacity: b.earned ? 1 : 0.5,
      }}>
        <div style={{ position: 'absolute', inset: 0, background: b.ring, clipPath: clip }} />
        <div style={{
          position: 'absolute', inset: 4, background: b.fill, clipPath: clip,
          display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff',
          fontFamily: SERIF, fontWeight: 700, fontSize: 20, lineHeight: 1,
          letterSpacing: '-0.02em', boxShadow: 'inset 0 -6px 0 rgba(0,0,0,0.12)',
        }}>{b.glyph}</div>
        {b.tier && (
          <span style={{
            position: 'absolute', bottom: -7, left: '50%', transform: 'translateX(-50%)',
            background: b.earned ? b.fill : C.line2, color: '#fff', border: '2px solid #fff',
            borderRadius: 999, padding: '0 6px', fontSize: 9, fontWeight: 800,
            letterSpacing: '0.06em', textTransform: 'uppercase', whiteSpace: 'nowrap',
          }}>{b.tier}</span>
        )}
      </div>

      <div>
        <div style={{ fontSize: 12.5, fontWeight: 700, color: C.ink, lineHeight: 1.25 }}>
          {tr(t, `mrb.badge.${b.code}.name`, b.name)}
        </div>
        {/* The description is the first thing to go when the card shrinks: the
            name and the progress carry the meaning. It stays as a tooltip. */}
      </div>

      {b.earned ? (
        <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: b.ink }}>
            {b.earned_at ? fmtDate(b.earned_at) : ''}
          </span>
          <button onClick={onPin} style={{
            background: 'none', border: 0, color: C.deep, fontSize: 11, fontWeight: 700,
            cursor: 'pointer', fontFamily: 'inherit', textDecoration: 'underline',
          }}>{b.pinned ? t('mrb.shelf.unpin') : t('mrb.shelf.pin')}</button>
        </div>
      ) : b.target > 0 ? (
        <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 5, marginTop: 'auto' }}>
          <div style={{ height: 6, background: C.line, borderRadius: 999, overflow: 'hidden' }}>
            <div style={{ width: pct + '%', height: '100%', background: b.fill, borderRadius: 999 }} />
          </div>
          <span style={{ fontSize: 11, fontWeight: 600, color: C.dim }}>
            {fmtNum(b.progress)} / {fmtNum(b.target)}
          </span>
        </div>
      ) : null}
    </div>
  );
}

/* ----------------------------------------------------- currently reading */

function CurrentlyReading({ loans, t, nav, say, reload }) {
  if (loans.length === 0) return <EmptyCard>{t('mrb.shelf.noLoans')}</EmptyCard>;
  // A book you are part-way through is a small thing to show: a cover, how
  // far in you are, and somewhere to log pages. Each one had a whole row of
  // the page, so three loans pushed the shelves below the fold on their own.
  return (
    <div className="mrb-reading-grid">
      {loans.map((l) => <LoanCard key={l.id} loan={l} t={t} nav={nav} say={say} reload={reload} />)}
    </div>
  );
}

function LoanCard({ loan, t, nav, say, reload }) {
  const [logging, setLogging] = useState(false);
  const [page, setPage] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const total = loan.page_count || 0;
  const current = loan.current_page || 0;
  const pct = total > 0 ? Math.min(100, Math.round((current / total) * 100)) : 0;

  const daysLeft = daysUntil(loan.due_date);
  const dueTone = daysLeft == null ? { bg: C.surface, fg: C.body, border: C.line }
    : daysLeft < 0 ? { bg: C.coralBg, fg: C.coralFg, border: C.coralBorder }
    : daysLeft <= 3 ? { bg: C.warnBg, fg: C.warnFg, border: C.warnBorder }
    : { bg: C.sky100, fg: C.deep, border: C.sky200 };

  const [bg, fg] = coverColors(loan.book_title);

  const save = async () => {
    const n = parseInt(page, 10);
    if (!n || n < 0) { say(t('mrb.shelf.enterPage')); return; }
    if (total > 0 && n > total) { say(t('mrb.shelf.pageTooHigh', { n: total })); return; }
    setBusy(true);
    try {
      // The note travels with the page, because they are one diary entry.
      // It was missing here for a long time: the entry carried a note, the
      // diary printed it, the book page offered a box for it — and this card,
      // which is where a reader actually logs their pages, did not. So the
      // notes column was empty for everybody who never opened a book page.
      await api.post('/reading-log', { loan_id: loan.id, page: n, note: note.trim() });
      setPage(''); setNote(''); setLogging(false);
      say(t('mrb.shelf.logged'));
      reload();
    } catch { say(t('msg.opFailed')); }
    finally { setBusy(false); }
  };

  const open = () => loan.edition_id && nav(`/app/book/${loan.edition_id}`);

  return (
    <div style={{
      background: '#fff', border: '1px solid ' + dueTone.border, borderRadius: 14, padding: 14,
      display: 'flex', flexDirection: 'column', gap: 12, boxShadow: '0 1px 2px rgba(15,23,42,0.04)',
    }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
        <button onClick={open} style={{
          border: 0, padding: 0, background: 'none', flexShrink: 0,
          cursor: loan.edition_id ? 'pointer' : 'default',
        }}>
          {loan.cover_url ? (
            <img src={assetUrl(loan.cover_url)} alt={loan.book_title} style={{
              width: 58, aspectRatio: '2/3', borderRadius: 4, objectFit: 'cover', display: 'block',
              boxShadow: 'inset 2px 0 0 rgba(255,255,255,0.15), 0 3px 9px rgba(15,23,42,0.15)',
            }} />
          ) : (
            <div style={{
              width: 58, aspectRatio: '2/3', background: bg, color: fg, borderRadius: 4, padding: 6,
              display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
              textAlign: 'left', overflow: 'hidden',
              boxShadow: 'inset 2px 0 0 rgba(255,255,255,0.15), 0 3px 9px rgba(15,23,42,0.15)',
            }}>
              <div style={{ fontFamily: SERIF, fontWeight: 700, fontSize: 10, lineHeight: 1.15 }}>
                {loan.book_title}
              </div>
              <div style={{ fontSize: 6, letterSpacing: '0.08em', textTransform: 'uppercase', opacity: 0.85 }}>
                {loan.author}
              </div>
            </div>
          )}
        </button>

        {/* Every card reserves the same two lines of title, one of author and
            one of badge, whatever it has to put in them. Cards that size
            themselves to their own text come out at four different heights
            in a row of four. */}
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
          <button onClick={open} title={loan.book_title} style={{
            border: 0, padding: 0, background: 'none', textAlign: 'left',
            fontFamily: SERIF, fontSize: 15, fontWeight: 700, color: C.ink, lineHeight: 1.25,
            minHeight: 38, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical',
            overflow: 'hidden', cursor: loan.edition_id ? 'pointer' : 'default',
          }}>{loan.book_title}</button>
          <div style={{
            fontSize: 12, color: C.dim, minHeight: 16,
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>{loan.author}</div>
          <div style={{ minHeight: 24, display: 'flex', alignItems: 'center' }}>
            {daysLeft != null && (
              <span style={{
                background: dueTone.bg, color: dueTone.fg, borderRadius: 999, padding: '3px 10px',
                fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap',
              }}>
                {daysLeft < 0 ? t('mrb.shelf.overdue', { n: -daysLeft }) : t('mrb.shelf.dueIn', { n: daysLeft })}
              </span>
            )}
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
          <span style={{ color: C.slate }}>
            {total > 0
              ? t('mrb.shelf.pageOfTotal', { current, total })
              : t('mrb.shelf.pageOnly', { current })}
          </span>
          {total > 0 && <strong style={{ color: C.deep }}>{pct}%</strong>}
        </div>
        <div style={{ height: 8, background: C.sky100, borderRadius: 999, overflow: 'hidden' }}>
          <div style={{
            width: pct + '%', height: '100%', background: C.brand,
            borderRadius: 999, transition: 'width .4s ease',
          }} />
        </div>
      </div>

      {logging ? (
        <div style={{
          display: 'flex', gap: 6, flexWrap: 'wrap', background: C.tint,
          border: '1px solid ' + C.sky200, borderRadius: 10, padding: 8,
        }}>
          <input
            type="number" min={1} value={page} onChange={(e) => setPage(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') save(); }}
            placeholder={t('mrb.pageReached')} aria-label={t('mrb.pageReached')}
            style={{
              width: 78, border: '1px solid ' + C.sky200, borderRadius: 8, padding: '6px 8px',
              fontSize: 13, outline: 'none', fontFamily: 'inherit',
            }}
          />
          <button onClick={save} disabled={busy} style={{
            background: C.brand, color: '#fff', border: 0, borderRadius: 8, padding: '6px 12px',
            fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
          }}>{t('common.save')}</button>
          <button onClick={() => { setPage(''); setNote(''); setLogging(false); }} style={{
            background: 'none', color: C.body, border: 0, padding: '6px 8px',
            fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
          }}>{t('common.cancel')}</button>
          {/* Optional, and it has to look optional: a diary nobody can face
              filling in is a diary that stops being filled in. On its own
              line now, because the card is too narrow to share one. */}
          <input
            value={note} onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') save(); }}
            placeholder={t('mrb.diaryNotePlaceholder')}
            style={{
              flex: '1 1 100%', minWidth: 0, border: '1px solid ' + C.sky200, borderRadius: 8,
              padding: '6px 8px', fontSize: 13, outline: 'none', fontFamily: 'inherit',
            }}
          />
        </div>
      ) : (
        <button onClick={() => setLogging(true)} style={{
          background: C.brand, color: '#fff', border: 0, borderRadius: 9, padding: '8px 14px',
          fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', width: '100%',
        }}>{t('mrb.shelf.logPages')}</button>
      )}
    </div>
  );
}

/* ------------------------------------------------------------- shelves */

// A shelf, seen the way a shelf is seen: along, not down. The grid this
// replaces showed four books and pushed the next shelf off the screen, which
// is why the page needed tabs in the first place.
//
// readOnly is for books already finished and returned. There is nothing to
// take off that shelf: it is a record of what happened.
// A shelf you pull books off, rather than a row of flat covers.
//
// The design board has always shown these as books standing on a shelf; they
// were a scrolling strip of covers because that is what was quick. Pulling
// one out is also a better home for the two things that used to clutter each
// cover: the remove control, which had to be drawn permanently because half
// these readers are on a phone with no hover, and the re-read count.
function Shelf({ title, items, t, nav, say, reload, empty, favoritesView, readOnly, count }) {
  const [openId, setOpenId] = useState(null);
  const books = useMemo(() => toShelfBooks(items), [items]);
  const current = books.find((b) => b.id === openId)?.item;

  const remove = async () => {
    if (!current) return;
    try {
      await api.post('/shelf', favoritesView
        ? { work_id: current.work_id, favorite: false }
        : { work_id: current.work_id, status: '' });
      say(t('mrb.shelf.removed'));
      setOpenId(null);
      reload();
    } catch { say(t('msg.opFailed')); }
  };

  return (
    <Panel title={title} count={count ?? items.length}>
      {items.length === 0 ? <EmptyCard>{empty}</EmptyCard> : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <Bookshelf
            books={books} label={title} height={150}
            value={openId} onValueChange={setOpenId}
          />
          {/* The pulled-out book's own strip. One book is out at a time, so
              these controls belong to it and nothing has to be crammed onto
              a cover 34px wide.

              One line, and it cannot become two: the title gives up width
              before anything wraps, and the author gives it up first. A
              strip that wrapped needed 84px reserved against the day a book
              came out, and 84px of mostly white is what a reader saw on
              every card. The buttons never shrink — they are the point. */}
          <div style={{
            minHeight: 44, display: 'flex', alignItems: 'center', gap: 10,
            flexWrap: 'nowrap', overflow: 'hidden', paddingTop: 2,
          }}>
            {current ? (
              <>
                <span style={{
                  fontSize: 14, fontWeight: 700, color: C.ink,
                  minWidth: 0, flexShrink: 1, overflow: 'hidden',
                  textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                }}>{current.title}</span>
                {current.author && (
                  <span style={{
                    fontSize: 13, color: C.dim,
                    minWidth: 0, flexShrink: 4, overflow: 'hidden',
                    textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  }}>{current.author}</span>
                )}
                {current.times > 1 && (
                  <span style={{
                    background: C.deep, color: '#fff', borderRadius: 999,
                    padding: '2px 8px', fontSize: 11, fontWeight: 800,
                    flexShrink: 0, whiteSpace: 'nowrap',
                  }}>{t('mrb.shelf.timesRead', { n: current.times })}</span>
                )}
                <span style={{ flex: 1, minWidth: 0 }} />
                {current.edition_id && (
                  <button onClick={() => nav(`/app/book/${current.edition_id}`)} style={{
                    minHeight: 36, background: C.brand, color: '#fff', border: 0,
                    borderRadius: 8, padding: '7px 14px', fontSize: 13, fontWeight: 700,
                    cursor: 'pointer', fontFamily: 'inherit',
                    flexShrink: 0, whiteSpace: 'nowrap',
                  }}>{t('mrb.shelf.openBook')}</button>
                )}
                {!readOnly && (
                  <button onClick={remove} style={{
                    minHeight: 36, background: 'none', color: C.coralFg, border: 0,
                    padding: '7px 10px', fontSize: 13, fontWeight: 700,
                    cursor: 'pointer', fontFamily: 'inherit',
                    flexShrink: 0, whiteSpace: 'nowrap',
                  }}>{t('mrb.shelf.removeFrom')}</button>
                )}
              </>
            ) : (
              <span style={{ fontSize: 12, color: C.mute }}>{t('mrb.shelf.pullHint')}</span>
            )}
          </div>
        </div>
      )}
    </Panel>
  );
}

/* ------------------------------------------------------------- my reviews */

function MyReviews({ reviews, t, nav }) {
  return (
    <Panel title={t('mrb.shelf.myReviews')} count={reviews.length}>
      {reviews.length === 0 ? <EmptyCard>{t('mrb.shelf.noReviews')}</EmptyCard> : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {reviews.map((r) => {
            // review.edition_id is null unless the reader's loan recorded a
            // printing; r.edition_id is the one the server resolved for the
            // work. Without the fallback this title was a dead button.
            const edition = r.review.edition_id || r.edition_id;
            return (
            <article key={r.review.id} style={{
              border: '1px solid ' + C.line, borderRadius: 12, padding: '14px 16px',
              display: 'flex', flexDirection: 'column', gap: 6,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <button
                  onClick={() => edition && nav(`/app/book/${edition}`)}
                  style={{
                    background: 'none', border: 0, padding: 0, fontFamily: SERIF, fontSize: 16,
                    fontWeight: 600, color: C.ink, textAlign: 'left',
                    cursor: edition ? 'pointer' : 'default',
                  }}
                >{r.book_title || '—'}</button>
                <Stars value={r.review.rating} />
                {r.review.spoiler && (
                  <span style={{
                    background: '#EDE9FE', color: '#5B21B6', fontSize: 11, fontWeight: 700,
                    padding: '3px 9px', borderRadius: 999,
                  }}>{t('mrb.shelf.spoiler')}</span>
                )}
                {/* Their own review, taken down by a moderator. Saying so is
                    the point: otherwise it simply vanishes and they wonder. */}
                {r.hidden && (
                  <span style={{
                    background: C.coralBg, color: C.coralFg, border: '1px solid ' + C.coralBorder,
                    fontSize: 11, fontWeight: 700, padding: '3px 9px', borderRadius: 999,
                  }}>{t('mrb.shelf.reviewHidden')}</span>
                )}
              </div>
              <p style={{
                margin: 0, fontSize: 14, lineHeight: 1.55, color: C.body, whiteSpace: 'pre-wrap',
              }}>{r.review.text}</p>
            </article>
            );
          })}
        </div>
      )}
    </Panel>
  );
}

function Stars({ value }) {
  const pct = Math.max(0, Math.min(100, (Number(value) || 0) * 20));
  return (
    <span style={{
      position: 'relative', display: 'inline-block', lineHeight: 1,
      fontSize: 13, letterSpacing: 1,
    }}>
      <span style={{ color: C.line2 }}>★★★★★</span>
      <span style={{
        position: 'absolute', left: 0, top: 0, width: pct + '%', overflow: 'hidden',
        whiteSpace: 'nowrap', color: C.brand,
      }}>★★★★★</span>
    </span>
  );
}


/* ---------------------------------------------------------- the sidebar */

function GenreMix({ mix, done, t }) {
  return (
    <div style={{
      background: '#fff', border: '1px solid ' + C.line, borderRadius: 16, padding: 22,
      display: 'flex', flexDirection: 'column', gap: 16,
    }}>
      <div>
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>{t('mrb.shelf.genreMix')}</h3>
        <div style={{ fontSize: 12, color: C.dim, marginTop: 2 }}>
          {t('mrb.shelf.basedOnN', { n: done })}
        </div>
      </div>

      {mix.length === 0 ? (
        <div style={{ fontSize: 13, color: C.dim, lineHeight: 1.6 }}>{t('mrb.shelf.noGenreMix')}</div>
      ) : (
        <>
          <div style={{ display: 'flex', height: 16, borderRadius: 999, overflow: 'hidden', gap: 3 }}>
            {mix.map((g) => (
              <div key={g.name} style={{ width: g.pct + '%', background: genreColors(g.name)[0] }} />
            ))}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {mix.map((g) => (
              <div key={g.name} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14 }}>
                <span style={{
                  width: 10, height: 10, borderRadius: 3, background: genreColors(g.name)[0], flexShrink: 0,
                }} />
                <span style={{ flex: 1, color: C.slate }}>{genreLabel(g.name, t)}</span>
                <span style={{ color: C.dim, fontSize: 12 }}>{t('mrb.nBooks', { n: g.books })}</span>
                <strong style={{ width: 40, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                  {g.pct}%
                </strong>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function GoalCard({ goal, t, say, reload }) {
  const [editing, setEditing] = useState(false);
  const [target, setTarget] = useState('');

  if (!goal) return null;
  const pct = goal.target > 0 ? Math.min(100, (goal.completed / goal.target) * 100) : 0;
  const left = Math.max(0, goal.target - goal.completed);

  const save = async () => {
    const n = parseInt(target, 10);
    if (isNaN(n) || n < 0) { say(t('msg.opFailed')); return; }
    try {
      await api.put('/shelf/goal', { year: goal.year, target: n });
      setEditing(false);
      reload();
    } catch { say(t('msg.opFailed')); }
  };

  return (
    <div style={{
      background: '#fff', border: '1px solid ' + C.line, borderRadius: 16, padding: 22,
      display: 'flex', flexDirection: 'column', gap: 12,
    }}>
      <div style={{
        display: 'flex', justifyContent: 'space-between', alignItems: 'baseline',
        gap: 12, flexWrap: 'wrap',
      }}>
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>
          {t('mrb.shelf.yearGoal', { year: goal.year })}
        </h3>
        {goal.target > 0 && !editing && (
          <span style={{ fontSize: 13, color: C.body }}>
            <strong style={{ color: C.ink }}>{goal.completed}</strong> / {goal.target}
          </span>
        )}
      </div>

      {editing || goal.target === 0 ? (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            type="number" min={0} max={1000} value={target}
            onChange={(e) => setTarget(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') save(); }}
            placeholder={t('mrb.shelf.goalPlaceholder')}
            style={{
              width: 90, border: '1px solid ' + C.line, borderRadius: 10, padding: '8px 12px',
              fontSize: 14, outline: 'none', fontFamily: 'inherit',
            }}
          />
          <button onClick={save} style={{
            background: C.brand, color: '#fff', border: 0, borderRadius: 10, padding: '8px 14px',
            fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
          }}>{t('common.save')}</button>
          {goal.target > 0 && (
            <button onClick={() => setEditing(false)} style={{
              background: 'none', border: 0, color: C.body, fontSize: 13, fontWeight: 600,
              cursor: 'pointer', fontFamily: 'inherit',
            }}>{t('common.cancel')}</button>
          )}
        </div>
      ) : (
        <>
          <div style={{ height: 10, background: C.sky100, borderRadius: 999, overflow: 'hidden' }}>
            <div style={{ width: pct + '%', height: '100%', background: C.brand, borderRadius: 999 }} />
          </div>
          <div style={{ fontSize: 13, color: C.dim, lineHeight: 1.5 }}>
            {left === 0
              ? t('mrb.shelf.goalDone')
              : t('mrb.shelf.goalPace', { n: left, weeks: goal.weeks_left })}
          </div>
          <button onClick={() => { setTarget(String(goal.target)); setEditing(true); }} style={{
            alignSelf: 'flex-start', background: 'none', border: 0, padding: 0, color: C.deep,
            fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
            textDecoration: 'underline',
          }}>{t('mrb.shelf.changeGoal')}</button>
        </>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------- misc */

// Badge names and descriptions are seeded in the database in English. Translate
// them by code where a translation exists, and fall back to the seeded text so
// a badge added later still reads sensibly.
/* ------------------------------------------------------------------ bio */

// The line under the name. The prototype has one ("Sci-fi first, classics
// second…") and it is the only place a reader says anything about themselves,
// so the field was added rather than dropping the row.
function Bio({ value, canEdit, t, say, onSaved }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(value);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      await api.put('/shelf/bio', { bio: text });
      setEditing(false);
      say(t('mrb.shelf.bioSaved'));
      onSaved();
    } catch { say(t('msg.opFailed')); }
    finally { setBusy(false); }
  };

  if (editing) {
    return (
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <textarea
          value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={280} autoFocus
          placeholder={t('mrb.shelf.bioPlaceholder')}
          style={{
            flex: '1 1 320px', maxWidth: 640, border: '1px solid ' + C.line, borderRadius: 10,
            padding: '8px 10px', fontSize: 14, lineHeight: 1.55, color: C.body,
            fontFamily: 'inherit', outline: 'none', resize: 'vertical',
          }}
        />
        <button onClick={save} disabled={busy} style={{
          background: C.brand, color: '#fff', border: 0, borderRadius: 10, padding: '8px 14px',
          fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
        }}>{t('common.save')}</button>
        <button onClick={() => { setText(value); setEditing(false); }} style={{
          background: 'none', border: 0, color: C.body, fontSize: 13, fontWeight: 600,
          cursor: 'pointer', fontFamily: 'inherit', padding: '8px 4px',
        }}>{t('common.cancel')}</button>
      </div>
    );
  }

  if (!value) {
    if (!canEdit) return null;
    return (
      <button onClick={() => setEditing(true)} style={{
        alignSelf: 'flex-start', background: 'none', border: 0, padding: 0, color: C.deep,
        fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
      }}>{t('mrb.shelf.addBio')} →</button>
    );
  }

  return (
    <p
      onClick={() => canEdit && setEditing(true)}
      title={canEdit ? t('mrb.shelf.editBio') : undefined}
      style={{
        margin: 0, fontSize: 14, color: C.body, lineHeight: 1.55, maxWidth: 640,
        cursor: canEdit ? 'pointer' : 'default',
      }}
    >{value}</p>
  );
}
