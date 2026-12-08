// Dərslik sistemi ayarları — the school's own structure.
//
// Four screens behind the rail's one entry: the classes, the teachers who take
// them, the curriculum's subjects and the academic years everything is stamped
// with. All of it belongs to the school administration; a librarian does not
// decide who is in 4-A, so the endpoints behind these refuse them and the
// screens say so rather than pretending.

import { useCallback, useEffect, useMemo, useState } from 'react';
import api from '../../api/axios';
import { useTranslation } from '../../i18n/LanguageContext';
import { fmtDate } from '../../i18n/dates';
import { shell, ink, radius, font, pill, scrollRowStyle } from '../theme';
import { Card, Pill, Btn, Input, PasswordInput, Label, Alert, PageIntro } from '../components/StaffShell';
import { ScrollTable } from '../components/StaffTable';
import { Dialog } from './InventoryDialogs';
import { Toast } from './deskShared';

function useToast() {
  const [toast, setToast] = useState('');
  const say = useCallback((m) => { setToast(m); setTimeout(() => setToast(''), 2800); }, []);
  return [toast, say];
}

// Everything here is administration-only; when the API refuses, say why rather
// than leaving an empty table that looks like there is nothing to show.
function Denied({ t }) {
  return <Alert tone="approval">{t('staff.ds.adminOnly')}</Alert>;
}

/* --------------------------------------------------------------- classes */

// The branch column only earns its place once there is more than one branch —
// but then it is essential, because 4-A in Nəsimi and 4-A in Gəncə are
// different classes with the same name.
const CLS_COLS_1 = 'minmax(0,1fr) minmax(0,2fr) 110px 120px 150px';
const CLS_COLS_N = 'minmax(0,1fr) minmax(0,1fr) minmax(0,1.6fr) 100px 110px 140px';

