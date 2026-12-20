// Profil fotoları — the other end of a child uploading a picture of
// themselves.
//
// A photo a pupil sends does not appear on their profile. It waits here,
// visible to the pupil and to this desk and to nobody else, until somebody
// decides. That is the whole point of the queue: the alternative is a
// primary school where any child can put any image in front of the others.
//
// Rejecting asks for a reason, and the reason is sent to the pupil. "Qəbul
// edilmədi" on its own tells a ten-year-old nothing about what to do next.

import { useCallback, useEffect, useState } from 'react';
import api, { assetUrl } from '../../api/axios';
import { useTranslation } from '../../i18n/LanguageContext';
import { shell, ink, radius } from '../theme';
import { Pill, Btn, Alert, PageIntro, Chip } from '../components/StaffShell';

const TONE = {
  PENDING: { bg: '#FEF3C7', fg: '#92400E', key: 'staff.photos.pending' },
  APPROVED: { bg: '#DCFCE7', fg: '#166534', key: 'staff.photos.approved' },
  REJECTED: { bg: '#FFF1EE', fg: '#B4232A', key: 'staff.photos.rejected' },
};

export default function PhotoQueue() {
  const { t } = useTranslation();
  const [showAll, setShowAll] = useState(false);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(0);
  const [rejecting, setRejecting] = useState(0);
  const [reason, setReason] = useState('');

  const load = useCallback(() => {
    setLoading(true);
    api.get(`/moderation/photos${showAll ? '?state=all' : ''}`)
      .then((r) => { setRows(r.data || []); setFailed(false); })
      .catch(() => setFailed(true))
      .finally(() => setLoading(false));
  }, [showAll]);

  useEffect(load, [load]);

  const decide = async (userId, decision, why) => {
    setBusy(userId);
    try {
      await api.put(`/moderation/photos/${userId}`, { decision, reason: why || '' });
      setRejecting(0);
      setReason('');
      load();
    } catch { setFailed(true); }
    finally { setBusy(0); }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <PageIntro>{t('staff.photos.lead')}</PageIntro>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Chip on={!showAll} onClick={() => setShowAll(false)}>{t('staff.photos.showPending')}</Chip>
        <Chip on={showAll} onClick={() => setShowAll(true)}>{t('staff.photos.showAll')}</Chip>
      </div>

      {failed && <Alert>{t('msg.opFailed')}</Alert>}
      {loading && <PageIntro>{t('common.loading')}</PageIntro>}

      {!loading && rows.length === 0 && <Alert tone="done">{t('staff.photos.empty')}</Alert>}

      <div style={{
        display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 14,
      }}>
        {rows.map((r) => {
          const tone = TONE[r.status] || TONE.PENDING;
          return (
            <div key={r.user_id} style={{
              background: '#fff', border: '1px solid ' + shell.line, borderRadius: radius.card,
              padding: 14, display: 'flex', flexDirection: 'column', gap: 10,
            }}>
              <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                <img
                  src={assetUrl(r.photo_url)} alt=""
                  style={{
                    width: 72, height: 72, borderRadius: '50%', objectFit: 'cover',
                    border: '1px solid ' + shell.line, flexShrink: 0, background: shell.wash,
                  }}
                />
                <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <strong style={{ fontSize: 14, color: ink.text }}>{r.name || '—'}</strong>
                  <span style={{ fontSize: 12, color: ink.dim }}>{r.class_name || '—'}</span>
                  <Pill colors={{ bg: tone.bg, fg: tone.fg }}>{t(tone.key)}</Pill>
                </div>
              </div>

              {r.reason && (
                <div style={{ fontSize: 12, color: ink.dim, lineHeight: 1.5 }}>{r.reason}</div>
              )}

              {rejecting === r.user_id ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <label style={{ fontSize: 12, fontWeight: 700, color: ink.text }}>
                    {t('staff.photos.reason')}
                    <input
                      value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300}
                      placeholder={t('staff.photos.reasonHint')}
                      style={{
                        width: '100%', marginTop: 4, border: '1px solid ' + shell.control,
                        borderRadius: 8, padding: '8px 10px', fontSize: 13, fontFamily: 'inherit',
                      }}
                    />
                  </label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <Btn kind="dangerSolid" disabled={busy === r.user_id}
                      onClick={() => decide(r.user_id, 'reject', reason)}>
                      {t('staff.photos.reject')}
                    </Btn>
                    <Btn kind="secondary" onClick={() => { setRejecting(0); setReason(''); }}>
                      {t('common.cancel')}
                    </Btn>
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {r.status !== 'APPROVED' && (
                    <Btn disabled={busy === r.user_id} onClick={() => decide(r.user_id, 'approve')}>
                      {t('staff.photos.approve')}
                    </Btn>
                  )}
                  {r.status !== 'REJECTED' && (
                    <Btn kind="danger" disabled={busy === r.user_id}
                      onClick={() => { setRejecting(r.user_id); setReason(''); }}>
                      {t('staff.photos.reject')}
                    </Btn>
                  )}
                </div>
              )}

              {r.uploaded_at && (
                <div style={{ fontSize: 11, color: ink.dim }}>
                  {t('staff.photos.uploaded')} · {r.uploaded_at.slice(0, 10)}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
