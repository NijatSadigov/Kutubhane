// Profili fərdiləşdir — board 3 of the profile design.
//
// Four decisions: what the avatar looks like, which banner sits behind it,
// who may open the profile at all, and what those people then see. The
// preview on the left answers them live, and switches between "me" and "a
// classmate" — which is the only honest way to show that a photo waiting to
// be checked is not yet a photo anyone else sees.
//
// The palette and the banner list come from the server, not from a copy kept
// here: the same table validates what is saved, so the two cannot drift.

import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api, { assetUrl } from '../../api/axios';
import { AuthContext } from '../../context/AuthContext';
import { useTranslation } from '../../i18n/LanguageContext';
import { useSchoolLabel } from '../useSchoolLabel';
import { refreshProfileLook } from '../useProfileLook';
import { Toast } from '../components/primitives';
import { C, SERIF, CARD_SHADOW } from '../shelfTheme';

const VISIBILITIES = ['PRIVATE', 'CLASS', 'SCHOOL'];

const TOGGLES = [
  ['show_reading', 'mrb.cust.showReading'],
  ['show_favorites', 'mrb.cust.showFavorites'],
  ['show_reviews', 'mrb.cust.showReviews'],
  ['show_want', 'mrb.cust.showWant'],
  ['show_finished', 'mrb.cust.showFinished'],
];