export function SettingsClassrooms() {
  const { t } = useTranslation();
  const [rooms, setRooms] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [years, setYears] = useState([]);
  const [students, setStudents] = useState([]);
  const [branches, setBranches] = useState([]);
  const [editing, setEditing] = useState(null);
  const [denied, setDenied] = useState(false);
  const [toast, say] = useToast();
  const [key, setKey] = useState(0);
  const reload = () => setKey((k) => k + 1);

  useEffect(() => {
    let alive = true;
    api.get('/classrooms').then((r) => { if (alive) setRooms(r.data || []); })
      .catch((e) => { if (alive && e.response?.status === 403) setDenied(true); });
    api.get('/teachers').then((r) => { if (alive) setTeachers(r.data || []); }).catch(() => {});
    api.get('/academic-years').then((r) => { if (alive) setYears(r.data || []); }).catch(() => {});
    // The school's students, not the branch's class list: assigning a class is
    // an administration job and /class-list is a librarian's view of their own
    // branch, so a manager saw an empty picker on the screen built for them.
    api.get('/school-students').then((r) => { if (alive) setStudents(r.data || []); }).catch(() => {});
    api.get('/branches').then((r) => { if (alive) setBranches(r.data || []); }).catch(() => {});
    return () => { alive = false; };
  }, [key]);

  const multi = branches.length > 1;
  const cols = multi ? CLS_COLS_N : CLS_COLS_1;
  const branchName = (id) => branches.find((b) => b.id === id)?.name || '—';

  if (denied) return <Denied t={t} />;

  return (
    <>
      <PageIntro>{t('staff.ds.classSub')}</PageIntro>

      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <Btn onClick={() => setEditing({})} style={{ padding: '9px 14px' }}>
          {t('staff.ds.addClass')}
        </Btn>
      </div>

      <ScrollTable
        min={multi ? 860 : 760} columns={cols}
        head={[t('staff.ds.class'),
          ...(multi ? [t('manager.branch')] : []),
          t('staff.ds.teachers'), t('staff.ds.students'),
          t('staff.ds.year'), t('staff.col.actions')]}
        empty={rooms.length === 0 ? t('staff.ds.noClassrooms') : null}
      >
        {rooms.map((r) => (
          <div key={r.id} style={scrollRowStyle(cols)}>
            <strong>{r.label}</strong>
            {multi && (
              <span style={{ color: ink.body, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {branchName(r.branch_id)}
              </span>
            )}
            <span style={{ color: ink.body, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {r.teacher_names?.length ? r.teacher_names.join(', ') : '—'}
            </span>
            <span style={{ fontWeight: 700 }}>{r.student_count}</span>
            <span style={{ color: ink.dim }}>{r.academic_year?.label || '—'}</span>
            <span style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Btn kind="secondary" onClick={() => setEditing(r)}>{t('common.edit')}</Btn>
            </span>
          </div>
        ))}
      </ScrollTable>

      {editing && (
        <ClassroomDialog
          room={editing} teachers={teachers} years={years} students={students}
          branches={branches} t={t} say={say}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); reload(); }}
        />
      )}
      <Toast>{toast}</Toast>
    </>
  );
}

function ClassroomDialog({ room, teachers, years, students, branches, t, say, onClose, onSaved }) {
  const isNew = !room.id;
  const [grade, setGrade] = useState(room.grade || '');
  const [letter, setLetter] = useState(room.letter || '');
  const [yearId, setYearId] = useState(room.academic_year_id || '');
  // The branch is chosen, not guessed. It used to be taken from whichever
  // teacher happened to be first in the list — right only while the school has
  // one branch, and silently wrong the moment it has two.
  const [branchId, setBranchId] = useState(
    room.branch_id || (branches.length === 1 ? branches[0].id : ''),
  );
  const [picked, setPicked] = useState(
    () => new Set((room.teachers || []).map((x) => x.user_id)),
  );
  const [roster, setRoster] = useState(new Set());
  const [busy, setBusy] = useState(false);

  // Only people who belong to that branch can be in its class.
  const inBranch = (x) => !branchId || String(x.branch_id) === String(branchId);
  const branchTeachers = teachers.filter(inBranch);
  const branchStudents = students.filter(inBranch);

  useEffect(() => {
    if (!room.id) return;
    api.get(`/classrooms/${room.id}/students`)
      .then((r) => setRoster(new Set((r.data || []).map((s) => s.user_id))))
      .catch(() => {});
  }, [room.id]);

  const toggle = (set, setter) => (id) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id); else next.add(id);
    setter(next);
  };

  const save = async () => {
    setBusy(true);
    try {
      let id = room.id;
      if (isNew) {
        const { data } = await api.post('/classrooms', {
          branch_id: Number(branchId), grade: Number(grade),
          letter, academic_year_id: yearId ? Number(yearId) : null,
        });
        id = data.id;
      }
      await api.put(`/classrooms/${id}/teachers`, { teacher_ids: [...picked] });
      await api.put(`/classrooms/${id}/students`, {
        student_ids: [...roster], replace: true,
      });
      say(t('staff.inv.saved'));
      onSaved();
    } catch (e) {
      say(e.response?.data?.error || t('msg.opFailed'));
      setBusy(false);
    }
  };

  return (
    <Dialog title={isNew ? t('staff.ds.addClass') : t('staff.ds.editClass')} onClose={onClose} wide t={t}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 12 }}>
        {branches.length > 1 && (
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <Label>{t('manager.branch')}</Label>
            <select
              value={branchId}
              disabled={!isNew}
              onChange={(e) => {
                setBranchId(e.target.value);
                // The people were picked from the old branch and do not
                // belong to the new one.
                setPicked(new Set());
                setRoster(new Set());
              }}
              style={selectStyle}
            >
              <option value="">{t('staff.ds.pickBranch')}</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
            {!isNew && (
              <span style={{ fontSize: 11, color: ink.dim }}>{t('staff.ds.branchFixed')}</span>
            )}
          </label>
        )}
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <Label>{t('staff.tb.grade')}</Label>
          <Input type="number" min={1} value={grade} onChange={(e) => setGrade(e.target.value)} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <Label>{t('staff.ds.letter')}</Label>
          <Input value={letter} onChange={(e) => setLetter(e.target.value.toUpperCase())} maxLength={2} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <Label>{t('staff.ds.year')}</Label>
          <select value={yearId} onChange={(e) => setYearId(e.target.value)} style={selectStyle}>
            <option value="">{t('staff.ds.currentYear')}</option>
            {years.map((y) => <option key={y.id} value={y.id}>{y.label}</option>)}
          </select>
        </label>
      </div>

      {branches.length > 1 && !branchId ? (
        <Alert tone="action">{t('staff.ds.pickBranchFirst')}</Alert>
      ) : (
        <>
          <Picker label={t('staff.ds.teachers')} items={branchTeachers}
            idOf={(x) => x.user_id} nameOf={(x) => x.name}
            picked={picked} onToggle={toggle(picked, setPicked)} />

          <Picker label={t('staff.ds.students')} items={branchStudents}
            idOf={(x) => x.user_id} nameOf={(x) => x.name + (x.grade ? ` · ${x.grade}` : '')}
            picked={roster} onToggle={toggle(roster, setRoster)} tall />
        </>
      )}

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <Btn kind="secondary" onClick={onClose}>{t('common.cancel')}</Btn>
        <Btn onClick={save} disabled={busy || !grade || !branchId}>{t('common.save')}</Btn>
      </div>
    </Dialog>
  );
}

