// Məktəb ayarları — branches, staff, and (for a platform admin) schools.
//
// This is the console's replacement for what only the old /admin and /manager
// dashboards could do: create a school, add a branch, add a librarian or a
// school administrator. Until it existed, retiring those dashboards would have
// taken a platform admin's only way to provision anything.
//
// ONE SCREEN, TWO API SURFACES. A platform admin and a school administrator do
// the same things through different endpoints — /admin/* works across every
// school and takes a school_id, /manager/* is pinned to the caller's own
// school and does not. The shape of what comes back is identical, so the
// difference is confined to the small `ops` adapter below rather than spread
// through the markup.
//
// The server decides scope either way: a manager's school comes from their
// identity, never from anything this screen sends.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useContext } from 'react';
import api from '../../api/axios';
import { AuthContext } from '../../context/AuthContext';
import { useTranslation } from '../../i18n/LanguageContext';
import { shell, ink, radius, pill } from '../theme';
import {
  Kpi, KpiRow, Pill, Btn, Input, PasswordInput, Alert, PageIntro, Table, Row, Label,
} from '../components/StaffShell';

// The two endpoint families, behind one set of names.
function opsFor(isAdmin) {
  if (isAdmin) {
    return {
      load: () => api.get('/admin/school').then((r) => r.data || []),
      createSchool: (body) => api.post('/admin/school', body),
      updateSchool: (id, body) => api.put(`/admin/school/${id}`, body),
      createBranch: (body) => api.post('/admin/branch', body),
      renameBranch: (id, body) => api.put(`/admin/branch/${id}`, body),
      deleteBranch: (id) => api.delete(`/admin/branch/${id}`),
      addLibrarian: (body) => api.post('/admin/librarian', body),
      updateLibrarian: (id, body) => api.put(`/admin/librarian/${id}`, body),
      removeLibrarian: (id) => api.delete(`/admin/librarian/${id}`),
      addManager: (body) => api.post('/admin/manager', body),
      updateManager: (id, body) => api.put(`/admin/manager/${id}`, body),
      removeManager: (id) => api.delete(`/admin/manager/${id}`),
      // Teachers are the one staff kind whose endpoints are not split into an
      // /admin and a /manager family: they are school-scoped for everyone, and
      // a platform admin names the school in the query. Hence the schoolID
      // first argument, which the manager adapter below ignores.
      listTeachers: (schoolID) => api.get('/teachers', { params: { school_id: schoolID } })
        .then((r) => (Array.isArray(r.data) ? r.data : [])),
      addTeacher: (schoolID, body) => api.post('/teachers', body, { params: { school_id: schoolID } }),
      updateTeacher: (schoolID, id, body) => api.put(`/teachers/${id}`, body, { params: { school_id: schoolID } }),
      removeTeacher: (schoolID, id) => api.delete(`/teachers/${id}`, { params: { school_id: schoolID } }),
      // Moving somebody between roles. Platform admin only — see
      // handlers/staffpeople.go for why a school administrator does not get
      // to promote a colleague to their own level.
      changeRole: (id, body) => api.put(`/admin/staff/${id}/role`, body),
      // DELETE /admin/school/:id has no guard of its own — it leans on the
      // database's cascades, so one click on a populated school takes every
      // branch, reader and loan with it. The screen only offers it on a school
      // that is already empty; see the note under the table.
      deleteSchool: (id) => api.delete(`/admin/school/${id}`),
    };
  }
  return {
    // One school, returned as an object; wrapped so the rest of the screen
    // does not care which role it is serving.
    load: () => api.get('/manager/school').then((r) => (r.data ? [r.data] : [])),
    createSchool: null,
    // The caller's own school, which the server takes from their identity —
    // hence no id in the path, and the one the screen holds is ignored.
    updateSchool: (_id, body) => api.put('/manager/school', body),
    createBranch: (body) => api.post('/manager/branch', { name: body.name }),
    renameBranch: (id, body) => api.put(`/manager/branch/${id}`, body),
    deleteBranch: (id) => api.delete(`/manager/branch/${id}`),
    addLibrarian: (body) => api.post('/manager/librarian', {
      name: body.name, email: body.email, password: body.password, branch_id: body.branch_id,
    }),
    updateLibrarian: (id, body) => api.put(`/manager/librarian/${id}`, {
      name: body.name, branch_id: body.branch_id,
    }),
    removeLibrarian: (id) => api.delete(`/manager/librarian/${id}`),
    // A school administrator does not provision or edit other administrators;
    // that is the platform admin's.
    addManager: null,
    updateManager: null,
    removeManager: null,
    // The school is the caller's, from their identity; the first argument is
    // accepted and discarded so the two adapters have one shape.
    listTeachers: () => api.get('/teachers').then((r) => (Array.isArray(r.data) ? r.data : [])),
    addTeacher: (_schoolID, body) => api.post('/teachers', body),
    updateTeacher: (_schoolID, id, body) => api.put(`/teachers/${id}`, body),
    removeTeacher: (_schoolID, id) => api.delete(`/teachers/${id}`),
    changeRole: null,
    deleteSchool: null,
  };
}

