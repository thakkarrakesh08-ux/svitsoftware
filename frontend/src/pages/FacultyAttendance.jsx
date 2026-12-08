import { useCallback, useEffect, useState } from 'react';
import { UserCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import '../modules.css';

function localDate() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export default function FacultyAttendance() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const isFaculty = user?.role === 'faculty';
  const [date, setDate] = useState(localDate);
  const [status, setStatus] = useState('');
  const [attendance, setAttendance] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadAttendance = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ from: date, to: date });
      const result = await apiRequest(`/faculty-attendance?${params}`);
      setAttendance(result.attendance);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [date]);

  useEffect(() => { loadAttendance(); }, [loadAttendance]);

  const alreadyMarked = attendance.some(
    (record) => record.faculty_id === user?.id && record.attendance_date === date,
  );

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiRequest('/faculty-attendance', {
        method: 'POST',
        body: JSON.stringify({ attendance_date: date, status }),
      });
      setNotice(t('facultyAttendanceSaved'));
      setStatus('');
      await loadAttendance();
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="module-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t('attendanceModule')}</p>
          <h1>{t('facultyAttendance')}</h1>
          <p className="muted">{t('facultyAttendanceDescription')}</p>
        </div>
      </div>
      {error && <div className="notice error" role="alert">{error}<button className="text-button" onClick={loadAttendance}>{t('retry')}</button></div>}
      {notice && <div className="notice info" role="status">{notice}</div>}

      <div className="panel attendance-entry-panel">
        <div className="panel-heading">
          <div><h2>{isFaculty ? t('markYourAttendance') : t('attendanceRecords')}</h2><p className="muted">{t('oneFacultyEntryPerDay')}</p></div>
          <span className="attendance-entry-icon"><UserCheck size={19} /></span>
        </div>
        {isFaculty && (
          <form className="faculty-attendance-form" onSubmit={submit}>
            <label>{t('date')}<input type="date" required max={localDate()} value={date} onChange={(event) => { setDate(event.target.value); setStatus(''); }} /></label>
            <label>{t('attendanceStatus')}<select required value={status} onChange={(event) => setStatus(event.target.value)} disabled={alreadyMarked}>
              <option value="">{t('selectAttendanceStatus')}</option>
              <option value="present">{t('present')}</option>
              <option value="absent">{t('absent')}</option>
              <option value="on_leave">{t('onLeave')}</option>
            </select></label>
            {alreadyMarked ? (
              <span className="status-pill status-active">{t('alreadyRecorded')}</span>
            ) : (
              <button className="primary-button compact-action" disabled={busy || !status}>{busy ? t('saving') : t('submitAttendance')}</button>
            )}
          </form>
        )}
      </div>

      <div className="panel">
        <div className="panel-heading">
          <div><h2>{t('facultyAttendanceHistory')}</h2><p className="muted">{t('recordsVisibleByRole')}</p></div>
          <label className="date-filter">{t('date')}<input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
        </div>
        {loading ? (
          <div className="loading-inline" role="status">{t('loading')}</div>
        ) : !attendance.length ? (
          <div className="empty-table"><UserCheck size={25} /><p>{t('noFacultyAttendance')}</p></div>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>{t('facultyName')}</th><th>{t('date')}</th><th>{t('status')}</th><th>{t('recordedAt')}</th></tr></thead>
              <tbody>
                {attendance.map((record) => (
                  <tr key={record.id}>
                    <td className="primary-cell">{record.profiles?.full_name || '—'}</td>
                    <td>{record.attendance_date}</td>
                    <td><span className={`status-pill attendance-${record.status}`}>{record.status === 'on_leave' ? t('onLeave') : t(record.status)}</span></td>
                    <td>{new Date(record.marked_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