function Picker({ label, items, idOf, nameOf, picked, onToggle, tall }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <Label>{label} · {picked.size}</Label>
      <div style={{
        border: '1px solid ' + shell.border, borderRadius: radius.control,
        maxHeight: tall ? 190 : 130, overflowY: 'auto', padding: 8,
        display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(180px,1fr))', gap: 4,
      }}>
        {items.length === 0 && (
          <span style={{ fontSize: 12, color: ink.dim }}>—</span>
        )}
        {items.map((x) => {
          const id = idOf(x);
          const on = picked.has(id);
          return (
            <button key={id} onClick={() => onToggle(id)} style={{
              display: 'flex', alignItems: 'center', gap: 7, textAlign: 'left',
              background: on ? '#F1F8F7' : 'transparent',
              border: '1px solid ' + (on ? '#AFD4D4' : 'transparent'),
              borderRadius: radius.control, padding: '5px 8px',
              fontSize: 12.5, cursor: 'pointer', fontFamily: font.ui, color: ink.text,
            }}>
              <span style={{
                width: 15, height: 15, borderRadius: 4, flexShrink: 0,
                border: '1.5px solid ' + (on ? '#397D7D' : shell.control),
                background: on ? '#397D7D' : '#fff', color: '#fff',
                fontSize: 10, fontWeight: 800,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>{on ? '✓' : ''}</span>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {nameOf(x)}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------- teachers */

const T_COLS = 'minmax(0,1.4fr) minmax(0,1.6fr) minmax(0,1fr) 120px';

export function SettingsTeachers() {
  const { t } = useTranslation();
  const [teachers, setTeachers] = useState([]);
  const [rooms, setRooms] = useState([]);
  const [adding, setAdding] = useState(false);
  const [denied, setDenied] = useState(false);
  const [toast, say] = useToast();
  const [key, setKey] = useState(0);

  useEffect(() => {
    let alive = true;
    api.get('/teachers').then((r) => { if (alive) setTeachers(r.data || []); })
      .catch((e) => { if (alive && e.response?.status === 403) setDenied(true); });
    api.get('/classrooms').then((r) => { if (alive) setRooms(r.data || []); }).catch(() => {});
    return () => { alive = false; };
  }, [key]);

  // Which classes each teacher takes — the other half of the many-to-many.
  const classesOf = useMemo(() => {
    const m = {};
    rooms.forEach((r) => {
      (r.teachers || []).forEach((x) => {
        (m[x.user_id] = m[x.user_id] || []).push(r.label);
      });
    });
    return m;
  }, [rooms]);

  if (denied) return <Denied t={t} />;

  return (
    <>
      <PageIntro>{t('staff.ds.teacherSub')}</PageIntro>

      {/* This screen is about what a teacher *teaches*: which classes, which
          subject. Renaming one, moving them between branches, removing them or
          changing their role is staff administration, and lives with the rest
          of it. Saying so here is the other half of putting teachers on that
          screen — otherwise the two screens each do a bit and neither says
          where the rest is. */}
      <Alert tone="action">{t('staff.ds.alsoOnStaff')}</Alert>

      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <Btn onClick={() => setAdding(true)} style={{ padding: '9px 14px' }}>
          {t('staff.ds.addTeacher')}
        </Btn>
      </div>

      <ScrollTable
        min={720} columns={T_COLS}
        head={[t('staff.ds.name'), t('staff.ds.email'), t('staff.ds.classes'), t('staff.tb.subject')]}
        empty={teachers.length === 0 ? t('staff.ds.noTeachers') : null}
      >
        {teachers.map((x) => (
          <div key={x.user_id} style={scrollRowStyle(T_COLS)}>
            <strong>{x.name}</strong>
            <span style={{ color: ink.body, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {x.user?.email || '—'}
            </span>
            <span style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              {(classesOf[x.user_id] || []).map((l) => (
                <Pill key={l} colors={pill('pending')}>{l}</Pill>
              ))}
              {!(classesOf[x.user_id] || []).length && (
                <span style={{ color: ink.muted }}>—</span>
              )}
            </span>
            <span style={{ color: ink.dim }}>{x.subject || '—'}</span>
          </div>
        ))}
      </ScrollTable>

      {adding && (
        <TeacherDialog t={t} say={say}
          onClose={() => setAdding(false)}
          onSaved={() => { setAdding(false); setKey((k) => k + 1); }} />
      )}
      <Toast>{toast}</Toast>
    </>
  );
}

function TeacherDialog({ t, say, onClose, onSaved }) {
  const [form, setForm] = useState({ name: '', surname: '', email: '', password: '', subject: '' });
  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  // Ask for the school's branches rather than inferring them from the teachers
  // already in them — which could not work at all for the first teacher of a
  // new branch, the one case that matters.
  useEffect(() => {
    let alive = true;
    api.get('/branches').then((r) => {
      if (!alive) return;
      const bs = r.data || [];
      setBranches(bs);
      if (bs.length === 1) setBranchId(bs[0].id);
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  // Eight, as on Məktəb ayarları → İşçilər. This asked for six, so the same
  // school could hold teachers to a weaker password than librarians depending
  // on which screen happened to create them.
  const ready = form.name.trim() && form.email.trim() && form.password.length >= 8 && branchId;

  const save = async () => {
    setBusy(true);
    try {
      await api.post('/teachers', { ...form, branch_id: Number(branchId) });
      say(t('staff.ds.teacherAdded'));
      onSaved();
    } catch (e) {
      say(e.response?.data?.error || t('msg.opFailed'));
      setBusy(false);
    }
  };

  return (
    <Dialog title={t('staff.ds.addTeacher')} onClose={onClose} t={t}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 12 }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <Label>{t('staff.ss.givenName')}</Label>
          <Input value={form.name} onChange={set('name')} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <Label>{t('staff.ss.surname')}</Label>
          <Input value={form.surname} onChange={set('surname')} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <Label>{t('staff.ds.email')}</Label>
          <Input type="email" value={form.email} onChange={set('email')} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <Label>{t('staff.ds.password')}</Label>
          <PasswordInput value={form.password} onChange={set('password')} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <Label>{t('staff.tb.subject')}</Label>
          <Input value={form.subject} onChange={set('subject')} />
        </label>
        {branches.length > 1 && (
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <Label>{t('manager.branch')}</Label>
            <select value={branchId} onChange={(e) => setBranchId(e.target.value)} style={selectStyle}>
              <option value="">{t('staff.ds.pickBranch')}</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
        )}
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <Btn kind="secondary" onClick={onClose}>{t('common.cancel')}</Btn>
        <Btn onClick={save} disabled={busy || !ready}>{t('common.save')}</Btn>
      </div>
    </Dialog>
  );
}

/* -------------------------------------------------------------- subjects */

export function SettingsSubjects() {
  const { t } = useTranslation();
  const [subjects, setSubjects] = useState([]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [toast, say] = useToast();
  const [key, setKey] = useState(0);

  useEffect(() => {
    api.get('/subjects').then((r) => setSubjects(r.data || [])).catch(() => {});
  }, [key]);

  const add = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      await api.post('/subjects', { name: name.trim() });
      setName('');
      setKey((k) => k + 1);
    } catch (e) {
      say(e.response?.data?.error || t('msg.opFailed'));
    } finally { setBusy(false); }
  };

  const remove = async (s) => {
    try {
      await api.delete(`/subjects/${s.id}`);
      setKey((k) => k + 1);
    } catch (e) {
      say(e.response?.data?.code === 'IN_USE'
        ? t('staff.ds.subjectInUse', { n: e.response.data.count })
        : e.response?.data?.error || t('msg.opFailed'));
    }
  };

  return (
    <>
      <PageIntro>{t('staff.ds.subjectSub')}</PageIntro>
      <Card>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label style={{ flex: '1 1 220px', display: 'flex', flexDirection: 'column', gap: 4 }}>
            <Label>{t('staff.ds.subjectName')}</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') add(); }} />
          </label>
          <Btn onClick={add} disabled={busy || !name.trim()}>{t('common.addNew')}</Btn>
        </div>
      </Card>

      <div style={{
        background: '#fff', border: '1px solid ' + shell.border,
        borderRadius: radius.card, overflow: 'hidden',
      }}>
        {subjects.length === 0 && (
          <div style={{ padding: 24, textAlign: 'center', color: ink.dim, fontSize: 13 }}>
            {t('staff.ds.noSubjects')}
          </div>
        )}
        {subjects.map((s) => (
          <div key={s.id} style={{
            display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px',
            borderBottom: '1px solid ' + shell.rowLine, fontSize: 13, minHeight: 44,
          }}>
            <strong style={{ flex: 1 }}>{s.name}</strong>
            <span style={{ color: ink.dim, fontSize: 12 }}>
              {t('staff.ds.nTextbooks', { n: s.book_count || 0 })}
            </span>
            <Btn kind="danger" onClick={() => remove(s)}
              style={{ padding: '5px 10px', fontSize: 12 }}>{t('common.delete')}</Btn>
          </div>
        ))}
      </div>
      <Toast>{toast}</Toast>
    </>
  );
}

/* ----------------------------------------------------------------- years */

export function SettingsYears() {
  const { t } = useTranslation();
  const [years, setYears] = useState([]);
  const [form, setForm] = useState({ label: '', starts_on: '', ends_on: '' });
  const [busy, setBusy] = useState(false);
  const [toast, say] = useToast();
  const [key, setKey] = useState(0);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  useEffect(() => {
    api.get('/academic-years').then((r) => setYears(r.data || [])).catch(() => {});
  }, [key]);

  const add = async () => {
    setBusy(true);
    try {
      await api.post('/academic-years', { ...form, is_current: years.length === 0 });
      setForm({ label: '', starts_on: '', ends_on: '' });
      setKey((k) => k + 1);
    } catch (e) {
      say(e.response?.data?.error || t('msg.opFailed'));
    } finally { setBusy(false); }
  };

  const makeCurrent = async (y) => {
    try {
      await api.put(`/academic-years/${y.id}/current`);
      setKey((k) => k + 1);
    } catch (e) { say(e.response?.data?.error || t('msg.opFailed')); }
  };

  return (
    <>
      <PageIntro>{t('staff.ds.yearSub')}</PageIntro>
      <Card>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label style={{ flex: '1 1 160px', display: 'flex', flexDirection: 'column', gap: 4 }}>
            <Label>{t('staff.ds.yearLabel')}</Label>
            <Input value={form.label} onChange={set('label')} placeholder="2026/2027" />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <Label>{t('staff.ds.startsOn')}</Label>
            <Input type="date" value={form.starts_on} onChange={set('starts_on')} />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <Label>{t('staff.ds.endsOn')}</Label>
            <Input type="date" value={form.ends_on} onChange={set('ends_on')} />
          </label>
          <Btn onClick={add} disabled={busy || !form.label.trim()}>{t('common.addNew')}</Btn>
        </div>
      </Card>

      <div style={{
        background: '#fff', border: '1px solid ' + shell.border,
        borderRadius: radius.card, overflow: 'hidden',
      }}>
        {years.length === 0 && (
          <div style={{ padding: 24, textAlign: 'center', color: ink.dim, fontSize: 13 }}>
            {t('staff.ds.noYears')}
          </div>
        )}
        {years.map((y) => (
          <div key={y.id} style={{
            display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px',
            borderBottom: '1px solid ' + shell.rowLine, fontSize: 13, minHeight: 44,
          }}>
            <strong style={{ minWidth: 90 }}>{y.label}</strong>
            <span style={{ flex: 1, color: ink.dim }}>
              {y.starts_on && y.ends_on
                ? `${fmtDate(y.starts_on)} — ${fmtDate(y.ends_on)}` : '—'}
            </span>
            {y.is_current
              ? <Pill colors={pill('active')}>{t('staff.ds.current')}</Pill>
              : (
                <Btn kind="secondary" onClick={() => makeCurrent(y)}
                  style={{ padding: '5px 10px', fontSize: 12 }}>
                  {t('staff.ds.makeCurrent')}
                </Btn>
              )}
          </div>
        ))}
      </div>

      <RolloverPanel years={years} t={t} say={say} onDone={() => setKey((k) => k + 1)} />

      <Toast>{toast}</Toast>
    </>
  );
}

/* ------------------------------------------- promoting the school a year */

// Yeni dərs ilinə keçid — 7-A becomes 8-A, and the top year leaves.
//
// This is the one action in the system that cannot be undone from a screen, so
// it is deliberately two steps: a preview that changes nothing and names every
// class, and a confirm that is disabled until the preview has been read. The
// server enforces the same thing — it refuses a write with no `confirm` — so a
// direct API call cannot skip what the screen insists on either.
//
// It creates next year's classrooms rather than renaming this year's, which is
// what keeps the textbook ledger honest: movements are keyed on classroom, so
// renaming would rewrite the history of a class that no longer exists.
function RolloverPanel({ years, t, say, onDone }) {
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [finalGrade, setFinalGrade] = useState('11');
  const [plan, setPlan] = useState(null);
  const [busy, setBusy] = useState(false);

  // The current year is what a school promotes out of, so it is the default.
  useEffect(() => {
    if (!fromId && years.length > 0) {
      const cur = years.find((y) => y.is_current) || years[0];
      setFromId(String(cur.id));
    }
  }, [years, fromId]);

  // Any edit to the inputs invalidates a preview that is on screen: confirming
  // a plan that was built from different years is exactly the mistake this
  // two-step shape exists to prevent.
  const change = (setter) => (e) => { setter(e.target.value); setPlan(null); };

  const preview = async () => {
    setBusy(true);
    try {
      const r = await api.get('/academic-years/rollover/preview', {
        params: { from_year_id: fromId, to_year_id: toId, final_grade: finalGrade || 11 },
      });
      setPlan(r.data);
    } catch (e) {
      say(e.response?.data?.error || e.response?.data || t('msg.opFailed'));
    } finally { setBusy(false); }
  };

  const apply = async () => {
    setBusy(true);
    try {
      const r = await api.post('/academic-years/rollover', {
        from_year_id: Number(fromId), to_year_id: Number(toId),
        final_grade: Number(finalGrade) || 11,
        confirm: true, make_current: true,
      });
      say(t('staff.ds.rollDone', {
        promoted: r.data?.promoted ?? 0, graduated: r.data?.graduated ?? 0,
      }));
      setPlan(null);
      onDone();
    } catch (e) {
      say(e.response?.data?.error || t('msg.opFailed'));
    } finally { setBusy(false); }
  };

  if (years.length < 2) {
    return (
      <Card>
        <strong style={{ fontSize: 13 }}>{t('staff.ds.rollTitle')}</strong>
        <div style={{ fontSize: 13, color: ink.dim }}>{t('staff.ds.rollNeedsTwo')}</div>
      </Card>
    );
  }

  return (
    <Card>
      <strong style={{ fontSize: 13 }}>{t('staff.ds.rollTitle')}</strong>
      <div style={{ fontSize: 13, color: ink.body }}>{t('staff.ds.rollSub')}</div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <label style={{ flex: '1 1 150px', display: 'flex', flexDirection: 'column', gap: 4 }}>
          <Label>{t('staff.ds.rollFrom')}</Label>
          <select value={fromId} onChange={change(setFromId)} style={selectStyle}>
            {years.map((y) => <option key={y.id} value={y.id}>{y.label}</option>)}
          </select>
        </label>
        <label style={{ flex: '1 1 150px', display: 'flex', flexDirection: 'column', gap: 4 }}>
          <Label>{t('staff.ds.rollTo')}</Label>
          <select value={toId} onChange={change(setToId)} style={selectStyle}>
            <option value="">{t('staff.ds.rollPick')}</option>
            {years.filter((y) => String(y.id) !== String(fromId))
              .map((y) => <option key={y.id} value={y.id}>{y.label}</option>)}
          </select>
        </label>
        <label style={{ width: 120, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <Label>{t('staff.ds.rollFinalGrade')}</Label>
          <Input type="number" min={1} max={13} value={finalGrade}
            onChange={change(setFinalGrade)} />
        </label>
        <Btn kind="secondary" onClick={preview} disabled={busy || !toId}>
          {t('staff.ds.rollPreview')}
        </Btn>
      </div>

      {plan && (
        <div style={{
          border: '1px solid ' + shell.border, borderRadius: radius.card,
          overflow: 'hidden', marginTop: 4,
        }}>
          <div style={{
            padding: '10px 14px', background: shell.headerBg,
            borderBottom: '1px solid ' + shell.border, fontSize: 13, fontWeight: 700,
          }}>
            {t('staff.ds.rollPlanHead', {
              from: plan.from_year, to: plan.to_year,
              promoted: plan.promoted, graduating: plan.graduating,
            })}
          </div>

          {plan.already_has_classes && (
            <div style={{ padding: '10px 14px', fontSize: 12, color: '#B4232A' }}>
              {t('staff.ds.rollAlready')}
            </div>
          )}

          {plan.classes.map((c) => (
            <div key={c.classroom_id} style={{
              display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
              padding: '9px 14px', borderTop: '1px solid ' + shell.rowLine, fontSize: 13,
            }}>
              <strong style={{ minWidth: 110 }}>
                {c.graduates ? t('staff.ds.rollGraduates', { from: c.from }) : `${c.from} → ${c.to}`}
              </strong>
              <span style={{ color: ink.dim }}>
                {t('staff.mem.cardStudents', { n: c.student_count })}
              </span>
              <span style={{ flex: 1 }} />
              {c.outstanding > 0 && (
                <Pill colors={pill('overdue')}>
                  {t('staff.ds.rollOutstanding', { n: c.outstanding })}
                </Pill>
              )}
            </div>
          ))}

          <div style={{
            display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
            padding: '10px 14px', borderTop: '1px solid ' + shell.border,
          }}>
            <span style={{ fontSize: 12, color: '#92400E' }}>{t('staff.ds.rollWarning')}</span>
            <span style={{ flex: 1 }} />
            <Btn onClick={apply} disabled={busy || plan.classes.length === 0}>
              {t('staff.ds.rollApply')}
            </Btn>
          </div>
        </div>
      )}
    </Card>
  );
}

const selectStyle = {
  width: '100%', border: '1px solid ' + shell.control, borderRadius: radius.control,
  padding: '8px 10px', fontSize: 13, background: '#fff', fontFamily: 'inherit',
};
