import { useCallback, useEffect, useMemo, useState } from 'react';
import { ClipboardCheck, Eye, History } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import '../modules.css';

const attendanceStatuses = ['present', 'absent', 'late', 'on_leave'];

function localDate() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function monthStart() {
  return `${localDate().slice(0, 7)}-01`;
}

function timetableLabel(item) {
  return `${item.subjects?.code || item.subjects?.name} · ${item.classes?.name} · ${item.classes?.division} · ${item.lecture_number}`;
}

export default function StudentAttendance() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const isFaculty = user?.role === 'faculty';
  const canReview = ['university_admin', 'principal', 'hod'].includes(user?.role);
  const [timetable, setTimetable] = useState([]);
  const [timetableId, setTimetableId] = useState('');
  const [attendanceDate, setAttendanceDate] = useState(localDate);
  const [roster, setRoster] = useState([]);
  const [session, setSession] = useState(null);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [timetableLoading, setTimetableLoading] = useState(isFaculty);
  const [submitting, setSubmitting] = useState(false);
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(localDate);
  const [sessions, setSessions] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [selectedSession, setSelectedSession] = useState(null);
  const [correctionRequests, setCorrectionRequests] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [showAudit, setShowAudit] = useState(false);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [error, setError] = useState('');
  const [historyError, setHistoryError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [correctionDraft, setCorrectionDraft] = useState(null);

  useEffect(() => {
    if (!isFaculty) return undefined;
    let active = true;
    apiRequest(`/timetable?faculty_id=${encodeURIComponent(user.id)}`)
      .then(({ timetable: rows }) => {
        if (!active) return;
        setTimetable(rows);
        if (rows.length) setTimetableId(rows[0].id);
      })
      .catch((loadError) => { if (active) setError(loadError.message); })
      .finally(() => { if (active) setTimetableLoading(false); });
    return () => { active = false; };
  }, [isFaculty, user.id]);

  const loadRoster = useCallback(async () => {
    if (!isFaculty || !timetableId || !attendanceDate) {
      setRoster([]);
      setSession(null);
      setRosterLoading(false);
      return;
    }
    const lecture = timetable.find((item) => item.id === timetableId);
    if (!lecture) return;
    setRosterLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({
        timetable_id: timetableId,
        from: attendanceDate,
        to: attendanceDate,
      });
      const { sessions: existingSessions } = await apiRequest(`/attendance/sessions?${params}`);
      const existing = existingSessions[0];
      if (existing) {
        const { records } = await apiRequest(`/attendance/sessions/${existing.id}/records`);
        setSession(existing);
        setRoster(records.map((record) => ({
          id: record.student_id,
          roll_number: record.students.roll_number,
          full_name: record.students.full_name,
          attendanceRecordId: record.id,
          status: record.status,
        })));
      } else {
        const { students } = await apiRequest(`/students?class_id=${encodeURIComponent(lecture.class_id)}`);
        setSession(null);
        setRoster(students.map((student) => ({ ...student, status: '' })));
      }
    } catch (loadError) {
      setError(loadError.message);
      setRoster([]);
      setSession(null);
    } finally {
      setRosterLoading(false);
    }
  }, [attendanceDate, isFaculty, timetable, timetableId]);

  useEffect(() => { loadRoster(); }, [loadRoster]);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const params = new URLSearchParams();
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      const query = params.toString();
      const { sessions: rows } = await apiRequest(`/attendance/sessions${query ? `?${query}` : ''}`);
      setSessions(rows);
    } catch (loadError) {
      setHistoryError(loadError.message);
    } finally {
      setHistoryLoading(false);
    }
  }, [from, to]);

  useEffect(() => { loadHistory(); }, [loadHistory]);

  const loadCorrectionRequests = useCallback(async () => {
    try {
      const query = canReview ? '?status=pending' : '';
      const { requests } = await apiRequest(`/attendance/corrections${query}`);
      setCorrectionRequests(requests);
    } catch (loadError) {
      setHistoryError(loadError.message);
    }
  }, [canReview]);

  useEffect(() => { loadCorrectionRequests(); }, [loadCorrectionRequests]);

  const counts = useMemo(() => roster.reduce((result, student) => {
    if (student.status) result[student.status] += 1;
    return result;
  }, { present: 0, absent: 0, late: 0, on_leave: 0 }), [roster]);
  const allMarked = roster.length > 0 && roster.every((student) => attendanceStatuses.includes(student.status));

  function setStudentStatus(studentId, status) {
    if (session) return;
    setRoster((current) => current.map((student) => (
      student.id === studentId ? { ...student, status } : student
    )));
  }

  async function submitAttendance(event) {
    event.preventDefault();
    setSubmitting(true);
    setActionError('');
    setNotice('');
    try {
      await apiRequest('/attendance/submit', {
        method: 'POST',
        body: JSON.stringify({
          timetable_id: timetableId,
          attendance_date: attendanceDate,
          records: roster.map(({ id, status }) => ({ student_id: id, status })),
        }),
      });
      setNotice(t('attendanceSubmittedLocked'));
      await Promise.all([loadRoster(), loadHistory()]);
    } catch (submitError) {
      setActionError(submitError.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function openSession(item) {
    setActionError('');
    try {
      const { records } = await apiRequest(`/attendance/sessions/${item.id}/records`);
      setSelectedSession({ ...item, records });
    } catch (loadError) {
      setActionError(loadError.message);
    }
  }

  async function submitCorrection(event) {
    event.preventDefault();
    setActionError('');
    setNotice('');
    try {
      await apiRequest('/attendance/corrections', {
        method: 'POST',
        body: JSON.stringify({
          student_attendance_id: correctionDraft.attendanceRecordId,
          requested_status: correctionDraft.requested_status,
          reason: correctionDraft.reason,
        }),
      });
      setCorrectionDraft(null);
      setNotice(t('correctionSubmitted'));
      await loadCorrectionRequests();
    } catch (requestError) {
      setActionError(requestError.message);
    }
  }

  async function decideCorrection(request, decision) {
    setActionError('');
    setNotice('');
    try {
      await apiRequest(`/attendance/corrections/${request.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ decision }),
      });
      setNotice(t(decision === 'approved' ? 'correctionApproved' : 'correctionRejected'));
      await Promise.all([loadCorrectionRequests(), loadHistory()]);
      if (selectedSession) await openSession(selectedSession);
    } catch (reviewError) {
      setActionError(reviewError.message);
    }
  }

  async function loadAudit() {
    setLoadingAudit(true);
    setActionError('');
    try {
      const { audit_logs: rows } = await apiRequest('/attendance/audit');
      setAuditLogs(rows);
      setShowAudit(true);
    } catch (auditError) {
      setActionError(auditError.message);
    } finally {
      setLoadingAudit(false);
    }
  }

  return (
    <section className="module-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t('attendanceModule')}</p>
          <h1>{t('studentAttendance')}</h1>
          <p className="muted">{t('studentAttendanceDescription')}</p>
        </div>
      </div>
      {error && <div className="notice error" role="alert">{error}<button className="text-button" onClick={loadRoster}>{t('retry')}</button></div>}
      {actionError && <div className="notice error" role="alert">{actionError}</div>}
      {notice && <div className="notice info" role="status">{notice}</div>}

      {isFaculty && (
        <div className="panel">
          <div className="panel-heading">
            <div><h2>{t('markStudentAttendance')}</h2><p className="muted">{t('attendanceAllRosterRequired')}</p></div>
            <span className="attendance-entry-icon"><ClipboardCheck size={19} /></span>
          </div>
          <div className="attendance-controls">
            <label>{t('lecture')}<select value={timetableId} disabled={timetableLoading || !timetable.length} onChange={(event) => setTimetableId(event.target.value)}>
              {timetableLoading && <option value="">{t('loading')}</option>}
              {!timetableLoading && !timetable.length && <option value="">{t('noLecturesAvailable')}</option>}
              {timetable.map((item) => <option key={item.id} value={item.id}>{timetableLabel(item)}</option>)}
            </select></label>
            <label>{t('date')}<input type="date" max={localDate()} value={attendanceDate} onChange={(event) => setAttendanceDate(event.target.value)} /></label>
            {session && <span className="locked-indicator">{t('attendanceLocked')}</span>}
          </div>
          {rosterLoading ? (
            <div className="loading-inline" role="status">{t('loadingRoster')}</div>
          ) : !roster.length ? (
            <div className="empty-table"><ClipboardCheck size={25} /><p>{timetable.length ? t('noStudentsInClass') : t('noLecturesAvailable')}</p></div>
          ) : (
            <>
              <div className="attendance-counts">
                {attendanceStatuses.map((status) => <span key={status} className={`status-pill attendance-${status}`}>{t(status === 'on_leave' ? 'onLeave' : status)} {counts[status]}</span>)}
                <span className="attendance-total">{t('markedOf', { marked: Object.values(counts).reduce((sum, value) => sum + value, 0), total: roster.length })}</span>
              </div>
              <div className="table-scroll">
                <table className="data-table">
                  <thead><tr><th>{t('rollNumber')}</th><th>{t('studentName')}</th><th>{t('attendanceStatus')}</th></tr></thead>
                  <tbody>
                    {roster.map((student) => (
                      <tr key={student.id}>
                        <td>{student.roll_number}</td>
                        <td className="primary-cell">{student.full_name}</td>
                        <td>
                          {session ? (
                            <span className={`status-pill attendance-${student.status}`}>{t(student.status === 'on_leave' ? 'onLeave' : student.status)}</span>
                          ) : (
                            <select className="status-select" required aria-label={`${t('attendanceStatus')} ${student.full_name}`} value={student.status} onChange={(event) => setStudentStatus(student.id, event.target.value)}>
                              <option value="">{t('selectAttendanceStatus')}</option>
                              {attendanceStatuses.map((status) => <option key={status} value={status}>{t(status === 'on_leave' ? 'onLeave' : status)}</option>)}
                            </select>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!session && <div className="form-actions attendance-submit">
                <button className="primary-button compact-action" disabled={submitting || !allMarked} onClick={submitAttendance}>{submitting ? t('submitting') : t('submitAndLock')}</button>
                {!allMarked && <span className="muted">{t('markEveryStudent')}</span>}
              </div>}
            </>
          )}
        </div>
      )}

      <div className="panel">
        <div className="panel-heading">
          <div><h2>{t('attendanceHistory')}</h2><p className="muted">{t('attendanceHistoryDescription')}</p></div>
          <History size={19} color="#168c82" />
        </div>
        <div className="table-toolbar">
          <label className="date-filter">{t('from')}<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
          <label className="date-filter">{t('to')}<input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
        </div>
        {historyError && <div className="notice error" role="alert">{historyError}<button className="text-button" onClick={loadHistory}>{t('retry')}</button></div>}
        {historyLoading ? (
          <div className="loading-inline" role="status">{t('loading')}</div>
        ) : !sessions.length ? (
          <div className="empty-table"><History size={25} /><p>{t('noAttendanceSessions')}</p></div>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>{t('date')}</th><th>{t('class')}</th><th>{t('subject')}</th><th>{t('facultyName')}</th><th>{t('submittedAt')}</th><th>{t('records')}</th></tr></thead>
              <tbody>
                {sessions.map((item) => (
                  <tr key={item.id}>
                    <td>{item.attendance_date}</td>
                    <td className="primary-cell">{item.timetables.classes.name}<small className="cell-subtitle">{t('semesterShort')} {item.timetables.classes.semester} · {item.timetables.classes.division}</small></td>
                    <td>{item.timetables.subjects.name}</td>
                    <td>{item.timetables.faculty.profiles.full_name}</td>
                    <td>{new Date(item.submitted_at).toLocaleString()}</td>
                    <td><button className="row-action" onClick={() => openSession(item)}><Eye size={15} />{t('view')}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selectedSession && (
        <div className="panel">
          <div className="panel-heading">
            <div><h2>{t('sessionRecords')}</h2><p className="muted">{selectedSession.attendance_date} · {selectedSession.timetables.classes.name} · {selectedSession.timetables.subjects.name}</p></div>
            <button className="secondary-button" onClick={() => setSelectedSession(null)}>{t('close')}</button>
          </div>
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>{t('rollNumber')}</th><th>{t('studentName')}</th><th>{t('status')}</th>{isFaculty && <th>{t('actions')}</th>}</tr></thead>
              <tbody>
                {selectedSession.records.map((record) => (
                  <tr key={record.id}>
                    <td>{record.students.roll_number}</td><td className="primary-cell">{record.students.full_name}</td>
                    <td><span className={`status-pill attendance-${record.status}`}>{t(record.status === 'on_leave' ? 'onLeave' : record.status)}</span></td>
                    {isFaculty && <td><button className="row-action" onClick={() => setCorrectionDraft({ attendanceRecordId: record.id, original_status: record.status, requested_status: '', reason: '' })}>{t('requestCorrection')}</button></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {correctionDraft && (
            <form className="editor-panel correction-form" onSubmit={submitCorrection}>
              <label>{t('requestedStatus')}<select required value={correctionDraft.requested_status} onChange={(event) => setCorrectionDraft({ ...correctionDraft, requested_status: event.target.value })}>
                <option value="">{t('selectAttendanceStatus')}</option>
                {attendanceStatuses.filter((status) => status !== correctionDraft.original_status).map((status) => <option key={status} value={status}>{t(status === 'on_leave' ? 'onLeave' : status)}</option>)}
              </select></label>
              <label>{t('correctionReason')}<textarea required minLength={5} maxLength={1000} value={correctionDraft.reason} onChange={(event) => setCorrectionDraft({ ...correctionDraft, reason: event.target.value })} /></label>
              <button className="primary-button compact-action">{t('submitCorrection')}</button>
              <button type="button" className="secondary-button" onClick={() => setCorrectionDraft(null)}>{t('cancel')}</button>
            </form>
          )}
        </div>
      )}

      {correctionRequests.length > 0 && (
        <div className="panel">
          <div className="panel-heading"><div><h2>{canReview ? t('pendingCorrections') : t('myCorrectionRequests')}</h2><p className="muted">{t('correctionRequestDescription')}</p></div><span className="live-dot">{correctionRequests.length}</span></div>
          <div className="correction-list">
            {correctionRequests.map((request) => {
              const details = request.student_attendance;
              const student = details.students;
              const sessionInfo = details.attendance_sessions;
              return (
                <article className="correction-card" key={request.id}>
                  <div>
                    <b>{student.full_name} <span>#{student.roll_number}</span></b>
                    <p>{sessionInfo.attendance_date} · {t('requestedStatus')}: {t(request.requested_status === 'on_leave' ? 'onLeave' : request.requested_status)}</p>
                    <p>{request.reason}</p>
                  </div>
                  {canReview && <div className="form-actions">
                    <button className="primary-button compact-action" onClick={() => decideCorrection(request, 'approved')}>{t('approve')}</button>
                    <button className="secondary-button danger-button" onClick={() => decideCorrection(request, 'rejected')}>{t('reject')}</button>
                  </div>}
                </article>
              );
            })}
          </div>
        </div>
      )}

      {canReview && (
        <div className="panel">
          <div className="panel-heading"><div><h2>{t('attendanceAudit')}</h2><p className="muted">{t('attendanceAuditDescription')}</p></div><button className="secondary-button" onClick={showAudit ? () => setShowAudit(false) : loadAudit}>{loadingAudit ? t('loading') : showAudit ? t('hideAudit') : t('loadAudit')}</button></div>
          {showAudit && (!auditLogs.length ? <div className="empty-table"><History size={25} /><p>{t('noAuditRecords')}</p></div> : (
            <div className="table-scroll"><table className="data-table">
              <thead><tr><th>{t('date')}</th><th>{t('studentName')}</th><th>{t('originalStatus')}</th><th>{t('modifiedStatus')}</th><th>{t('reviewedBy')}</th></tr></thead>
              <tbody>{auditLogs.map((entry) => (
                <tr key={entry.id}>
                  <td>{entry.student_attendance.attendance_sessions.attendance_date}</td>
                  <td className="primary-cell">{entry.student_attendance.students.full_name}</td>
                  <td>{t(entry.original_status === 'on_leave' ? 'onLeave' : entry.original_status)}</td>
                  <td>{t(entry.modified_status === 'on_leave' ? 'onLeave' : entry.modified_status)}</td>
                  <td>{entry.actor?.full_name || '—'}</td>
                </tr>
              ))}</tbody>
            </table></div>
          ))}
        </div>
      )}
    </section>
  );
}
