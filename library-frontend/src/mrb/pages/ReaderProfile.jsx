// Somebody else's shelf.
//
// The same spine banner, the same stacked shelves, the same books you pull
// out — and nothing the owner did not agree to show. The filtering is the
// server's (GET /profiles/:id); this page renders what arrives and does not
// ask for the rest, so there is nothing here to leak by mistake.
//
// What is never on this page, at any setting: the statistics strip, reading
// level, the yearly goal, the diary, notes, and anything owed to the
// library. Those have no toggle on the customise screen because they are
// not a child's to share.

import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import api, { assetUrl } from '../../api/axios';
import { useTranslation } from '../../i18n/LanguageContext';
import Bookshelf from '../components/Bookshelf';
import { C, SERIF, CARD_SHADOW, toShelfBooks } from '../shelfTheme';

// Remounted per reader, so following a link from one profile to another
// starts clean instead of showing the first one's shelf while the second
// loads. Cheaper and more honest than resetting state inside the effect.
export default function ReaderProfile() {
  const { id } = useParams();
  return <Profile key={id} id={id} />;
}

function Profile({ id }) {
  const { t } = useTranslation();
  const nav = useNavigate();
  const [data, setData] = useState(null);
  const [state, setState] = useState('loading');

  // Keyed by id rather than reset in the effect: following a link from one
  // reader's profile to another must not show the first one's shelf while
  // the second loads.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = await api.get(`/profiles/${id}`);
        if (alive) { setData(r.data); setState('ok'); }
      } catch (e) {
        if (alive) setState(e.response?.status === 404 ? 'hidden' : 'failed');
      }
    })();
    return () => { alive = false; };
  }, [id]);

  if (state === 'loading') {
    return <div style={{ padding: 60, textAlign: 'center', color: C.mute }}>{t('common.loading')}</div>;
  }
  if (state !== 'ok') {
    // One message for "no such reader" and for "closed to you". Telling a
    // child which of the two it is tells them something about a classmate
    // that the classmate chose not to share.
    return (
      <div style={{
        background: '#fff', border: '1px solid ' + C.line, borderRadius: 16,
        padding: '40px 24px', textAlign: 'center', color: C.body, fontSize: 14,
      }}>{t('mrb.pub.notVisible')}</div>
    );
  }

  const initials = (data.name || '').split(/\s+/).filter(Boolean).slice(0, 2)
    .map((w) => w[0]).join('').toUpperCase();

  const shelves = [
    ['reading', 'mrb.pub.reading', data.reading],
    ['favorites', 'mrb.shelf.favorites', data.favorites],
    ['finished', 'mrb.shelf.finished', data.finished],
    ['want', 'mrb.shelf.want', data.want],
  ].filter(([, , items]) => Array.isArray(items) && items.length > 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {data.is_self && (
        <div style={{
          display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center',
          background: C.tint, border: '1px solid ' + C.sky200, borderRadius: 12,
          padding: '10px 14px', fontSize: 13, color: C.deep, fontWeight: 600,
        }}>
          {t('mrb.pub.selfPreview')}
          <span style={{ flex: 1 }} />
          <button onClick={() => nav('/app/customise')} style={{
            minHeight: 36, background: '#fff', color: C.deep,
            border: '1px solid ' + C.sky200, borderRadius: 8, padding: '7px 12px',
            fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
          }}>{t('mrb.cust.title')}</button>
        </div>
      )}

      <section style={{
        background: '#fff', border: '1px solid ' + C.line, borderRadius: 20,
        boxShadow: CARD_SHADOW, overflow: 'hidden',
      }}>
        <Banner banner={data.banner} />
        <div className="mrb-banner-body" style={{
          display: 'flex', gap: 20, alignItems: 'flex-start', padding: '0 24px 22px',
        }}>
          {data.photo_url ? (
            <img src={assetUrl(data.photo_url)} alt="" style={{
              width: 104, height: 104, borderRadius: '50%', objectFit: 'cover',
              boxShadow: '0 0 0 5px #fff', marginTop: -44, flexShrink: 0, display: 'block',
            }} />
          ) : (
            <span style={{
              width: 104, height: 104, borderRadius: '50%',
              background: data.avatar_hex || C.deep, color: '#fff',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontFamily: SERIF, fontWeight: 700, fontSize: 36,
              boxShadow: '0 0 0 5px #fff', marginTop: -44, flexShrink: 0,
            }}>{initials || '·'}</span>
          )}
          <div style={{ minWidth: 0, paddingTop: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <h1 className="mrb-h-name" style={{
              margin: 0, fontFamily: SERIF, fontSize: 30, fontWeight: 700, letterSpacing: '-0.01em',
            }}>{data.name}</h1>
            {data.class_name && (
              <span style={{
                alignSelf: 'flex-start', background: C.surface, color: C.slate,
                borderRadius: 999, padding: '4px 12px', fontSize: 12, fontWeight: 700,
              }}>{t('mrb.shelf.gradeN', { n: data.class_name })}</span>
            )}
            {data.bio && (
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: C.body }}>{data.bio}</p>
            )}
            {data.badges?.length > 0 && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 2 }}>
                {data.badges.slice(0, 4).map((b) => (
                  <span key={b.code} title={b.name} style={{
                    background: C.warnBg, color: C.warnFg, border: '1px solid ' + C.warnBorder,
                    borderRadius: 999, padding: '4px 11px', fontSize: 12, fontWeight: 700,
                  }}>{b.icon ? b.icon + ' ' : ''}{b.name}</span>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Two to a row, the same as the owner's own page. */}
      <div className="mrb-shelf-grid">
        {shelves.map(([key, labelKey, items]) => (
          <ShelfPanel key={key} title={t(labelKey)} items={items} nav={nav} t={t} />
        ))}
      </div>

      {data.reviews?.length > 0 && (
        <Panel title={t('mrb.pub.reviews')} count={data.reviews.length}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {data.reviews.map((r) => {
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
                        background: 'none', border: 0, padding: 0, fontFamily: SERIF,
                        fontSize: 16, fontWeight: 600, color: C.ink, textAlign: 'left',
                        cursor: edition ? 'pointer' : 'default',
                      }}
                    >{r.book_title || '—'}</button>
                    <Stars value={r.review.rating} />
                    {r.review.spoiler && (
                      <span style={{
                        background: '#EDE9FE', color: '#5B21B6', fontSize: 11,
                        fontWeight: 700, padding: '3px 9px', borderRadius: 999,
                      }}>{t('mrb.shelf.spoiler')}</span>
                    )}
                  </div>
                  <p style={{
                    margin: 0, fontSize: 14, lineHeight: 1.55, color: C.body,
                    whiteSpace: 'pre-wrap',
                  }}>{r.review.text}</p>
                </article>
              );
            })}
          </div>
        </Panel>
      )}

      {shelves.length === 0 && !data.reviews?.length && (
        <div style={{
          background: '#fff', border: '1px solid ' + C.line, borderRadius: 16,
          padding: '32px 24px', textAlign: 'center', color: C.dim, fontSize: 14,
        }}>{t('mrb.pub.nothingShared')}</div>
      )}

      {/* Said once, at the bottom, so a visitor knows the quiet parts are
          quiet by design rather than empty. */}
      <p style={{ margin: 0, fontSize: 12, color: C.mute, textAlign: 'center', lineHeight: 1.6 }}>
        {t('mrb.pub.privateNote')}
      </p>
    </div>
  );
}

