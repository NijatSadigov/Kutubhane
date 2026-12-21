// Kitablarım — the half of a reader's own pages that asks them to do something.
//
// Mənim rəfim used to carry eight tabs: what I am reading, my reservations,
// books I own, my favourites, what I want to read, my diary, my requests, my
// notes. The complaint was that it was a lot and hard to read, and the reason
// is that those eight are two different jobs wearing one coat. Four of them
// are a workspace — a book is late, a reservation is waiting at the desk, a
// request is still being considered. Four are an identity — what I love, what
// I mean to read next, what I thought about it.
//
// So they are two screens. This is the workspace; the profile keeps the
// identity. The split is also what makes a profile visitable at all, since
// the identity half is exactly the half that is fit to show a classmate, and
// nothing on this page ever is.
//
// Two tabs, not eight: library business, and the diary. Above them, the only
// things that are actually overdue or waiting, because a child opening this
// screen wants to know what they have to do before they want a list.

import { useCallback, useContext, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api, { assetUrl } from '../../api/axios';
import { AuthContext } from '../../context/AuthContext';
import { useTranslation } from '../../i18n/LanguageContext';
import { fmtDate, fmtDayMonth, fmtMonthYear, daysUntil } from '../../i18n/dates';
import { coverColors } from '../theme';
import { Toast, EmptyCard } from '../components/primitives';
import { ReservationsTab, RequestsTab } from '../components/BookingTabs';
import { C, SERIF, CARD_SHADOW, tr, attentionItems } from '../shelfTheme';

export default function MyBooks() {
  const { t } = useTranslation();
  const { user } = useContext(AuthContext);
  const nav = useNavigate();

  const [tab, setTab] = useState('ereading');
  const [loans, setLoans] = useState([]);
  const [reservations, setReservations] = useState([]);
  const [requests, setRequests] = useState([]);
  const [diary, setDiary] = useState([]);
  const [notes, setNotes] = useState([]);
  const [marks, setMarks] = useState([]);
  const [ereading, setEreading] = useState({ continue: [], available: [] });
  const [toast, setToast] = useState('');

  const say = useCallback((m) => { setToast(m); setTimeout(() => setToast(''), 2200); }, []);

  const [reloadKey, setReloadKey] = useState(0);
  const load = useCallback(() => setReloadKey((k) => k + 1), []);

  useEffect(() => {
    if (!user?.id) return undefined;
    let alive = true;
    (async () => {
      const [l, rv, rq, d, n, am, er] = await Promise.allSettled([
        api.get(`/my-library/${user.id}`),
        api.get('/my-reservations'),
        api.get('/book-requests/mine'),
        api.get(`/student/${user.id}/reading`),
        api.get('/notes'),
        api.get('/annotations'),
        api.get('/my-ereading'),
      ]);
      if (!alive) return;
      if (l.status === 'fulfilled') setLoans(l.value.data || []);
      if (rv.status === 'fulfilled') setReservations(rv.value.data || []);
      if (rq.status === 'fulfilled') setRequests(rq.value.data || []);
      if (d.status === 'fulfilled') setDiary(d.value.data?.logs || []);
      if (n.status === 'fulfilled') setNotes(n.value.data || []);
      if (am.status === 'fulfilled') setMarks(am.value.data || []);
      if (er.status === 'fulfilled') {
        setEreading({
          continue: er.value.data?.continue || [],
          available: er.value.data?.available || [],
        });
      }
    })();
    return () => { alive = false; };
  }, [user, reloadKey]);

  const active = loans.filter((l) => !l.return_date);
  const openReservations = reservations.filter(
    (r) => r.status_code === 'PENDING' || r.status_code === 'APPROVED',
  );
  const { late, ready, count } = attentionItems(loans, reservations);

  const eCount = ereading.continue.length + ereading.available.length;

  // E-reading first: it is the thing a reader comes here to do, where the
  // other two are what the library needs from them and what they wrote down.
  const TABS = [
    ['ereading', t('mrb.books.tabEreading'), eCount],
    ['library', t('mrb.books.tabLibrary'), count],
    ['diary', t('mrb.books.tabDiary'), diary.length + notes.length + marks.length],
  ];

  return (
    <div style={{
      maxWidth: 1360, margin: '0 auto', padding: '32px 40px 64px',
      display: 'flex', flexDirection: 'column', gap: 24,
    }}>
      {/* ------------------------------------------------------- the title */}
      <header style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <h1 style={{
          margin: 0, fontFamily: SERIF, fontSize: 32, fontWeight: 700, letterSpacing: '-0.01em',
        }}>{t('mrb.books.title')}</h1>
        {/* Said plainly and once. A reader needs to know which of their two
            pages a classmate can open, and this is the one that is never it. */}
        <p style={{ margin: 0, fontSize: 13, color: C.dim }}>
          {t('mrb.books.privateNote')}{' '}
          <button onClick={() => nav('/app/shelf')} style={{
            background: 'none', border: 0, padding: 0, color: C.brand,
            fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
          }}>{t('mrb.books.toProfile')}</button>
        </p>
      </header>

      {/* --------------------------------------------- what needs doing now */}
      {count > 0 && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: C.slate }}>
            {t('mrb.books.attention')}
          </h2>
          <div style={{
            // min() so a 320px card cannot be wider than the column it is
            // in: on a 375px phone the bare minmax overflowed by a pixel,
            // which is a page that scrolls sideways.
            display: 'grid', gap: 16,
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))',
          }}>
            {late.map((l) => (
              <AttentionCard
                key={'late-' + l.id} title={l.book_title} cover={l.cover_url}
                tone="late"
                pill={t('mrb.books.lateBy', { n: Math.abs(daysUntil(l.due_date)) })}
                body={t('mrb.books.lateBody', { date: fmtDate(l.due_date) })}
              />
            ))}
            {ready.map((r) => (
              <AttentionCard
                key={'ready-' + r.id} title={r.book_title} cover={r.cover_url}
                tone="ready"
                pill={tr(t, 'mrb.res.st.APPROVED', 'Götürməyə hazırdır')}
                body={r.pickup_deadline
                  ? t('mrb.books.readyBody', { date: fmtDate(r.pickup_deadline) })
                  : t('mrb.books.readyBodyNoDate')}
              />
            ))}
          </div>
        </section>
      )}

      {/* ---------------------------------------------------------- the tabs */}
      <div role="tablist" aria-label={t('mrb.books.title')} style={{
        display: 'flex', gap: 6, flexWrap: 'wrap', background: '#fff',
        border: '1px solid ' + C.line, borderRadius: 12, padding: 5, alignSelf: 'flex-start',
      }}>
        {TABS.map(([key, label, n]) => {
          const on = tab === key;
          // The library tab counts what is wrong, so its badge is coral when
          // there is anything in it; the diary's counts what exists, so it is
          // never an alarm.
          const alarm = key === 'library' && n > 0;
          return (
            <button key={key} role="tab" aria-selected={on} onClick={() => setTab(key)} style={{
              display: 'flex', alignItems: 'center', gap: 8, minHeight: 44,
              background: on ? C.sky100 : 'transparent', color: on ? C.deep : C.body,
              border: 0, borderRadius: 8, padding: '8px 16px', fontSize: 14, fontWeight: 700,
              cursor: 'pointer', fontFamily: 'inherit',
            }}>
              {label}
              <span style={{
                background: alarm ? C.coralBg : (on ? '#fff' : C.surface),
                color: alarm ? C.coralFg : (on ? C.deep : C.body),
                borderRadius: 999, padding: '1px 7px', fontSize: 11, fontWeight: 800,
              }}>{n}</span>
            </button>
          );
        })}
      </div>

      {tab === 'ereading' && (
        <Ereading data={ereading} t={t} nav={nav} staff={!user?.student} />
      )}

      {tab === 'library' && (
        <div style={{
          display: 'grid', gap: 20, alignItems: 'start',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 360px), 1fr))',
        }}>
          <Panel title={t('mrb.books.onLoan')} count={active.length}>
            {active.length === 0
              ? <Blank>{t('mrb.books.noLoans')}</Blank>
              : active.map((l) => <LoanRow key={l.id} loan={l} t={t} nav={nav} />)}
          </Panel>

          {/* The open ones only, so the count and the list agree. A
              reservation that was collected is a loan now and shows in the
              panel beside this one; one that lapsed is not business. */}
          <Panel title={t('mrb.shelf.reservations')} count={openReservations.length}>
            <div style={{ padding: 16 }}>
              <ReservationsTab items={openReservations} t={t} say={say} reload={load} />
            </div>
          </Panel>

          <Panel title={t('mrb.shelf.requests')} count={requests.length}>
            <div style={{ padding: 16 }}>
              <RequestsTab items={requests} t={t} say={say} reload={load} />
            </div>
          </Panel>
        </div>
      )}

      {tab === 'diary' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
          <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h2 style={{ margin: 0, fontFamily: SERIF, fontSize: 22, fontWeight: 600 }}>
              {t('mrb.shelf.diary')}
            </h2>
            <p style={{ margin: 0, fontSize: 13, color: C.dim }}>{t('mrb.books.diaryHint')}</p>
            <DiaryHistory logs={diary} t={t} nav={nav} />
          </section>
          <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h2 style={{ margin: 0, fontFamily: SERIF, fontSize: 22, fontWeight: 600 }}>
              {t('mrb.shelf.notes')}
            </h2>
            <NotesTab notes={notes} marks={marks} nav={nav} t={t} say={say} reload={load} />
          </section>
        </div>
      )}

      <Toast message={toast} />
    </div>
  );
}