export default function ProfileCustomise() {
  const { t } = useTranslation();
  const { user } = useContext(AuthContext);
  const nav = useNavigate();
  const school = useSchoolLabel();

  const [settings, setSettings] = useState(null);
  const [colors, setColors] = useState({});
  const [banners, setBanners] = useState([]);
  const [asVisitor, setAsVisitor] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const fileRef = useRef(null);

  const say = useCallback((m) => { setToast(m); setTimeout(() => setToast(''), 2600); }, []);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/profile/settings');
      setSettings(data.settings);
      setColors(data.colors || {});
      setBanners(data.banners || []);
    } catch { say(t('msg.opFailed')); }
  }, [say, t]);

  useEffect(() => { load(); }, [load]);

  const name = user?.student?.name || user?.librarian?.name || user?.manager?.name || user?.email || '';
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const grade = user?.student?.grade
    ? user.student.grade + (user.student.class_group ? '-' + user.student.class_group : '')
    : '';

  if (!settings) {
    return <div style={{ padding: 60, textAlign: 'center', color: C.mute }}>{t('common.loading')}</div>;
  }

  const patch = (next) => setSettings((s) => ({ ...s, ...next }));

  const save = async () => {
    setBusy(true);
    try {
      await api.put('/profile/settings', {
        avatar_color: settings.avatar_color,
        banner_key: settings.banner_key,
        visibility: settings.visibility,
        show_reading: settings.show_reading,
        show_favorites: settings.show_favorites,
        show_reviews: settings.show_reviews,
        show_want: settings.show_want,
        show_finished: settings.show_finished,
      });
      // The top bar shows the same avatar and caches it; tell it to look again.
      refreshProfileLook();
      nav('/app/shelf');
    } catch (e) {
      say(e.response?.data?.code === 'BANNER_LOCKED'
        ? t('mrb.cust.bannerLocked') : t('msg.opFailed'));
      setBusy(false);
    }
  };

  const upload = async (file) => {
    if (!file) return;
    setBusy(true);
    const form = new FormData();
    form.append('file', file);
    try {
      const { data } = await api.post('/profile/photo', form);
      setSettings(data);
      refreshProfileLook();
      say(t('mrb.cust.photoSent'));
    } catch (e) {
      const code = e.response?.data?.code;
      say(code === 'TOO_LARGE' ? t('mrb.cust.photoTooBig')
        : code === 'BAD_TYPE' ? t('mrb.cust.photoBadType')
          : t('msg.opFailed'));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const clearPhoto = async () => {
    setBusy(true);
    try {
      const { data } = await api.delete('/profile/photo');
      setSettings(data);
      refreshProfileLook();
    } catch { say(t('msg.opFailed')); }
    finally { setBusy(false); }
  };

  const hex = colors[settings.avatar_color] || C.deep;
  const banner = banners.find((b) => b.key === settings.banner_key) || banners[0];

  // What the preview shows. A photo still being checked is shown to the
  // reader and hidden from the classmate view — the same rule the server
  // applies, said visually.
  const photoShown = settings.photo_status === 'APPROVED'
    || (settings.photo_status === 'PENDING' && !asVisitor);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <header style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <h1 style={{
          margin: 0, fontFamily: SERIF, fontSize: 30, fontWeight: 700, letterSpacing: '-0.01em',
        }}>{t('mrb.cust.title')}</h1>
        <p style={{ margin: 0, fontSize: 14, color: C.body }}>{t('mrb.cust.lead')}</p>
      </header>

      <div style={{
        background: '#fff', border: '1px solid ' + C.line, borderRadius: 20,
        boxShadow: CARD_SHADOW, display: 'flex', flexWrap: 'wrap', overflow: 'hidden',
      }}>
        {/* ------------------------------------------------------ preview */}
        <div style={{
          flex: '1 1 320px', minWidth: 0, borderRight: '1px solid ' + C.line,
          padding: 24, display: 'flex', flexDirection: 'column', gap: 14,
        }}>
          <div style={{
            border: '1px solid ' + C.line, borderRadius: 16, overflow: 'hidden',
          }}>
            <PreviewBanner banner={banner} />
            <div style={{ padding: '0 18px 18px', display: 'flex', gap: 14, alignItems: 'flex-start' }}>
              {photoShown && settings.photo_url ? (
                <img
                  src={assetUrl(settings.photo_url)} alt=""
                  style={{
                    width: 84, height: 84, borderRadius: '50%', objectFit: 'cover',
                    border: '4px solid #fff', marginTop: -34, flexShrink: 0,
                  }}
                />
              ) : (
                <span style={{
                  width: 84, height: 84, borderRadius: '50%', background: hex, color: '#fff',
                  border: '4px solid #fff', marginTop: -34, flexShrink: 0,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontFamily: SERIF, fontSize: 28, fontWeight: 700,
                }}>{initials || '·'}</span>
              )}
              <div style={{ paddingTop: 10, minWidth: 0 }}>
                <div style={{ fontFamily: SERIF, fontSize: 20, fontWeight: 700 }}>{name}</div>
                <div style={{ fontSize: 12, color: C.dim }}>
                  {[user?.email ? '@' + user.email.split('@')[0] : '', grade && t('mrb.shelf.gradeN', { n: grade })]
                    .filter(Boolean).join(' · ')}
                </div>
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <ViewBtn on={!asVisitor} onClick={() => setAsVisitor(false)}>{t('mrb.cust.asMe')}</ViewBtn>
            <ViewBtn on={asVisitor} onClick={() => setAsVisitor(true)}>{t('mrb.cust.asClassmate')}</ViewBtn>
          </div>
          <p style={{ margin: 0, fontSize: 12, lineHeight: 1.6, color: C.dim }}>
            {t('mrb.cust.photoNote')}
          </p>
        </div>

        {/* ------------------------------------------------------ choices */}
        <div style={{
          flex: '999 1 520px', minWidth: 0, padding: '24px 28px',
          display: 'flex', flexDirection: 'column', gap: 28,
        }}>
          {/* ---------------------------------------------------- avatar */}
          <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <H2>{t('mrb.cust.avatar')}</H2>
            <div role="radiogroup" aria-label={t('mrb.cust.initialsColor')} style={{
              display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center',
            }}>
              <span style={{ fontSize: 13, color: C.body, marginRight: 4 }}>
                {t('mrb.cust.initialsColor')}
              </span>
              {Object.entries(colors).map(([key, value]) => {
                const on = settings.avatar_color === key;
                return (
                  <button
                    key={key} role="radio" aria-checked={on}
                    aria-label={t('mrb.cust.color.' + key)}
                    onClick={() => patch({ avatar_color: key })}
                    style={{
                      width: 44, height: 44, borderRadius: '50%', background: value, color: '#fff',
                      border: '3px solid ' + (on ? '#fff' : 'transparent'),
                      boxShadow: on ? '0 0 0 2px ' + C.deep : '0 0 0 1px ' + C.line,
                      fontSize: 12, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit',
                    }}
                  >{initials || '·'}</button>
                );
              })}
            </div>

            <div style={{
              display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center',
              border: '1px dashed ' + C.line2, borderRadius: 12, padding: 14,
            }}>
              <button
                onClick={() => fileRef.current?.click()} disabled={busy}
                style={{
                  minHeight: 44, background: '#fff', color: C.slate,
                  border: '1px solid ' + C.line, padding: '9px 14px', borderRadius: 8,
                  fontSize: 13, fontWeight: 700, cursor: busy ? 'not-allowed' : 'pointer',
                  fontFamily: 'inherit',
                }}
              >{t('mrb.cust.uploadPhoto')}</button>
              <input
                ref={fileRef} type="file" accept="image/jpeg,image/png" hidden
                onChange={(e) => upload(e.target.files?.[0])}
              />
              <span style={{ flex: '1 1 240px', fontSize: 12, lineHeight: 1.5, color: C.dim }}>
                {t('mrb.cust.uploadHint')}
              </span>
            </div>

            {settings.photo_status === 'PENDING' && (
              <StatusBar bg={C.warnBg} border={C.warnBorder} fg={C.warnFg}
                action={t('mrb.cust.withdraw')} onAction={clearPhoto} busy={busy}>
                {t('mrb.cust.photoPending')}
              </StatusBar>
            )}
            {settings.photo_status === 'APPROVED' && (
              <StatusBar bg="#DCFCE7" border="#BBF7D0" fg="#166534"
                action={t('mrb.cust.backToInitials')} onAction={clearPhoto} busy={busy}>
                {t('mrb.cust.photoApproved')}
              </StatusBar>
            )}
            {settings.photo_status === 'REJECTED' && (
              <StatusBar bg={C.coralBg} border={C.coralBorder} fg={C.coralFg}
                action={t('mrb.cust.backToInitials')} onAction={clearPhoto} busy={busy}>
                {settings.photo_reason
                  ? t('mrb.cust.photoRejectedWhy', { reason: settings.photo_reason })
                  : t('mrb.cust.photoRejected')}
              </StatusBar>
            )}
          </section>

          {/* ---------------------------------------------------- banner */}
          <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <H2>{t('mrb.cust.banner')}</H2>
              <p style={{ margin: '4px 0 0', fontSize: 12, color: C.dim }}>
                {t('mrb.cust.bannerNote')}
              </p>
            </div>
            <div role="radiogroup" aria-label={t('mrb.cust.banner')} style={{
              display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 10,
            }}>
              {banners.map((b) => {
                const on = settings.banner_key === b.key;
                return (
                  <button
                    key={b.key} role="radio" aria-checked={on} disabled={b.locked}
                    onClick={() => patch({ banner_key: b.key })}
                    title={b.locked ? t('mrb.cust.lockedBy', { badge: t('mrb.badge.' + b.badge + '.name') }) : ''}
                    style={{
                      padding: 0, borderRadius: 12, overflow: 'hidden', background: '#fff',
                      border: '2px solid ' + (on ? C.brand : C.line), textAlign: 'left',
                      opacity: b.locked ? 0.55 : 1,
                      cursor: b.locked ? 'not-allowed' : 'pointer', fontFamily: 'inherit',
                    }}
                  >
                    <PreviewBanner banner={b} small />
                    <span style={{
                      display: 'block', padding: '7px 9px', fontSize: 12, fontWeight: 700,
                      color: C.slate, lineHeight: 1.35,
                    }}>
                      {t('mrb.cust.bannerName.' + b.key)}
                      <span style={{ display: 'block', fontSize: 11, fontWeight: 600, color: C.dim }}>
                        {b.locked
                          ? t('mrb.cust.lockedBy', { badge: t('mrb.badge.' + b.badge + '.name') })
                          : (b.key === 'shelf' ? t('mrb.cust.bannerDefault') : '')}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* ------------------------------------------------ visibility */}
          <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <H2>{t('mrb.cust.whoCanSee')}</H2>
            <div role="radiogroup" aria-label={t('mrb.cust.whoCanSee')} style={{
              display: 'flex', flexDirection: 'column', gap: 8,
            }}>
              {VISIBILITIES.map((v) => {
                const on = settings.visibility === v;
                const label = v === 'CLASS' && grade
                  ? t('mrb.cust.visClassN', { n: grade })
                  : v === 'SCHOOL' && school.label
                    ? t('mrb.cust.visSchoolN', { name: school.label })
                    : t('mrb.cust.vis' + v[0] + v.slice(1).toLowerCase());
                return (
                  <button
                    key={v} role="radio" aria-checked={on} onClick={() => patch({ visibility: v })}
                    style={{
                      display: 'flex', gap: 12, alignItems: 'flex-start', textAlign: 'left',
                      padding: '12px 14px', borderRadius: 12, cursor: 'pointer',
                      border: '1px solid ' + (on ? C.brand : C.line),
                      background: on ? C.tint : '#fff', fontFamily: 'inherit',
                    }}
                  >
                    <Radio on={on} />
                    <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <span style={{ fontSize: 14, fontWeight: 700, color: C.ink }}>{label}</span>
                      <span style={{ fontSize: 12, lineHeight: 1.5, color: C.body }}>
                        {t('mrb.cust.visDesc' + v[0] + v.slice(1).toLowerCase())}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
            <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: C.dim }}>
              {t('mrb.cust.staffAlways')}
            </p>
          </section>

          {/* --------------------------------------------------- toggles */}
          <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <H2>{t('mrb.cust.whatVisitorsSee')}</H2>
            {TOGGLES.map(([key, labelKey]) => (
              <div key={key} style={{
                display: 'flex', alignItems: 'center', gap: 12, padding: '8px 0',
                borderBottom: '1px solid ' + C.surface,
              }}>
                <span style={{ flex: 1, fontSize: 14, color: C.slate }}>{t(labelKey)}</span>
                <Switch on={!!settings[key]} label={t(labelKey)}
                  onClick={() => patch({ [key]: !settings[key] })} />
              </div>
            ))}
            <p style={{
              margin: 0, display: 'flex', gap: 8, alignItems: 'flex-start', background: C.surface,
              borderRadius: 10, padding: '10px 12px', fontSize: 12, lineHeight: 1.5, color: C.body,
            }}>{t('mrb.cust.neverShown')}</p>
          </section>
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 10 }}>
        <button onClick={() => nav('/app/shelf')} style={{
          minHeight: 44, background: '#fff', color: C.slate, border: '1px solid ' + C.line,
          padding: '9px 16px', borderRadius: 8, fontSize: 13, fontWeight: 700,
          cursor: 'pointer', fontFamily: 'inherit',
        }}>{t('common.cancel')}</button>
        <button onClick={save} disabled={busy} style={{
          minHeight: 44, background: C.brand, color: '#fff', border: '1px solid ' + C.brand,
          padding: '9px 16px', borderRadius: 8, fontSize: 13, fontWeight: 700,
          cursor: busy ? 'not-allowed' : 'pointer', opacity: busy ? 0.6 : 1, fontFamily: 'inherit',
        }}>{t('common.save')}</button>
      </div>

      <Toast message={toast} />
    </div>
  );
}

/* --------------------------------------------------------------- pieces */

function PreviewBanner({ banner, small }) {
  if (!banner) return null;
  const h = small ? 48 : 96;
  const spines = [];
  for (let i = 0; i < (small ? 10 : 26); i++) {
    spines.push({
      w: small ? 7 + (i * 5) % 4 : 9 + (i * 7) % 10,
      h: (small ? 26 : 34) + (i * 13) % (small ? 14 : 34),
      c: i % 3 === 1 ? banner.c2 : banner.c1,
    });
  }
  return (
    <span aria-hidden="true" style={{
      display: 'flex', alignItems: 'flex-end', gap: small ? 2 : 3, height: h,
      padding: small ? '0 8px' : '0 16px', background: banner.bg, overflow: 'hidden',
    }}>
      {spines.map((s, i) => (
        <span key={i} style={{
          width: s.w, height: s.h, background: s.c, borderRadius: '2px 2px 0 0', flexShrink: 0,
        }} />
      ))}
    </span>
  );
}

function H2({ children }) {
  return <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: C.slate }}>{children}</h2>;
}

function ViewBtn({ on, onClick, children }) {
  return (
    <button onClick={onClick} style={{
      minHeight: 44, padding: '8px 14px', borderRadius: 8, fontSize: 13, fontWeight: 700,
      border: '1px solid ' + (on ? C.brand : C.line), background: on ? C.tint : '#fff',
      color: on ? C.deep : C.slate, cursor: 'pointer', fontFamily: 'inherit',
    }}>{children}</button>
  );
}

function Radio({ on }) {
  return (
    <span aria-hidden="true" style={{
      width: 18, height: 18, borderRadius: '50%', boxSizing: 'border-box', padding: 3,
      border: '2px solid ' + (on ? C.brand : C.line2), flexShrink: 0, marginTop: 2,
    }}>
      <span style={{
        display: 'block', width: '100%', height: '100%', borderRadius: '50%',
        background: on ? C.brand : 'transparent',
      }} />
    </span>
  );
}

function Switch({ on, label, onClick }) {
  return (
    <button
      role="switch" aria-checked={on} aria-label={label} onClick={onClick}
      style={{
        width: 48, height: 28, borderRadius: 999, border: 0, padding: 3, cursor: 'pointer',
        background: on ? C.brand : C.line2, display: 'flex',
        justifyContent: on ? 'flex-end' : 'flex-start',
      }}
    >
      <span style={{
        width: 22, height: 22, borderRadius: '50%', background: '#fff',
        boxShadow: '0 1px 2px rgba(15,23,42,.2)',
      }} />
    </button>
  );
}

function StatusBar({ bg, border, fg, children, action, onAction, busy }) {
  return (
    <div style={{
      display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', background: bg,
      border: '1px solid ' + border, borderRadius: 10, padding: '10px 12px',
      fontSize: 13, fontWeight: 600, color: fg,
    }}>
      {children}
      {action && (
        <button onClick={onAction} disabled={busy} style={{
          marginLeft: 'auto', minHeight: 36, background: 'transparent', border: 0,
          color: fg, fontSize: 13, fontWeight: 800, cursor: busy ? 'not-allowed' : 'pointer',
          fontFamily: 'inherit',
        }}>{action}</button>
      )}
    </div>
  );
}
