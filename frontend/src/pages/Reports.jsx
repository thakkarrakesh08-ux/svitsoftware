import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { Download, FileBarChart, FileText } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { apiRequest } from '../lib/api';
import '../modules.css';

const reportTypes = ['all', 'student', 'faculty', 'subject', 'monthly'];
const colors = { present: '#14977f', absent: '#e45d63', late: '#e5a13c', on_leave: '#548bd5' };

function localDate() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function monthStart() {
  return `${localDate().slice(0, 7)}-01`;
}

export default function Reports() {
  const { t } = useTranslation();
  const [classes, setClasses] = useState([]);
  const [classId, setClassId] = useState('');
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(localDate);
  const [reportType, setReportType] = useState('all');
  const [page, setPage] = useState(1);
  const [reportRows, setReportRows] = useState([]);
  const [facultyAttendance, setFacultyAttendance] = useState([]);
  const [exporting, setExporting] = useState(false);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => { setPage(1); }, [reportRows, reportType, search]);

  useEffect(() => {
    apiRequest('/classes')
      .then(({ classes: rows }) => setClasses(rows))
      .catch((loadError) => setError(loadError.message));
  }, []);

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const reportParams = new URLSearchParams();
      if (from) reportParams.set('from', from);
      if (to) reportParams.set('to', to);
      if (classId) reportParams.set('class_id', classId);
      const facultyParams = new URLSearchParams();
      if (from) facultyParams.set('from', from);
      if (to) facultyParams.set('to', to);
      const [reportResult, facultyResult] = await Promise.all([
        apiRequest(`/attendance/reports?${reportParams}`),
        apiRequest(`/faculty-attendance?${facultyParams}`),
      ]);
      setReportRows(reportResult.reports);
      setFacultyAttendance(facultyResult.attendance);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [classId, from, to]);

  useEffect(() => { loadReports(); }, [loadReports]);

  const filteredRows = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    return reportRows.filter((row) => (
      (reportType === 'all' || row.report_type === reportType)
      && (!term || row.entity_label?.toLocaleLowerCase().includes(term))
    ));
  }, [reportRows, reportType, search]);
  const pageSize = 10;
  const pageCount = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const visibleRows = filteredRows.slice((page - 1) * pageSize, page * pageSize);
  const attendanceTotals = useMemo(() => reportRows.filter((row) => row.report_type === 'student').reduce((totals, row) => {
    totals.present += Number(row.present_count);
    totals.absent += Number(row.absent_count);
    totals.late += Number(row.late_count);
    totals.on_leave += Number(row.on_leave_count);
    return totals;
  }, { present: 0, absent: 0, late: 0, on_leave: 0 }), [reportRows]);
  const chartData = Object.entries(attendanceTotals).map(([key, value]) => ({
    key,
    name: t(key === 'on_leave' ? 'onLeave' : key),
    value,
  }));
  const facultyStatusCount = (status) => facultyAttendance.filter((record) => record.status === status).length;

  async function exportExcel() {
    setExporting(true);
    setError('');
    try {
      const { createXlsxWorkbook, downloadFile } = await import('../lib/exports');
      const reportSheet = [
        ['Report type', 'Record', 'Lectures', 'Present', 'Absent', 'Late', 'On leave'],
        ...filteredRows.map((row) => [
          row.report_type,
          row.entity_label,
          Number(row.lecture_count),
          Number(row.present_count),
          Number(row.absent_count),
          Number(row.late_count),
          Number(row.on_leave_count),
        ]),
      ];
      const facultySheet = [
        ['Date', 'Faculty', 'Status', 'Recorded at'],
        ...facultyAttendance.map((record) => [
          record.attendance_date,
          record.profiles?.full_name || '',
          record.status,
          record.marked_at,
        ]),
      ];
      downloadFile(
        createXlsxWorkbook([
          { name: 'Student reports', rows: reportSheet },
          { name: 'Faculty attendance', rows: facultySheet },
        ]),
        `edutrack-attendance-${to || 'all-dates'}.xlsx`,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
    } catch (exportError) {
      setError(exportError.message);
    } finally {
      setExporting(false);
    }
  }

  async function exportPdf() {
    setExporting(true);
    setError('');
    try {
      const { jsPDF } = await import('jspdf');
      const document = new jsPDF({ orientation: 'landscape' });
      document.setFontSize(16);
      document.text('EduTrack Attendance Report', 14, 17);
      document.setFontSize(9);
      document.text(`Date range: ${from || 'all'} to ${to || 'all'}`, 14, 25);
      let y = 35;
      const writeLine = (line) => {
        const lines = document.splitTextToSize(line, 266);
        if (y + lines.length * 5 + 5 > 195) {
          document.addPage();
          y = 18;
        }
        document.text(lines, 14, y);
        y += lines.length * 5 + 3;
      };
      writeLine('Type | Record | Lectures | Present | Absent | Late | On leave');
      for (const row of filteredRows) {
        writeLine(`${row.report_type} | ${row.entity_label} | ${row.lecture_count} | ${row.present_count} | ${row.absent_count} | ${row.late_count} | ${row.on_leave_count}`);
      }
      y += 6;
      writeLine('Faculty attendance: date | faculty | status | recorded at');
      for (const record of facultyAttendance) {
        writeLine(`${record.attendance_date} | ${record.profiles?.full_name || ''} | ${record.status} | ${record.marked_at}`);
      }
      document.save(`edutrack-attendance-${to || 'all-dates'}.pdf`);
    } catch (exportError) {
      setError(exportError.message);
    } finally {
      setExporting(false);
    }
  }

  return (
    <section className="module-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t('analytics')}</p>
          <h1>{t('reports')}</h1>
          <p className="muted">{t('reportsDescription')}</p>
        </div>
        <div className="export-actions">
          <button className="secondary-button" disabled={exporting || loading} onClick={exportPdf}><FileText size={14} />{exporting ? t('exporting') : t('exportPdf')}</button>
          <button className="primary-button compact-action" disabled={exporting || loading} onClick={exportExcel}><Download size={14} />{exporting ? t('exporting') : t('exportExcel')}</button>
        </div>
      </div>
      {error && <div className="notice error" role="alert">{error}<button className="text-button" onClick={loadReports}>{t('retry')}</button></div>}

      <div className="panel">
        <div className="table-toolbar report-filters">
          <label className="date-filter">{t('from')}<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
          <label className="date-filter">{t('to')}<input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
          <label className="filter-field"><span>{t('class')}</span><select value={classId} onChange={(event) => setClassId(event.target.value)}>
            <option value="">{t('allClasses')}</option>
            {classes.map((item) => <option key={item.id} value={item.id}>{item.name} · {t('semesterShort')} {item.semester} · {item.division}</option>)}
          </select></label>
          <label className="filter-field"><span>{t('reportType')}</span><select value={reportType} onChange={(event) => setReportType(event.target.value)}>
            {reportTypes.map((type) => <option key={type} value={type}>{t(`reportType_${type}`)}</option>)}
          </select></label>
          <button className="secondary-button" onClick={loadReports}>{t('applyFilters')}</button>
        </div>
      </div>

      {loading ? (
        <div className="panel loading-inline" role="status">{t('loadingReports')}</div>
      ) : (
        <>
          <div className="report-summary-grid">
            {Object.entries(attendanceTotals).map(([key, value]) => (
              <article className="report-summary-card" key={key}>
                <span style={{ backgroundColor: colors[key] }} />
                <p>{t(key === 'on_leave' ? 'onLeave' : key)}</p>
                <b>{value}</b>
              </article>
            ))}
          </div>

          <div className="panel report-chart-panel">
            <div className="panel-heading"><div><h2>{t('studentAttendanceTotals')}</h2><p className="muted">{t('reportDateRange', { from, to })}</p></div></div>
            {attendanceTotals.present + attendanceTotals.absent + attendanceTotals.late + attendanceTotals.on_leave === 0 ? (
              <div className="empty-table"><FileBarChart size={25} /><p>{t('noReportData')}</p></div>
            ) : (
              <ResponsiveContainer width="100%" height={250}>
                <BarChart data={chartData} margin={{ top: 8, right: 12, left: -18, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="value" name={t('studentRecords')} radius={[5, 5, 0, 0]}>
                    {chartData.map((item) => <Cell key={item.key} fill={colors[item.key]} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>

          <div className="panel">
            <div className="panel-heading"><div><h2>{t('attendanceReports')}</h2><p className="muted">{t('reportsDescription')}</p></div></div>
            <div className="table-toolbar">
              <label className="search-field module-search">
                <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t('searchReports')} />
              </label>
            </div>
            {!visibleRows.length ? (
              <div className="empty-table"><FileBarChart size={25} /><p>{reportRows.length ? t('noSearchResults') : t('noReportData')}</p></div>
            ) : (
              <div className="table-scroll"><table className="data-table">
                <thead><tr><th>{t('reportType')}</th><th>{t('record')}</th><th>{t('lectures')}</th><th>{t('present')}</th><th>{t('absent')}</th><th>{t('late')}</th><th>{t('onLeave')}</th></tr></thead>
                <tbody>{visibleRows.map((row) => (
                  <tr key={`${row.report_type}-${row.entity_id || row.entity_label}`}>
                    <td>{t(`reportType_${row.report_type}`)}</td>
                    <td className="primary-cell">{row.entity_label}</td>
                    <td>{row.lecture_count}</td>
                    <td>{row.present_count}</td>
                    <td>{row.absent_count}</td>
                    <td>{row.late_count}</td>
                    <td>{row.on_leave_count}</td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
            {visibleRows.length > 0 && <div className="pagination">
              <span>{t('showingRows', { from: (page - 1) * pageSize + 1, to: Math.min(page * pageSize, filteredRows.length), count: filteredRows.length })}</span>
              <div>
                <button className="secondary-button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>{t('previous')}</button>
                <span>{page} / {pageCount}</span>
                <button className="secondary-button" disabled={page >= pageCount} onClick={() => setPage((value) => value + 1)}>{t('next')}</button>
              </div>
            </div>}
          </div>

          <div className="panel">
            <div className="panel-heading"><div><h2>{t('facultyAttendance')}</h2><p className="muted">{t('facultyAttendanceDescription')}</p></div></div>
            <div className="attendance-counts">
              {['present', 'absent', 'on_leave'].map((status) => <span key={status} className={`status-pill attendance-${status}`}>{t(status === 'on_leave' ? 'onLeave' : status)} {facultyStatusCount(status)}</span>)}
            </div>
            {!facultyAttendance.length ? (
              <div className="empty-table"><FileBarChart size={25} /><p>{t('noFacultyAttendance')}</p></div>
            ) : (
              <div className="table-scroll"><table className="data-table">
                <thead><tr><th>{t('date')}</th><th>{t('facultyName')}</th><th>{t('status')}</th></tr></thead>
                <tbody>{facultyAttendance.map((record) => (
                  <tr key={record.id}>
                    <td>{record.attendance_date}</td>
                    <td className="primary-cell">{record.profiles?.full_name || '—'}</td>
                    <td><span className={`status-pill attendance-${record.status}`}>{t(record.status === 'on_leave' ? 'onLeave' : record.status)}</span></td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
