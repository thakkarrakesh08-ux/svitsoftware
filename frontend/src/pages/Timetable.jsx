import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import '../modules.css';

const pageSize = 10;
const weekdayKeys = ['', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

const emptyForm = {
  class_id: '',
  subject_id: '',
  faculty_id: '',
  weekday: '1',
  lecture_number: '1',
  start_time: '',
  end_time: '',
  room: '',
};

function timeLabel(value) {
  return String(value || '').slice(0, 5);
}

export default function Timetable() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const canManage = ['university_admin', 'principal', 'hod'].includes(user?.role);
  const [classes, setClasses] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [faculty, setFaculty] = useState([]);
  const [lectures, setLectures] = useState([]);
  const [classFilter, setClassFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [form, setForm] = useState(emptyForm);
  const [editing, setEditing] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');

  const loadTimetable = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (classFilter) params.set('class_id', classFilter);
      if (user.role === 'faculty') params.set('faculty_id', user.id);
      const query = params.size ? `?${params}` : '';
      const requests = [
        apiRequest('/classes'),
        apiRequest('/subjects'),
        apiRequest(`/timetable${query}`),
      ];
      if (canManage) requests.push(apiRequest('/faculty'));
      const results = await Promise.all(requests);
      setClasses(results[0].classes);
      setSubjects(results[1].subjects);
      setLectures(results[2].timetable);
      setFaculty(canManage ? results[3].faculty : []);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [canManage, classFilter, user.id, user.role]);

  useEffect(() => {
    loadTimetable();
  }, [loadTimetable]);

  const filteredLectures = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    if (!term) return lectures;
    return lectures.filter((item) => [
      item.classes?.name,
      item.subjects?.name,
      item.subjects?.code,
      item.faculty?.profiles?.full_name,
      item.room,
    ].some((value) => value?.toLocaleLowerCase().includes(term)));
  }, [lectures, search]);
  const pageCount = Math.max(1, Math.ceil(filteredLectures.length / pageSize));
  const visibleRows = filteredLectures.slice((page - 1) * pageSize, page * pageSize);
  const currentClass = classes.find((item) => item.id === form.class_id);
  const availableSubjects = subjects.filter((item) => !currentClass || item.department_id === currentClass.department_id);
  const availableFaculty = faculty.filter((item) => !currentClass
    || item.profiles.department_ids?.includes(currentClass.department_id)
    || item.profiles.department_id === currentClass.department_id);

  function resetEditor() {
    setEditing(null);
    setFormOpen(false);
    setForm({ ...emptyForm, class_id: classes[0]?.id || '' });
    setActionError('');
  }

  function startCreate() {
    setNotice('');
    setActionError('');
    setEditing(null);
    setFormOpen(true);
    setForm({ ...emptyForm, class_id: classFilter || classes[0]?.id || '' });
  }

  function startEdit(item) {
    setNotice('');
    setActionError('');
    setEditing(item);
    setFormOpen(true);
    setForm({
      class_id: item.class_id,
      subject_id: item.subject_id,
      faculty_id: item.faculty_id,
      weekday: String(item.weekday),
      lecture_number: String(item.lecture_number),
      start_time: timeLabel(item.start_time),
      end_time: timeLabel(item.end_time),
      room: item.room || '',
    });
  }

  async function saveLecture(event) {
    event.preventDefault();
    setBusy(true);
    setActionError('');
    setNotice('');
    const payload = {
      class_id: form.class_id,
      subject_id: form.subject_id,
      faculty_id: form.faculty_id,
      weekday: Number(form.weekday),
      lecture_number: Number(form.lecture_number),
      start_time: form.start_time,
      end_time: form.end_time,
      room: form.room.trim() || null,
    };
    try {
      if (editing) {
        await apiRequest(`/timetable/${editing.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
        setNotice(t('timetableUpdated'));
      } else {
        await apiRequest('/timetable', { method: 'POST', body: JSON.stringify(payload) });
        setNotice(t('timetableCreated'));
      }
      resetEditor();
      await loadTimetable();
    } catch (saveError) {
      setActionError(saveError.message);
    } finally {
      setBusy(false);
    }
  }

  async function removeLecture(item) {
    if (!window.confirm(t('confirmDeleteTimetable'))) return;
    setActionError('');
    setNotice('');
    try {
      await apiRequest(`/timetable/${item.id}`, { method: 'DELETE' });
      setNotice(t('timetableDeleted'));
      await loadTimetable();
    } catch (deleteError) {
      setActionError(deleteError.message);
    }
  }

  return (
    <section className="module-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t('academicSchedule')}</p>
          <h1>{t('timetable')}</h1>
          <p className="muted">{t('timetableDescription')}</p>
        </div>
        {canManage && (
          <button className="primary-button compact-action" onClick={startCreate}>
            <Plus size={16} />{t('addLecture')}
          </button>
        )}
      </div>

      {error && <div className="notice error" role="alert">{error}<button className="text-button" onClick={loadTimetable}>{t('retry')}</button></div>}
      {actionError && <div className="notice error" role="alert">{actionError}</div>}
      {notice && <div className="notice info" role="status">{notice}</div>}

      {canManage && formOpen && (
        <LectureForm
          form={form}
          setForm={setForm}
          editing={editing}
          classes={classes}
          subjects={availableSubjects}
          faculty={availableFaculty}
          busy={busy}
          onSubmit={saveLecture}
          onClose={resetEditor}
          t={t}
        />
      )}

      <div className="panel">
        <div className="table-toolbar">
          <label className="filter-field">
            <span>{t('class')}</span>
            <select value={classFilter} onChange={(event) => { setClassFilter(event.target.value); setPage(1); }}>
              <option value="">{t('allClasses')}</option>
              {classes.map((item) => (
                <option key={item.id} value={item.id}>{item.name} · {t('semesterShort')} {item.semester} · {item.division}</option>
              ))}
            </select>
          </label>
          <label className="search-field">
            <Search size={16} />
            <input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder={t('searchTimetable')} />
          </label>
        </div>
        {loading ? (
          <div className="loading-inline" role="status">{t('loadingTimetable')}</div>
        ) : !filteredLectures.length ? (
          <div className="empty-table"><CalendarDays size={25} /><p>{lectures.length ? t('noSearchResults') : t('noTimetableEntries')}</p></div>
        ) : (
          <>
            <div className="table-scroll">
              <table className="data-table">
                <thead><tr><th>{t('day')}</th><th>{t('time')}</th><th>{t('class')}</th><th>{t('subject')}</th><th>{t('faculty')}</th><th>{t('room')}</th>{canManage && <th>{t('actions')}</th>}</tr></thead>
                <tbody>
                  {visibleRows.map((item) => (
                    <tr key={item.id}>
                      <td>{t(weekdayKeys[item.weekday])}<small className="cell-subtitle">{t('lectureShort')} {item.lecture_number}</small></td>
                      <td>{timeLabel(item.start_time)}–{timeLabel(item.end_time)}</td>
                      <td className="primary-cell">{item.classes?.name}<small className="cell-subtitle">{t('semesterShort')} {item.classes?.semester} · {item.classes?.division}</small></td>
                      <td>{item.subjects?.name}<small className="cell-subtitle">{item.subjects?.code}</small></td>
                      <td>{item.faculty?.profiles?.full_name || '—'}</td>
                      <td>{item.room || '—'}</td>
                      {canManage && <td className="action-cell">
                        <button className="row-action" aria-label={t('edit')} onClick={() => startEdit(item)}><Pencil size={15} /></button>
                        <button className="row-action danger-action" aria-label={t('delete')} onClick={() => removeLecture(item)}><Trash2 size={15} /></button>
                      </td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pagination">
              <span>{t('showingRows', { from: (page - 1) * pageSize + 1, to: Math.min(page * pageSize, filteredLectures.length), count: filteredLectures.length })}</span>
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

function LectureForm({ form, setForm, editing, classes, subjects, faculty, busy, onSubmit, onClose, t }) {
  const selectedClass = classes.find((item) => item.id === form.class_id);
  const availableSubjects = subjects.filter((item) => !selectedClass || item.department_id === selectedClass.department_id);
  const availableFaculty = faculty.filter((item) => !selectedClass
    || item.profiles.department_ids?.includes(selectedClass.department_id)
    || item.profiles.department_id === selectedClass.department_id);

  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  return (
    <form className="panel editor-panel" onSubmit={onSubmit}>
      <div className="panel-heading">
        <div><h2>{editing ? t('editLecture') : t('addLecture')}</h2><p className="muted">{t('timetableConflictHint')}</p></div>
        <button type="button" className="icon-button" aria-label={t('close')} onClick={onClose}><X size={18} /></button>
      </div>
      <div className="form-grid">
        <label>{t('class')}<select required value={form.class_id} onChange={(event) => setForm((current) => ({ ...current, class_id: event.target.value, subject_id: '', faculty_id: '' }))}>
          <option value="">{t('selectClass')}</option>
          {classes.map((item) => <option key={item.id} value={item.id}>{item.name} · {t('semesterShort')} {item.semester} · {item.division}</option>)}
        </select></label>
        <label>{t('subject')}<select required value={form.subject_id} onChange={(event) => update('subject_id', event.target.value)}>
          <option value="">{t('selectSubject')}</option>
          {availableSubjects.map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}
        </select></label>
        <label>{t('faculty')}<select required value={form.faculty_id} onChange={(event) => update('faculty_id', event.target.value)}>
          <option value="">{t('selectFaculty')}</option>
          {availableFaculty.map((item) => <option key={item.profile_id} value={item.profile_id}>{item.profiles.full_name} · {item.employee_number}</option>)}
        </select></label>
        <label>{t('day')}<select value={form.weekday} onChange={(event) => update('weekday', event.target.value)}>
          {weekdayKeys.slice(1).map((key, index) => <option key={key} value={index + 1}>{t(key)}</option>)}
        </select></label>
        <label>{t('lectureNumber')}<input type="number" min="1" required value={form.lecture_number} onChange={(event) => update('lecture_number', event.target.value)} /></label>
        <label>{t('startTime')}<input type="time" required value={form.start_time} onChange={(event) => update('start_time', event.target.value)} /></label>
        <label>{t('endTime')}<input type="time" required value={form.end_time} onChange={(event) => update('end_time', event.target.value)} /></label>
        <label>{t('room')}<input maxLength={50} value={form.room} onChange={(event) => update('room', event.target.value)} /></label>
      </div>
      <div className="form-actions">
        <button className="primary-button compact-action" disabled={busy || !classes.length || !subjects.length || !faculty.length}>{busy ? t('saving') : t('saveChanges')}</button>
        <button type="button" className="secondary-button" onClick={onClose}>{t('cancel')}</button>
      </div>
    </form>
  );
}