export function SchoolBranches() { return <Screen tab="branches" />; }
export function SchoolStaff() { return <Screen tab="staff" />; }
export function SchoolList() { return <Screen tab="schools" />; }

function Screen({ tab }) {
  const { t } = useTranslation();
  const { user } = useContext(AuthContext);
  const isAdmin = user?.role === 'admin';
  const ops = useMemo(() => opsFor(isAdmin), [isAdmin]);

  const [schools, setSchools] = useState(null);
  const [teachers, setTeachers] = useState([]);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');

  const say = useCallback((m) => { setToast(m); setTimeout(() => setToast(''), 2800); }, []);

  const load = useCallback(() => {
    ops.load()
      .then(async (list) => {
        setSchools(list);
        setFailed(false);
        // Teachers come from a school-scoped endpoint, one school at a time,
        // so an admin looking at several schools makes several calls. They are
        // not fatal to the screen: a failure here leaves the teacher table
        // empty and the rest of the page working, because branches and
        // librarians are the reason most people open it.
        try {
          const lists = await Promise.all(list.map((s) => ops.listTeachers(s.id)));
          setTeachers(lists.flatMap((ts, i) => ts.map((x) => ({
            ...x, schoolName: list[i].name, schoolID: list[i].id,
          }))));
        } catch {
          setTeachers([]);
        }
      })
      .catch(() => setFailed(true));
  }, [ops]);
  useEffect(() => { load(); }, [load]);

  const act = async (fn, okMsg) => {
    setBusy(true);
    try { await fn(); say(okMsg); load(); }
    catch (e) { say(e.response?.data?.error || e.response?.data || t('msg.opFailed')); }
    finally { setBusy(false); }
  };

  if (schools === null && !failed) return <PageIntro>{t('common.loading')}</PageIntro>;
  if (failed) return <Alert tone="problem">{t('staff.ss.failed')}</Alert>;

  const branches = schools.flatMap((s) => (s.branches || []).map((b) => ({ ...b, schoolName: s.name })));
  const librarians = branches.flatMap((b) => (b.librarians || []).map((l) => ({ ...l, branchName: b.name })));
  const managers = schools.flatMap((s) => (s.managers || []).map((m) => ({ ...m, schoolName: s.name })));

  return (
    <>
      <PageIntro>
        {/* A school administrator opens the same screen on one school: their
            own. The list reads differently when it is a list of one. */}
        {t(tab === 'schools' && !isAdmin ? 'staff.ss.intro.mySchool' : 'staff.ss.intro.' + tab)}
      </PageIntro>
      {toast && <Alert tone="action">{toast}</Alert>}

      {tab === 'branches' && (
        <Branches schools={schools} branches={branches} isAdmin={isAdmin}
          ops={ops} act={act} busy={busy} t={t} />
      )}
      {tab === 'staff' && (
        <Staff schools={schools} branches={branches} librarians={librarians} managers={managers}
          teachers={teachers} isAdmin={isAdmin} ops={ops} act={act} busy={busy} t={t} />
      )}
      {tab === 'schools' && (
        <Schools schools={schools} isAdmin={isAdmin} ops={ops} act={act} busy={busy} t={t} />
      )}
    </>
  );
}

