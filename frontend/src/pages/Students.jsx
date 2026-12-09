import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Search, UserRound, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import '../modules.css';

const pageSize = 10;

export default function Students() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const canManage = ['university_admin', 'principal', 'hod'].includes(user?.role);
  const [classes, setClasses] = useState([]);
  const [classId, setClassId] = useState('');
  const [students, setStudents] = useState([]);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loadingClasses, setLoadingClasses] = useState(true);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [editor, setEditor] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    apiRequest('/classes')
      .then(({ classes: rows }) => {
        if (!active) return;
        setClasses(rows);
        if (rows.length) setClassId(rows[0].id);
      })
      .catch((loadError) => {
        if (active) setError(loadError.message);
      })
      .finally(() => {
        if (active) setLoadingClasses(false);
      });
    return () => { active = false; };
  }, []);

  const loadStudents = useCallback(async () => {
    if (!classId) {
      setStudents([]);
      setLoadingStudents(false);
      return;
    }
    setLoadingStudents(true);
    setError('');
    try {
      const params = new URLSearchParams({ class_id: classId });
      if (canManage) params.set('include_inactive', 'true');
      const result = await apiRequest(`/students?${params}`);
      setStudents(result.students);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoadingStudents(false);
    }
  }, [canManage, classId]);

  useEffect(() => {
    loadStudents();
  }, [loadStudents]);

  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    if (!term) return students;
    return students.filter((student) => (
      [student.roll_number, student.full_name, student.enrollment_number]
        .some((value) => value?.toLocaleLowerCase().includes(term))
    ));
  }, [search, students]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const visibleRows = filtered.slice((page - 1) * pageSize, page * pageSize);
  const selectedClass = classes.find((item) => item.id === classId);

  function startCreate() {
    setActionError('');
    setNotice('');
    setEditor({ full_name: '', roll_number: '', enrollment_number: '', is_active: true });
  }

  function startEdit(student) {
    setActionError('');
    setNotice('');
    setEditor({ ...student });
  }

  async function saveStudent(event) {
    event.preventDefault();
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      if (editor.id) {
        await apiRequest(`/students/${editor.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            full_name: editor.full_name,
            roll_number: editor.roll_number,
            enrollment_number: editor.enrollment_number || null,
            is_active: editor.is_active,
          }),
        });
        setNotice(t('studentUpdated'));
      } else {
        await apiRequest('/students', {
          method: 'POST',
          body: JSON.stringify({
            class_id: classId,
            full_name: editor.full_name,
            roll_number: editor.roll_number,
            enrollment_number: editor.enrollment_number || null,
          }),
        });
        setNotice(t('studentCreated'));
      }
      setEditor(null);
      await loadStudents();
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
          <p className="eyebrow">{t('academicRecords')}</p>
          <h1>{t('students')}</h1>
          <p className="muted">{t('studentDirectoryDescription')}</p>
        </div>
        {canManage && (
          <button className="primary-button compact-action" onClick={startCreate}>
            <Plus size={16} />{t('addStudent')}
          </button>
        )}
      </div>

      {error && <div className="notice error" role="alert">{error}<button className="text-button" onClick={loadStudents}>{t('retry')}</button></div>}
      {actionError && <div className="notice error" role="alert">{actionError}</div>}
      {notice && <div className="notice info" role="status">{notice}</div>}

      {editor && (
        <form className="panel editor-panel" onSubmit={saveStudent}>
          <div className="panel-heading">
            <div><h2>{editor.id ? t('editStudent') : t('addStudent')}</h2><p className="muted">{selectedClass?.name} · {t('semesterShort')} {selectedClass?.semester} · {selectedClass?.division}</p></div>
            <button type="button" className="icon-button" aria-label={t('close')} onClick={() => setEditor(null)}><X size={18} /></button>
          </div>
          <div className="form-grid">
            <label>{t('studentName')}<input required maxLength={150} value={editor.full_name} onChange={(event) => setEditor({ ...editor, full_name: event.target.value })} /></label>
            <label>{t('rollNumber')}<input required maxLength={30} value={editor.roll_number} onChange={(event) => setEditor({ ...editor, roll_number: event.target.value })} /></label>
            <label>{t('enrollmentNumber')}<input maxLength={50} value={editor.enrollment_number || ''} onChange={(event) => setEditor({ ...editor, enrollment_number: event.target.value })} /></label>
            {editor.id && <label className="check-field"><input type="checkbox" checked={editor.is_active} onChange={(event) => setEditor({ ...editor, is_active: event.target.checked })} />{t('activeStudent')}</label>}
          </div>
          <div className="form-actions">
            <button className="primary-button compact-action" disabled={busy}>{busy ? t('saving') : t('saveChanges')}</button>
            <button type="button" className="secondary-button" onClick={() => setEditor(null)}>{t('cancel')}</button>
          </div>
        </form>
      )}

      <div className="panel">
        <div className="table-toolbar">
          <label className="filter-field">
            <span>{t('class')}</span>
            <select value={classId} disabled={loadingClasses || !classes.length} onChange={(event) => { setClassId(event.target.value); setPage(1); setEditor(null); }}>
              {loadingClasses && <option value="">{t('loading')}</option>}
              {!loadingClasses && !classes.length && <option value="">{t('noClassesAvailable')}</option>}
              {classes.map((item) => (
                <option key={item.id} value={item.id}>{item.name} · {t('semesterShort')} {item.semester} · {item.division}</option>
              ))}
            </select>
          </label>
          <label className="search-field">
            <Search size={16} />
            <input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder={t('searchStudents')} />
          </label>
        </div>

        {loadingStudents || loadingClasses ? (
          <div className="loading-inline" role="status">{t('loadingStudents')}</div>
        ) : !classes.length ? (
          <div className="empty-table"><UserRound size={25} /><p>{t('noClassesAvailable')}</p></div>
        ) : !filtered.length ? (
          <div className="empty-table"><UserRound size={25} /><p>{students.length ? t('noSearchResults') : t('noStudentsInClass')}</p></div>
        ) : (
          <>
            <div className="table-scroll">
              <table className="data-table">
                <thead><tr><th>{t('rollNumber')}</th><th>{t('studentName')}</th><th>{t('enrollmentNumber')}</th><th>{t('status')}</th>{canManage && <th>{t('actions')}</th>}</tr></thead>
                <tbody>
                  {visibleRows.map((student) => (
                    <tr key={student.id}>
                      <td>{student.roll_number}</td>
                      <td className="primary-cell">{student.full_name}</td>
                      <td>{student.enrollment_number || '—'}</td>
                      <td><span className={`status-pill ${student.is_active ? 'status-active' : 'status-inactive'}`}>{student.is_active ? t('active') : t('inactive')}</span></td>
                      {canManage && <td><button className="row-action" onClick={() => startEdit(student)}>{t('edit')}</button></td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pagination">
              <span>{t('showingRows', { from: (page - 1) * pageSize + 1, to: Math.min(page * pageSize, filtered.length), count: filtered.length })}</span>
              <div>
                <button className="secondary-button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>{t('previous')}</button>
                <span>{page} / {pageCount}</span>
                <button className="secondary-button" disabled={page >= pageCount} onClick={() => setPage((value) => value + 1)}>{t('next')}</button>
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