/* --------------------------------------------------------------- pieces */

/* ----------------------------------------------------------- e-reading */

// Books this reader can open on screen. Two lists, because they answer two
// different questions: what was I in the middle of, and what else is there.
// Carrying on is the common case and comes first; it is also the only one
// with anything to say beyond a cover and a title.
function Ereading({ data, t, nav, staff }) {
  const { continue: going, available } = data;
  if (going.length === 0 && available.length === 0) {
    return <EmptyCard>{t(staff ? 'mrb.ere.noneStaff' : 'mrb.ere.none')}</EmptyCard>;
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <p style={{ margin: 0, fontSize: 13, color: C.dim }}>{t('mrb.ere.hint')}</p>
      {going.length > 0 && (
        <ESection title={t('mrb.ere.continue')} books={going} t={t} nav={nav} resume />
      )}
      {available.length > 0 && (
        <ESection title={t('mrb.ere.available')} books={available} t={t} nav={nav} />
      )}
    </div>
  );
}

function ESection({ title, books, t, nav, resume }) {
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <h2 style={{ margin: 0, fontFamily: SERIF, fontSize: 22, fontWeight: 600 }}>{title}</h2>
      {/* The same grid the loan cards use on the shelf: a cover and a line of
          progress is a card, not a row of the page. */}
      <div className="mrb-reading-grid">
        {books.map((b) => <ECard key={b.book_id} b={b} t={t} nav={nav} resume={resume} />)}
      </div>
    </section>
  );
}