/* ------------------------------------------------------------- branches */

function Branches({ schools, branches, isAdmin, ops, act, busy, t }) {
  const [name, setName] = useState('');
  const [schoolID, setSchoolID] = useState('');
  const [editing, setEditing] = useState(null);
  const [editName, setEditName] = useState('');

  const create = () => {
    if (!name.trim()) return;
    const body = { name: name.trim() };
    if (isAdmin) body.school_id = Number(schoolID) || schools[0]?.id;
    act(() => ops.createBranch(body).then(() => setName('')), t('staff.ss.branchAdded'));
  };

  return (
    <>
      <KpiRow>
        <Kpi label={t('staff.ss.branches')} value={branches.length} />
        <Kpi label={t('staff.ss.readers')} value={branches.reduce((n, b) => n + (b.student_count || 0), 0)} />
        <Kpi label={t('staff.ss.librarians')} value={branches.reduce((n, b) => n + (b.librarians || []).length, 0)} />
      </KpiRow>

      <div style={{
        background: '#fff', border: '1px solid ' + shell.border, borderRadius: radius.card,
        padding: 16, display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap',
      }}>
        <div style={{ flex: '1 1 240px' }}>
          <Label>{t('staff.ss.newBranch')}</Label>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('staff.ss.branchNameHint')} />
        </div>
        {isAdmin && schools.length > 1 && (
          <div style={{ width: 220 }}>
            <Label>{t('staff.ss.school')}</Label>
            <select value={schoolID} onChange={(e) => setSchoolID(e.target.value)} style={selectStyle}>
              {schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
        )}
        <Btn onClick={create} disabled={busy || !name.trim()}>{t('common.add')}</Btn>
      </div>

      <Table
        columns={isAdmin ? '1.4fr 1fr .8fr .8fr 1.4fr' : '1.4fr .8fr .8fr 1.4fr'}
        head={isAdmin
          ? [t('staff.ss.branch'), t('staff.ss.school'), t('staff.ss.readers'), t('staff.ss.librarians'), '']
          : [t('staff.ss.branch'), t('staff.ss.readers'), t('staff.ss.librarians'), '']}
        empty={branches.length === 0 ? t('staff.ss.noBranches') : null}
      >
        {branches.map((b) => (
          <Row key={b.id} columns={isAdmin ? '1.4fr 1fr .8fr .8fr 1.4fr' : '1.4fr .8fr .8fr 1.4fr'}>
            <span style={{ fontWeight: 600 }}>
              {editing === b.id
                ? <Input value={editName} onChange={(e) => setEditName(e.target.value)} style={{ width: '100%' }} />
                : b.name}
            </span>
            {isAdmin && <span style={{ color: ink.dim }}>{b.schoolName}</span>}
            <span>{b.student_count || 0}</span>
            <span>{(b.librarians || []).length}</span>
            <span style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
              {editing === b.id ? (
                <>
                  <Btn disabled={busy} onClick={() => act(
                    () => ops.renameBranch(b.id, { ...b, name: editName.trim() }).then(() => setEditing(null)),
                    t('staff.ss.saved'),
                  )}>{t('common.save')}</Btn>
                  <Btn kind="secondary" onClick={() => setEditing(null)}>{t('common.cancel')}</Btn>
                </>
              ) : (
                <>
                  <Btn kind="secondary" style={{ padding: '5px 10px', fontSize: 12 }}
                    onClick={() => { setEditing(b.id); setEditName(b.name); }}>
                    {t('common.edit')}
                  </Btn>
                  {/* Deleting a branch takes its books, readers and loans with
                      it, so it is only offered once it is empty. */}
                  {(b.student_count || 0) === 0 && (b.librarians || []).length === 0 ? (
                    <Btn kind="danger" style={{ padding: '5px 10px', fontSize: 12 }} disabled={busy}
                      onClick={() => act(() => ops.deleteBranch(b.id), t('staff.ss.branchRemoved'))}>
                      {t('common.delete')}
                    </Btn>
                  ) : (
                    <Pill colors={pill('neutral')}>{t('staff.ss.inUse')}</Pill>
                  )}
                </>
              )}
            </span>
          </Row>
        ))}
      </Table>
      <Note>{t('staff.ss.branchNote')}</Note>
    </>
  );
}

