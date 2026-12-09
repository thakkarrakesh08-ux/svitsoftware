import { useCallback, useEffect, useMemo, useState } from 'react';
import { ClipboardList, Pencil, Plus, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import '../modules.css';

const pageSize = 10;

function localDateTime(value) {
  const date = value ? new Date(value) : new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export default function Assignments() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const canManage = ['university_admin', 'principal', 'hod'].includes(user?.role);
  const [classes, setClasses] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [faculty, setFaculty] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [classFilter, setClassFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState({
    class_id: '',
    subject_id: '',
    faculty_id: '',
    title: '',
    description: '',
    due_at: localDateTime(),
  });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');

  const loadAssignments = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (classFilter) params.set('class_id', classFilter);
      if (user.role === 'faculty') params.set('faculty_id', user.id);
      const query = params.toString();
      const requests = [
        apiRequest('/classes'),
        apiRequest('/subjects'),
        apiRequest(`/assignments${query ? `?${query}` : ''}`),
      ];
      if (canManage) requests.push(apiRequest('/faculty'));
      const results = await Promise.all(requests);
      setClasses(results[0].classes);
      setSubjects(results[1].subjects);
      setAssignments(results[2].assignments);
      setFaculty(canManage ? results[3].faculty : []);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [canManage, classFilter, user.id, user.role]);

  useEffect(() => { loadAssignments(); }, [loadAssignments]);

  const classOption = classes.find((item) => item.id === form.class_id);
  const availableSubjects = subjects.filter((item) => !classOption || item.department_id === classOption.department_id);
  const availableFaculty = faculty.filter((item) => !classOption
    || item.profiles.department_ids?.includes(classOption.department_id)
    || item.profiles.department_id === classOption.department_id);
  const filteredAssignments = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    return assignments.filter((item) => [
      item.title,
      item.description,
      item.classes?.name,
      item.subjects?.name,
      item.subjects?.code,
      item.faculty?.profiles?.full_name,
    ].some((value) => value?.toLocaleLowerCase().includes(term)));
  }, [assignments, search]);
  const pageCount = Math.max(1, Math.ceil(filteredAssignments.length / pageSize));
  const visibleRows = filteredAssignments.slice((page - 1) * pageSize, page * pageSize);

  function startCreate() {
    setEditing(null);
    setForm({
      class_id: classFilter || classes[0]?.id || '',
      subject_id: '',
      faculty_id: canManage ? '' : user.id,
      title: '',
      description: '',
      due_at: localDateTime(),
    });
    setActionError('');
    setNotice('');
    setFormOpen(true);
  }

  function startEdit(item) {
    setEditing(item);
    setForm({
      class_id: item.class_id,
      subject_id: item.subject_id,
      faculty_id: item.faculty_id,
      title: item.title,
      description: item.description || '',
      due_at: localDateTime(item.due_at),
    });
    setActionError('');
    setNotice('');
    setFormOpen(true);
  }

  async function saveAssignment(event) {
    event.preventDefault();
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      const payload = {
        ...form,
        faculty_id: canManage ? form.faculty_id : user.id,
        due_at: new Date(form.due_at).toISOString(),
      };
      if (editing) {
        await apiRequest(`/assignments/${editing.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
        setNotice(t('assignmentUpdated'));
      } else {
        await apiRequest('/assignments', { method: 'POST', body: JSON.stringify(payload) });
        setNotice(t('assignmentCreated'));
      }
      setFormOpen(false);
      setEditing(null);
      await loadAssignments();
    } catch (saveError) {
      setActionError(saveError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="module-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t('academicPlanning')}</p>
          <h1>{t('assignments')}</h1>
          <p className="muted">{t('assignmentsDescription')}</p>
        </div>
        <button className="primary-button compact-action" onClick={startCreate}><Plus size={16} />{t('createAssignment')}</button>
      </div>

      <div className="notice warning">{t('assignmentIntegrationBoundary')}</div>
      {error && <div className="notice error" role="alert">{error}<button className="text-button" onClick={loadAssignments}>{t('retry')}</button></div>}
      {actionError && <div className="notice error" role="alert">{actionError}</div>}
      {notice && <div className="notice info" role="status">{notice}</div>}

      {formOpen && (
        <form className="panel editor-panel" onSubmit={saveAssignment}>
          <div className="panel-heading"><div><h2>{editing ? t('editAssignment') : t('createAssignment')}</h2><p className="muted">{t('assignmentsDescription')}</p></div></div>
          <div className="form-grid">
            <label>{t('class')}<select required value={form.class_id} onChange={(event) => setForm({ ...form, class_id: event.target.value, subject_id: '', faculty_id: canManage ? '' : user.id })}>
              <option value="">{t('selectClass')}</option>
              {classes.map((item) => <option key={item.id} value={item.id}>{item.name} · {t('semesterShort')} {item.semester} · {item.division}</option>)}
            </select></label>
            <label>{t('subject')}<select required value={form.subject_id} onChange={(event) => setForm({ ...form, subject_id: event.target.value })}>
              <option value="">{t('selectSubject')}</option>
              {availableSubjects.map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}
            </select></label>
            {canManage && <label>{t('faculty')}<select required value={form.faculty_id} onChange={(event) => setForm({ ...form, faculty_id: event.target.value })}>
              <option value="">{t('selectFaculty')}</option>
              {availableFaculty.map((item) => <option key={item.profile_id} value={item.profile_id}>{item.profiles.full_name} · {item.employee_number}</option>)}
            </select></label>}
            <label>{t('assignmentTitle')}<input required maxLength={200} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label>
            <label>{t('dueDate')}<input type="datetime-local" required value={form.due_at} onChange={(event) => setForm({ ...form, due_at: event.target.value })} /></label>
            <label className="full-width-field">{t('assignmentDescription')}<textarea maxLength={4000} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
          </div>
          <div className="form-actions"><button className="primary-button compact-action" disabled={busy || !classes.length || !availableSubjects.length || (canManage && !availableFaculty.length)}>{busy ? t('saving') : t('saveAssignment')}</button><button type="button" className="secondary-button" onClick={() => setFormOpen(false)}>{t('cancel')}</button></div>
        </form>
      )}

      <div className="panel">
        <div className="table-toolbar">
          <label className="filter-field"><span>{t('class')}</span><select value={classFilter} onChange={(event) => { setClassFilter(event.target.value); setPage(1); }}>
            <option value="">{t('allClasses')}</option>
            {classes.map((item) => <option key={item.id} value={item.id}>{item.name} · {t('semesterShort')} {item.semester} · {item.division}</option>)}
          </select></label>
          <label className="search-field"><Search size={16} /><input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder={t('searchAssignments')} /></label>
        </div>
        {loading ? <div className="loading-inline" role="status">{t('loadingAssignments')}</div> : !filteredAssignments.length ? (
          <div className="empty-table"><ClipboardList size={25} /><p>{assignments.length ? t('noSearchResults') : t('noAssignments')}</p></div>
        ) : (
          <>
            <div className="table-scroll"><table className="data-table">
              <thead><tr><th>{t('assignmentTitle')}</th><th>{t('class')}</th><th>{t('subject')}</th><th>{t('facultyName')}</th><th>{t('dueDate')}</th><th>{t('status')}</th><th>{t('actions')}</th></tr></thead>
              <tbody>{visibleRows.map((item) => {
                const overdue = new Date(item.due_at) < new Date();
                return <tr key={item.id}>
                  <td className="primary-cell">{item.title}<small className="cell-subtitle">{item.description}</small></td>
                  <td>{item.classes?.name}<small className="cell-subtitle">{t('semesterShort')} {item.classes?.semester} · {item.classes?.division}</small></td>
                  <td>{item.subjects?.name}<small className="cell-subtitle">{item.subjects?.code}</small></td>
                  <td>{item.faculty?.profiles?.full_name || '—'}</td>
                  <td>{new Date(item.due_at).toLocaleString()}</td>
                  <td><span className={`status-pill ${overdue ? 'status-inactive' : 'status-active'}`}>{t(overdue ? 'overdue' : 'upcoming')}</span></td>
                  <td><button className="row-action" aria-label={t('edit')} onClick={() => startEdit(item)}><Pencil size={15} />{t('edit')}</button></td>
                </tr>;
              })}</tbody>
            </table></div>
            <div className="pagination">
              <span>{t('showingRows', { from: (page - 1) * pageSize + 1, to: Math.min(page * pageSize, filteredAssignments.length), count: filteredAssignments.length })}</span>
              <div><button className="secondary-button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>{t('previous')}</button><span>{page} / {pageCount}</span><button className="secondary-button" disabled={page >= pageCount} onClick={() => setPage((value) => value + 1)}>{t('next')}</button></div>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