function ECard({ b, t, nav, resume }) {
  const [bg, fg] = coverColors(b.title);
  const open = () => nav(`/app/read/${b.book_id}`);
  return (
    <div style={{
      background: '#fff', border: '1px solid ' + C.line, borderRadius: 14, padding: 14,
      display: 'flex', flexDirection: 'column', gap: 12, boxShadow: '0 1px 2px rgba(15,23,42,0.04)',
    }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
        <button onClick={open} style={{
          border: 0, padding: 0, background: 'none', cursor: 'pointer', flexShrink: 0,
        }}>
          {b.cover_url ? (
            <img src={assetUrl(b.cover_url)} alt={b.title} style={{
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
                {b.title}
              </div>
              <div style={{ fontSize: 6, letterSpacing: '0.08em', textTransform: 'uppercase', opacity: 0.85 }}>
                {b.author}
              </div>
            </div>
          )}
        </button>

        {/* Same reserved heights as a loan card, and for the same reason: a
            row of cards at four different heights is the thing being fixed. */}
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
          <button onClick={open} title={b.title} style={{
            border: 0, padding: 0, background: 'none', textAlign: 'left', cursor: 'pointer',
            fontFamily: SERIF, fontSize: 15, fontWeight: 700, color: C.ink, lineHeight: 1.25,
            minHeight: 38, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
          }}>{b.title}</button>
          <div style={{
            fontSize: 12, color: C.dim, minHeight: 16,
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>{b.author}</div>
          <div style={{ minHeight: 24, display: 'flex', alignItems: 'center', gap: 6 }}>
            {b.has_audio && (
              <span style={{
                background: C.sky100, color: C.deep, borderRadius: 999, padding: '3px 10px',
                fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap',
              }}>♪ {t('mrb.ere.audio')}</span>
            )}
          </div>
        </div>
      </div>

      {/* Where you are, or just how long it is. A book you have not opened
          has no progress, and an empty bar reads as a book you failed at
          rather than one you have not started — so it gets the page count
          and no bar. 30px either way: the label's 17, the 5 gap and the
          bar's 8, measured rather than guessed, so the two sections line
          up instead of sitting 3px apart. */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 5, minHeight: 30 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
          <span style={{ color: C.slate }}>
            {resume
              ? t('mrb.ere.page', { n: b.page_seq, total: b.page_count })
              : t('mrb.ere.pages', { n: b.page_count })}
          </span>
          {resume && b.page_count > 0 && <strong style={{ color: C.deep }}>{b.percent}%</strong>}
        </div>
        {resume && (
          <div style={{ height: 8, background: C.sky100, borderRadius: 999, overflow: 'hidden' }}>
            <div style={{
              width: b.percent + '%', height: '100%', background: C.brand,
              borderRadius: 999, transition: 'width .4s ease',
            }} />
          </div>
        )}
      </div>

      <button onClick={open} style={{
        background: C.brand, color: '#fff', border: 0, borderRadius: 9, padding: '8px 14px',
        fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', width: '100%',
      }}>{t(resume ? 'mrb.ere.resume' : 'mrb.ere.open')}</button>
    </div>
  );
}

function Panel({ title, count, children }) {
  return (
    <section style={{
      background: '#fff', border: '1px solid ' + C.line, borderRadius: 16,
      boxShadow: CARD_SHADOW, overflow: 'hidden',
    }}>
      <div style={{
        padding: '16px 20px', borderBottom: '1px solid ' + C.surface,
        display: 'flex', alignItems: 'baseline', gap: 10,
      }}>
        <h2 style={{ margin: 0, fontFamily: SERIF, fontSize: 20, fontWeight: 600 }}>{title}</h2>
        <span style={{ fontSize: 13, color: C.dim }}>{count}</span>
      </div>
      {children}
    </section>
  );
}

function Blank({ children }) {
  return (
    <div style={{ padding: '28px 20px', textAlign: 'center', fontSize: 13, color: C.dim }}>
      {children}
    </div>
  );
}

// A book that is late, or one waiting at the desk. Two tones, and the words
// say which — the colour alone never does.
function AttentionCard({ title, cover, tone, pill, body }) {
  const late = tone === 'late';
  const [bg, fg] = coverColors(title || '');
  return (
    <div style={{
      display: 'flex', gap: 16, padding: 16, borderRadius: 16,
      background: late ? C.coralBg : C.tint,
      border: '1px solid ' + (late ? C.coralBorder : C.sky200),
    }}>
      {cover ? (
        <img src={assetUrl(cover)} alt="" style={{
          width: 64, aspectRatio: '2/3', objectFit: 'cover', borderRadius: 8,
          flexShrink: 0, boxShadow: '0 6px 16px rgba(15,23,42,0.14)',
        }} />
      ) : (
        <div style={{
          width: 64, aspectRatio: '2/3', borderRadius: 8, background: bg, color: fg,
          padding: 7, boxSizing: 'border-box', flexShrink: 0, fontFamily: SERIF,
          fontWeight: 700, fontSize: 11, lineHeight: 1.18, overflow: 'hidden',
          boxShadow: '0 6px 16px rgba(15,23,42,0.14)',
        }}>{title}</div>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
        <span style={{
          alignSelf: 'flex-start', borderRadius: 999, padding: '3px 10px',
          fontSize: 12, fontWeight: 700,
          background: late ? '#fff' : '#CCFBF1', color: late ? C.coralFg : '#115E59',
        }}>{pill}</span>
        <div style={{ fontSize: 15, fontWeight: 700 }}>{title}</div>
        <div style={{
          fontSize: 13, lineHeight: 1.5, color: late ? C.coralFg : C.deep,
        }}>{body}</div>
      </div>
    </div>
  );
}

// One book out, as the library sees it: what it is and when it is due. The
// reading progress is not here — that is the profile's side of the same loan.
function LoanRow({ loan, t, nav }) {
  const left = loan.due_date ? daysUntil(loan.due_date) : null;
  const overdue = left !== null && left < 0;
  const soon = left !== null && left >= 0 && left <= 3;
  const [bg, fg] = overdue
    ? [C.coralBg, C.coralFg]
    : soon ? [C.warnBg, C.warnFg] : [C.surface, C.body];
  const status = overdue
    ? t('mrb.books.lateBy', { n: Math.abs(left) })
    : t('mrb.books.dueOn', { date: fmtDate(loan.due_date) });
  const open = () => loan.edition_id && nav(`/app/book/${loan.edition_id}`);
  return (
    <div style={{
      display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 12px',
      padding: '12px 20px', minHeight: 44, borderBottom: '1px solid ' + C.surface,
    }}>
      <button onClick={open} disabled={!loan.edition_id} style={{
        flex: '1 1 200px', minWidth: 0, textAlign: 'left', background: 'none',
        border: 0, padding: 0, fontFamily: 'inherit',
        cursor: loan.edition_id ? 'pointer' : 'default',
      }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: C.ink }}>{loan.book_title}</div>
        <div style={{ fontSize: 12, color: C.dim }}>{loan.author}</div>
      </button>
      <span style={{
        background: bg, color: fg, borderRadius: 999, padding: '3px 10px',
        fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap',
      }}>{status}</span>
    </div>
  );
}

/* ------------------------------------------------------------- the diary */

function DiaryHistory({ logs, t, nav }) {
  if (logs.length === 0) return <EmptyCard>{t('mrb.shelf.noDiary')}</EmptyCard>;

  // Grouped by month, as the design specifies.
  const groups = [];
  logs.forEach((l) => {
    const d = new Date(l.created_at);
    const key = fmtMonthYear(d);
    const g = groups.find((x) => x.key === key);
    if (g) g.rows.push(l); else groups.push({ key, rows: [l] });
  });

  return (
    <div style={{ background: '#fff', border: '1px solid ' + C.line, borderRadius: 16, overflow: 'hidden' }}>
      {groups.map((g) => (
        <div key={g.key}>
          <div style={{
            background: C.wash, borderBottom: '1px solid ' + C.line, padding: '10px 20px',
            fontSize: 12, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase',
            color: C.deep,
          }}>{g.key}</div>
          {g.rows.map((l) => {
            const [bg] = coverColors(l.book_title || '');
            return (
              <div key={l.id} style={{
                display: 'grid', gridTemplateColumns: '48px 36px minmax(0,1fr) auto',
                gap: 16, alignItems: 'center', padding: '12px 20px',
                borderBottom: '1px solid ' + C.surface,
              }}>
                <div style={{
                  fontFamily: SERIF, fontSize: 24, fontWeight: 700, color: C.ink, textAlign: 'center',
                }}>{new Date(l.created_at).getDate()}</div>
                {/* The real cover where there is one, the generated colour
                    where there is not — the same pair of cases the catalogue
                    and the loan cards draw, so one row of the diary does not
                    end up the only place in the app still showing a block for
                    a book whose cover we have. */}
                {l.cover_url ? (
                  <img src={assetUrl(l.cover_url)} alt="" style={{
                    width: 36, aspectRatio: '2/3', objectFit: 'cover', borderRadius: 3,
                    display: 'block', boxShadow: '0 2px 6px rgba(15,23,42,0.15)',
                  }} />
                ) : (
                  <span style={{
                    width: 36, aspectRatio: '2/3', background: bg, borderRadius: 3,
                    boxShadow: '0 2px 6px rgba(15,23,42,0.15)',
                  }} />
                )}
                <button
                  onClick={() => l.edition_id && nav(`/app/book/${l.edition_id}`)}
                  style={{
                    background: 'none', border: 0, padding: 0, textAlign: 'left',
                    cursor: l.edition_id ? 'pointer' : 'default', minWidth: 0, fontFamily: 'inherit',
                  }}
                >
                  <div style={{ fontSize: 15, fontWeight: 600, color: C.ink }}>
                    {l.book_title || t('mrb.shelf.reachedPage', { n: l.page })}
                  </div>
                  <div style={{ fontSize: 12, color: C.dim }}>
                    {/* Where it was read only when it was not paper, which is
                        most of the diary and needs no saying. */}
                    {[l.author, t('mrb.shelf.reachedPage', { n: l.page }),
                      l.source === 'SCREEN' && t('mrb.shelf.onScreen'),
                      l.source === 'AUDIO' && t('mrb.shelf.listened'), l.note]
                      .filter(Boolean).join(' · ')}
                  </div>
                </button>
                <span style={{ fontSize: 12, color: C.mute, whiteSpace: 'nowrap' }}>
                  {fmtDayMonth(l.created_at)}
                </span>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------- the notes */

const MARK_ICON = { BOOKMARK: '🔖', NOTE: '💬', HIGHLIGHT: '🖍' };

function NotesTab({ notes, marks, nav, t, say, reload }) {
  if (notes.length === 0 && marks.length === 0) return <EmptyCard>{t('mrb.shelf.noNotes')}</EmptyCard>;
  // What was marked in the e-reader, one card a book, the book touched last
  // first. Pen strokes stay in the book: a squiggle means nothing in a list.
  const books = [];
  for (const m of marks) {
    let b = books.find((x) => x.id === m.book_id);
    if (!b) books.push((b = { id: m.book_id, title: m.title, marks: [] }));
    b.marks.push(m);
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {books.length > 0 && (
        <h3 style={{ margin: '4px 0 0', fontSize: 13, fontWeight: 700, color: C.dim, letterSpacing: '.02em' }}>
          {t('mrb.shelf.ebookMarks')}
        </h3>
      )}
      {books.map((b) => (
        <div key={'e' + b.id} style={{
          background: '#fff', border: '1px solid ' + C.line, borderRadius: 16,
          padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 6,
        }}>
          <strong style={{ fontFamily: SERIF, fontSize: 17, marginBottom: 4 }}>{b.title}</strong>
          {b.marks.slice(0, 30).map((m) => (
            <button key={m.client_id} onClick={() => nav(`/app/read/${b.id}?page=${m.page_seq}`)} style={{
              display: 'flex', alignItems: 'baseline', gap: 10, textAlign: 'left', width: '100%',
              background: 'none', border: 0, borderTop: '1px solid ' + C.surface, padding: '8px 0',
              cursor: 'pointer', fontFamily: 'inherit', color: C.slate,
            }}>
              <span aria-hidden style={{ width: 20, flexShrink: 0 }}>{MARK_ICON[m.kind] || '•'}</span>
              <span style={{ fontSize: 12, color: C.dim, whiteSpace: 'nowrap', flexShrink: 0 }}>
                {t('mrb.read.kind.' + m.kind)} · {t('mrb.read.pageN', { n: m.page_label || m.page_seq })}
              </span>
              {m.text && (
                <span style={{ fontSize: 14, lineHeight: 1.5, minWidth: 0, overflowWrap: 'anywhere' }}>{m.text}</span>
              )}
              <span aria-hidden style={{ marginLeft: 'auto', color: C.mute, flexShrink: 0 }}>→</span>
            </button>
          ))}
        </div>
      ))}
      {books.length > 0 && notes.length > 0 && (
        <h3 style={{ margin: '10px 0 0', fontSize: 13, fontWeight: 700, color: C.dim, letterSpacing: '.02em' }}>
          {t('mrb.shelf.bookNotes')}
        </h3>
      )}
      {notes.map((n) => {
        const [bg] = coverColors(n.work?.title || '');
        return (
          <div key={n.id} style={{
            background: C.noteBg, border: '1px solid ' + C.noteBorder, borderRadius: 16,
            padding: 20, display: 'flex', gap: 16,
          }}>
            <span style={{
              width: 44, aspectRatio: '2/3', background: bg, borderRadius: 3, flexShrink: 0,
              boxShadow: '0 2px 6px rgba(15,23,42,0.15)',
            }} />
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <strong style={{ fontFamily: SERIF, fontSize: 17 }}>{n.work?.title || '—'}</strong>
                <span style={{
                  background: C.warnBg, color: C.warnFg, borderRadius: 999, padding: '2px 10px',
                  fontSize: 11, fontWeight: 700,
                }}>🔒 {t('mrb.shelf.privateNote')}</span>
                <span style={{ fontSize: 12, color: C.mute, marginLeft: 'auto' }}>
                  {n.created_at || n.updated_at
                    ? fmtDate(n.created_at || n.updated_at)
                    : ''}
                </span>
              </div>
              <p style={{
                margin: 0, fontSize: 14, lineHeight: 1.6, color: C.slate,
                textWrap: 'pretty', whiteSpace: 'pre-wrap',
              }}>{n.text}</p>
              <button onClick={async () => {
                try { await api.delete(`/notes/${n.id}`); say(t('mrb.shelf.noteDeleted')); reload(); }
                catch { say(t('msg.opFailed')); }
              }} style={{
                alignSelf: 'flex-start', background: 'none', border: 0, padding: 0,
                fontSize: 12, color: C.dim, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
              }}>{t('common.delete')}</button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