/* ---------------------------------------------------------------- staff */

// THE THREE KINDS OF STAFF, ON ONE SCREEN.
//
// A librarian, a school administrator and a teacher are all created here now.
// A teacher used not to be: they were made on `Dərslik sistemi ayarları →
// Müəllimlər`, a different screen in a different domain, and nothing on this
// one said so. Somebody looking for "where do I add staff" found a screen that
// created two of the three kinds and gave no hint that the third was elsewhere.
// That screen still works — it is where a teacher's classes are assigned — but
// it is no longer the only way in.
//
// A platform admin can also move somebody between the three, which nothing
// could do before: a worker created as a librarian by mistake had to be
// deleted and built again. See handlers/staffpeople.go for what that costs and
// why it is the admin's and not the school administrator's.
function Staff({ schools, branches, librarians, managers, teachers, isAdmin, ops, act, busy, t }) {
  const [form, setForm] = useState(BLANK_STAFF);
  const [kind, setKind] = useState('librarian');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  // Who is being edited, and what they are being edited to. One piece of
  // state for all three tables: only one row is ever open.
  const [edit, setEdit] = useState(null); // { kind, id, name, surname, where, subject, schoolID }
  const openEdit = (who, whoKind) => setEdit({
    kind: whoKind,
    id: who.user_id,
    // The first box holds the given name, so the surname is taken off the
    // display name here — the inverse of what the server does on save. See
    // givenOf below and models/names.go.
    name: givenOf(who),
    surname: who.surname || '',
    where: String(whoKind === 'manager' ? who.school_id : who.branch_id),
    subject: who.subject || '',
    schoolID: who.schoolID || who.school_id,
  });
  const saveEdit = () => {
    const name = edit.name.trim();
    if (!name) return;
    const body = { name, surname: edit.surname.trim() };
    if (edit.kind === 'manager') body.school_id = Number(edit.where);
    else body.branch_id = Number(edit.where);
    const done = () => setEdit(null);
    const go = edit.kind === 'manager'
      ? () => ops.updateManager(edit.id, body)
      : edit.kind === 'teacher'
        ? () => ops.updateTeacher(edit.schoolID, edit.id, { ...body, subject: edit.subject.trim() })
        : () => ops.updateLibrarian(edit.id, body);
    act(() => go().then(done), t('staff.ss.saved'));
  };

  // A role change is not an edit, so it does not share the row editor. It
  // needs a destination the current row cannot supply — a librarian becoming
  // an administrator has no school of their own yet — and it has a consequence
  // worth reading before confirming, which a table cell has no room for.
  const [role, setRole] = useState(null); // { id, who, from, to, branch, school, subject }
  const openRole = (who, fromKind) => setRole({
    id: who.user_id,
    who: who.name,
    from: fromKind,
    to: fromKind === 'librarian' ? 'manager' : 'librarian',
    branch: String(who.branch_id || branches[0]?.id || ''),
    school: String(who.school_id || who.schoolID || schools[0]?.id || ''),
    subject: who.subject || '',
  });
  const saveRole = () => {
    const body = { role: role.to };
    if (role.to === 'manager') body.school_id = Number(role.school);
    else {
      body.branch_id = Number(role.branch);
      if (role.to === 'teacher') body.subject = role.subject.trim();
    }
    act(() => ops.changeRole(role.id, body).then(() => setRole(null)), t('staff.ss.roleChanged'));
  };

  const needsBranch = kind !== 'manager';
  const ready = form.name.trim() && form.email.trim() && form.password.length >= 8
    && (needsBranch ? !!(form.branch_id || branches[0]?.id) : true);

  const create = () => {
    const base = {
      name: form.name.trim(), surname: form.surname.trim(),
      email: form.email.trim(), password: form.password,
    };
    const done = () => setForm(BLANK_STAFF);
    if (kind === 'manager') {
      act(() => ops.addManager({ ...base, school_id: Number(form.school_id) || schools[0]?.id }).then(done),
        t('staff.ss.staffAdded'));
      return;
    }
    const bid = Number(form.branch_id) || branches[0]?.id;
    const school = branches.find((b) => b.id === bid)?.school_id || schools[0]?.id;
    if (kind === 'teacher') {
      // The school goes in the query rather than the body: /teachers is
      // school-scoped for everyone, and the server takes a manager's from
      // their identity. See opsFor.
      act(() => ops.addTeacher(school, { ...base, branch_id: bid, subject: form.subject.trim() }).then(done),
        t('staff.ss.staffAdded'));
      return;
    }
    act(() => ops.addLibrarian({ ...base, branch_id: bid, school_id: school }).then(done),
      t('staff.ss.staffAdded'));
  };

  return (
    <>
      <div style={{
        background: '#fff', border: '1px solid ' + shell.border, borderRadius: radius.card,
        padding: 16, display: 'flex', flexDirection: 'column', gap: 10,
      }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          {/* A school administrator creates librarians and teachers. Another
              administrator is the platform admin's to make, so the dropdown is
              only drawn when there is more than one thing in it. */}
          <div style={{ width: 170 }}>
            <Label>{t('staff.ss.role')}</Label>
            <select value={kind} onChange={(e) => setKind(e.target.value)} style={selectStyle}>
              <option value="librarian">{t('role.librarian')}</option>
              <option value="teacher">{t('role.teacher')}</option>
              {isAdmin && <option value="manager">{t('role.manager')}</option>}
            </select>
          </div>
          <div style={{ flex: '1 1 150px' }}>
            <Label>{t('staff.ss.givenName')}</Label>
            <Input value={form.name} onChange={set('name')} />
          </div>
          <div style={{ flex: '1 1 150px' }}>
            <Label>{t('staff.ss.surname')}</Label>
            <Input value={form.surname} onChange={set('surname')} />
          </div>
          <div style={{ flex: '1 1 190px' }}>
            <Label>{t('staff.ss.email')}</Label>
            <Input type="email" value={form.email} onChange={set('email')} />
          </div>
          <div style={{ flex: '1 1 170px' }}>
            <Label>{t('staff.ss.password')}</Label>
            {/* Revealable, because this is the one field where one person
                types a password a different person then has to use, and there
                is no self-service reset to fall back on. */}
            <PasswordInput value={form.password} onChange={set('password')} />
          </div>
          {needsBranch ? (
            <div style={{ width: 180 }}>
              <Label>{t('staff.ss.branch')}</Label>
              <select value={form.branch_id} onChange={set('branch_id')} style={selectStyle}>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
          ) : isAdmin && schools.length > 1 ? (
            <div style={{ width: 180 }}>
              <Label>{t('staff.ss.school')}</Label>
              <select value={form.school_id} onChange={set('school_id')} style={selectStyle}>
                {schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
          ) : null}
          {kind === 'teacher' && (
            <div style={{ width: 150 }}>
              <Label>{t('staff.ss.subject')}</Label>
              <Input value={form.subject} onChange={set('subject')}
                placeholder={t('staff.ss.subjectHint')} />
            </div>
          )}
          <Btn onClick={create} disabled={busy || !ready}>{t('common.add')}</Btn>
        </div>
        <Note>{t('staff.ss.passwordHint')}</Note>
        <Note>{t('staff.ss.surnameNote')}</Note>
      </div>
      <Note>{t('staff.ss.emailNote')}</Note>

      {role && (
        <RoleChange role={role} setRole={setRole} save={saveRole}
          schools={schools} branches={branches} busy={busy} t={t} />
      )}

      <SectionTitle>{t('role.librarian')}</SectionTitle>
      <Table
        columns={STAFF_COLS}
        head={[t('staff.ss.name'), t('staff.ss.email'), t('staff.ss.branch'), '']}
        empty={librarians.length === 0 ? t('staff.ss.noStaff') : null}
      >
        {librarians.map((l) => (
          <PersonRow key={l.user_id} who={l} kind="librarian" where={l.branchName}
            options={branches} edit={edit} setEdit={setEdit} openEdit={openEdit} saveEdit={saveEdit}
            onRole={ops.changeRole ? () => openRole(l, 'librarian') : null}
            onRemove={() => act(() => ops.removeLibrarian(l.user_id), t('staff.ss.staffRemoved'))}
            busy={busy} t={t} />
        ))}
      </Table>

      <SectionTitle>{t('role.teacher')}</SectionTitle>
      <Table
        columns={TEACHER_COLS}
        head={[t('staff.ss.name'), t('staff.ss.email'), t('staff.ss.branch'),
          t('staff.ss.subject'), '']}
        empty={teachers.length === 0 ? t('staff.ss.noTeachers') : null}
      >
        {teachers.map((p) => (
          <PersonRow key={p.user_id} who={p} kind="teacher" columns={TEACHER_COLS}
            where={p.branch?.name || p.branchName} options={branches}
            edit={edit} setEdit={setEdit} openEdit={openEdit} saveEdit={saveEdit}
            onRole={ops.changeRole ? () => openRole(p, 'teacher') : null}
            onRemove={() => act(() => ops.removeTeacher(p.schoolID, p.user_id), t('staff.ss.staffRemoved'))}
            busy={busy} t={t} />
        ))}
      </Table>
      <Note>{t('staff.ss.teacherNote')}</Note>

      {isAdmin && (
        <>
          <SectionTitle>{t('role.manager')}</SectionTitle>
          <Table
            columns={STAFF_COLS}
            head={[t('staff.ss.name'), t('staff.ss.email'), t('staff.ss.school'), '']}
            empty={managers.length === 0 ? t('staff.ss.noStaff') : null}
          >
            {managers.map((m) => (
              <PersonRow key={m.user_id} who={m} kind="manager" where={m.schoolName}
                options={schools.length > 1 ? schools : null}
                edit={edit} setEdit={setEdit} openEdit={openEdit} saveEdit={saveEdit}
                onRole={ops.changeRole ? () => openRole(m, 'manager') : null}
                onRemove={() => act(() => ops.removeManager(m.user_id), t('staff.ss.staffRemoved'))}
                busy={busy} t={t} />
            ))}
          </Table>
        </>
      )}
    </>
  );
}

const BLANK_STAFF = {
  name: '', surname: '', email: '', password: '',
  branch_id: '', school_id: '', subject: '',
};

// givenOf is models.GivenName in the browser: the display name with its
// trailing surname taken off, which is what an edit form's first box holds.
//
// A row created before the surname column existed has no surname, so the whole
// name stays in the first box and editing it changes nothing that was not
// already there. That is the point of keeping Name whole — see models/user.go.
function givenOf(p) {
  const name = (p?.name || '').trim();
  const surname = (p?.surname || '').trim();
  if (!surname || name === surname) return name;
  return name.endsWith(' ' + surname)
    ? name.slice(0, name.length - surname.length - 1).trim()
    : name;
}

// One row of any of the three tables. Three near-identical 40-line blocks is
// how the head and the rows stopped agreeing about column widths last time.
function PersonRow({
  who, kind, columns = STAFF_COLS, where, options,
  edit, setEdit, openEdit, saveEdit, onRole, onRemove, busy, t,
}) {
  const on = edit?.kind === kind && edit.id === who.user_id;
  return (
    <Row columns={columns}>
      <span style={{ fontWeight: 600 }}>
        {on ? (
          <span style={{ display: 'flex', gap: 4 }}>
            <Input value={edit.name} placeholder={t('staff.ss.givenName')}
              onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            <Input value={edit.surname} placeholder={t('staff.ss.surname')}
              onChange={(e) => setEdit({ ...edit, surname: e.target.value })} />
          </span>
        ) : who.name}
      </span>
      {/* The e-mail is the login, and nothing on the server changes one.
          Shown, never offered for editing. */}
      <span style={{ color: ink.dim }}>{who.user?.email || '—'}</span>
      <span>
        {on && options
          ? (
            <select value={edit.where} style={selectStyle}
              onChange={(e) => setEdit({ ...edit, where: e.target.value })}>
              {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          )
          : where || '—'}
      </span>
      {kind === 'teacher' && (
        <span style={{ color: ink.dim }}>
          {on
            ? <Input value={edit.subject} style={{ width: '100%' }}
              onChange={(e) => setEdit({ ...edit, subject: e.target.value })} />
            : who.subject || '—'}
        </span>
      )}
      <span style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
        {on ? (
          <>
            <Btn disabled={busy || !edit.name.trim()} onClick={saveEdit}>{t('common.save')}</Btn>
            <Btn kind="secondary" onClick={() => setEdit(null)}>{t('common.cancel')}</Btn>
          </>
        ) : (
          <>
            <Btn kind="secondary" style={SMALL_BTN} onClick={() => openEdit(who, kind)}>
              {t('common.edit')}
            </Btn>
            {onRole && (
              <Btn kind="secondary" style={SMALL_BTN} onClick={onRole}>
                {t('staff.ss.changeRole')}
              </Btn>
            )}
            <Btn kind="danger" style={SMALL_BTN} disabled={busy} onClick={onRemove}>
              {t('common.delete')}
            </Btn>
          </>
        )}
      </span>
    </Row>
  );
}

// The role-change panel. A card rather than a row, because what it is about to
// do needs a sentence and a table cell has no room for one.
function RoleChange({ role, setRole, save, schools, branches, busy, t }) {
  const to = role.to;
  return (
    <div style={{
      background: '#fff', border: '1px solid ' + shell.control, borderRadius: radius.card,
      padding: 16, display: 'flex', flexDirection: 'column', gap: 10,
    }}>
      <SectionTitle>{t('staff.ss.changeRoleFor', { name: role.who })}</SectionTitle>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div style={{ width: 180 }}>
          <Label>{t('staff.ss.newRole')}</Label>
          <select value={to} onChange={(e) => setRole({ ...role, to: e.target.value })}
            style={selectStyle}>
            {['librarian', 'teacher', 'manager']
              .filter((r) => r !== role.from)
              .map((r) => <option key={r} value={r}>{t('role.' + r)}</option>)}
          </select>
        </div>
        {to === 'manager' ? (
          <div style={{ width: 200 }}>
            <Label>{t('staff.ss.school')}</Label>
            <select value={role.school} onChange={(e) => setRole({ ...role, school: e.target.value })}
              style={selectStyle}>
              {schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
        ) : (
          <div style={{ width: 200 }}>
            <Label>{t('staff.ss.branch')}</Label>
            <select value={role.branch} onChange={(e) => setRole({ ...role, branch: e.target.value })}
              style={selectStyle}>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
        )}
        {to === 'teacher' && (
          <div style={{ width: 160 }}>
            <Label>{t('staff.ss.subject')}</Label>
            <Input value={role.subject} placeholder={t('staff.ss.subjectHint')}
              onChange={(e) => setRole({ ...role, subject: e.target.value })} />
          </div>
        )}
        <Btn onClick={save} disabled={busy}>{t('staff.ss.changeRole')}</Btn>
        <Btn kind="secondary" onClick={() => setRole(null)}>{t('common.cancel')}</Btn>
      </div>
      {/* Two consequences, both of which surprise somebody the first time:
          their token still says the old role, and leaving the teacher role
          gives up the classes they take. */}
      <Note>{t('staff.ss.roleChangeNote')}</Note>
      {role.from === 'teacher' && <Note>{t('staff.ss.roleChangeTeacherNote')}</Note>}
    </div>
  );
}

/* -------------------------------------------------------------- schools */

function Schools({ schools, isAdmin, ops, act, busy, t }) {
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [edit, setEdit] = useState(null); // { id, name, address }

  const save = () => {
    if (!edit.name.trim()) return;
    act(
      () => ops.updateSchool(edit.id, { name: edit.name.trim(), address: edit.address.trim() })
        .then(() => setEdit(null)),
      t('staff.ss.saved'),
    );
  };

  return (
    <>
      {/* Only a platform admin creates a school. A school administrator is
          here for one row — their own — and the one thing they can do to it. */}
      {isAdmin && (
        <div style={{
          background: '#fff', border: '1px solid ' + shell.border, borderRadius: radius.card,
          padding: 16, display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap',
        }}>
          <div style={{ flex: '1 1 220px' }}>
            <Label>{t('staff.ss.schoolName')}</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div style={{ flex: '1 1 220px' }}>
            <Label>{t('staff.ss.address')}</Label>
            <Input value={address} onChange={(e) => setAddress(e.target.value)} />
          </div>
          <Btn disabled={busy || !name.trim()}
            onClick={() => act(
              () => ops.createSchool({ name: name.trim(), address: address.trim() })
                .then(() => { setName(''); setAddress(''); }),
              t('staff.ss.schoolAdded'),
            )}>{t('common.add')}</Btn>
        </div>
      )}

      <Table
        columns={SCHOOL_COLS}
        head={[t('staff.ss.schoolName'), t('staff.ss.address'), t('staff.ss.branches'),
          t('staff.ss.readers'), t('role.manager'), '']}
        empty={schools.length === 0 ? t('staff.ss.noSchools') : null}
      >
        {schools.map((s) => {
          const on = edit?.id === s.id;
          return (
            <Row key={s.id} columns={SCHOOL_COLS}>
              <span style={{ fontWeight: 600 }}>
                {on
                  ? <Input value={edit.name} style={{ width: '100%' }}
                    onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
                  : s.name}
              </span>
              <span style={{ color: ink.dim }}>
                {on
                  ? <Input value={edit.address} style={{ width: '100%' }}
                    onChange={(e) => setEdit({ ...edit, address: e.target.value })} />
                  : s.address || '—'}
              </span>
              <span>{(s.branches || []).length}</span>
              <span>{(s.branches || []).reduce((n, b) => n + (b.student_count || 0), 0)}</span>
              <span>{(s.managers || []).length}</span>
              <span style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                {on ? (
                  <>
                    <Btn disabled={busy || !edit.name.trim()} onClick={save}>{t('common.save')}</Btn>
                    <Btn kind="secondary" onClick={() => setEdit(null)}>{t('common.cancel')}</Btn>
                  </>
                ) : (
                  <>
                    <Btn kind="secondary" style={{ padding: '5px 10px', fontSize: 12 }}
                      onClick={() => setEdit({ id: s.id, name: s.name, address: s.address || '' })}>
                      {t('common.edit')}
                    </Btn>
                    {/* Only once it is empty, the same rule a branch is held
                        to one scale down. A school with anything in it is not
                        a row to remove by accident. */}
                    {isAdmin && (s.branches || []).length === 0 && (s.managers || []).length === 0 && (
                      <Btn kind="danger" style={{ padding: '5px 10px', fontSize: 12 }} disabled={busy}
                        onClick={() => act(() => ops.deleteSchool(s.id), t('staff.ss.schoolRemoved'))}>
                        {t('common.delete')}
                      </Btn>
                    )}
                  </>
                )}
              </span>
            </Row>
          );
        })}
      </Table>
      {/* Deleting a school would take every branch, reader and loan under it.
          That is not a button this screen should offer casually. */}
      <Note>{t('staff.ss.schoolNote')}</Note>
    </>
  );
}

/* --------------------------------------------------------------- pieces */

// A row of either staff table, and a row of the school table. Named because
// the head and the rows have to agree, and they did not when the widths were
// repeated at both ends of a 40-line component.
const STAFF_COLS = '1.3fr 1.5fr 1fr 1.6fr';
// A teacher's row carries a subject as well, and the three action buttons need
// more room than two did.
const TEACHER_COLS = '1.3fr 1.4fr .9fr .7fr 1.6fr';
const SCHOOL_COLS = '1.4fr 1.4fr .6fr .6fr .6fr 1.1fr';

// The small secondary buttons inside a table row. Spelled once because they
// are now used in three tables, and a row with three buttons at two different
// sizes looks like a mistake.
const SMALL_BTN = { padding: '5px 10px', fontSize: 12 };

const selectStyle = {
  width: '100%', padding: '7px 10px', borderRadius: 8,
  border: '1px solid ' + shell.control, fontSize: 13, fontFamily: 'inherit',
  background: '#fff', color: ink.text,
};

function SectionTitle({ children }) {
  return (
    <h2 style={{ margin: '4px 0 0', fontSize: 15, fontWeight: 800, color: ink.strong }}>{children}</h2>
  );
}

function Note({ children }) {
  return <div style={{ fontSize: 12, color: ink.dim, lineHeight: 1.5 }}>{children}</div>;
}