function ShelfPanel({ title, items, nav, t }) {
  const [openId, setOpenId] = useState(null);
  const books = toShelfBooks(items);
  const current = books.find((b) => b.id === openId)?.item;
  return (
    <Panel title={title} count={items.length}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <Bookshelf books={books} label={title} height={150}
          value={openId} onValueChange={setOpenId} />
        {/* One line that cannot become two, as on the owner's own page:
            the title gives up width before anything wraps. */}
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
              <span style={{ flex: 1, minWidth: 0 }} />
              {current.edition_id && (
                <button onClick={() => nav(`/app/book/${current.edition_id}`)} style={{
                  minHeight: 36, background: C.brand, color: '#fff', border: 0,
                  borderRadius: 8, padding: '7px 14px', fontSize: 13, fontWeight: 700,
                  cursor: 'pointer', fontFamily: 'inherit',
                  flexShrink: 0, whiteSpace: 'nowrap',
                }}>{t('mrb.shelf.openBook')}</button>
              )}
            </>
          ) : (
            <span style={{ fontSize: 12, color: C.mute }}>{t('mrb.shelf.pullHint')}</span>
          )}
        </div>
      </div>
    </Panel>
  );
}

function Panel({ title, count, children }) {
  return (
    <section style={{
      background: '#fff', border: '1px solid ' + C.line, borderRadius: 16,
      boxShadow: CARD_SHADOW, padding: '18px 20px 20px',
      display: 'flex', flexDirection: 'column', gap: 12,
    }}>
      <h2 className="mrb-h-panel" style={{
        margin: 0, fontFamily: SERIF, fontSize: 20, fontWeight: 700,
        display: 'flex', alignItems: 'baseline', gap: 8,
      }}>
        {title}
        <span style={{ fontSize: 13, fontWeight: 600, color: C.mute }}>{count}</span>
      </h2>
      {children}
    </section>
  );
}

function Stars({ value }) {
  const pct = Math.max(0, Math.min(100, (Number(value) || 0) * 20));
  return (
    <span aria-label={String(value)} style={{ position: 'relative', fontSize: 13, lineHeight: 1 }}>
      <span style={{ color: C.line2 }}>★★★★★</span>
      <span style={{
        position: 'absolute', left: 0, top: 0, overflow: 'hidden',
        width: pct + '%', color: '#E8A33D', whiteSpace: 'nowrap',
      }}>★★★★★</span>
    </span>
  );
}

// The banner the owner chose. Its three colours arrive with the profile,
// resolved from the one table in models/profile.go that also validates what
// can be saved — so there is no second copy here to drift out of step.
function Banner({ banner }) {
  const bg = banner?.bg || C.sky100;
  const c1 = banner?.c1 || C.deep;
  const c2 = banner?.c2 || C.brand;
  const spines = [];
  for (let i = 0; i < 44; i++) {
    spines.push({
      w: 9 + ((i * 7) % 10),
      h: 44 + ((i * 13) % 56),
      c: i % 3 === 1 ? c2 : c1,
    });
  }
  return (
    <div aria-hidden="true" style={{
      height: 132, background: bg, borderBottom: '1px solid ' + bg,
      display: 'flex', alignItems: 'flex-end', gap: 3,
      padding: '0 18px', overflow: 'hidden',
    }}>
      {spines.map((s, i) => (
        <span key={i} style={{
          width: s.w, height: s.h, background: s.c,
          borderRadius: '2px 2px 0 0', flexShrink: 0,
        }} />
      ))}
    </div>
  );
}
