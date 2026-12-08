import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from 'recharts';
import { ArrowUpRight, BookOpen, CalendarCheck, ClipboardList, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';

const statusColors = {
  present: '#14977f',
  absent: '#e45d63',
  late: '#e5a13c',
  on_leave: '#548bd5',
};

function MetricCard({ label, value, note, icon: Icon }) {
  return (
    <article className="stat-card">
      <div className="stat-icon"><Icon size={20} /></div>
      <p>{label}</p>
      <strong>{value ?? '—'}</strong>
      <span>{note}</span>
    </article>
  );
}

function AttendanceChart({ attendance, t }) {
  const data = [
    { key: 'present', name: t('present'), value: attendance.present },
    { key: 'absent', name: t('absent'), value: attendance.absent },
    { key: 'late', name: t('late'), value: attendance.late },
    { key: 'on_leave', name: t('onLeave'), value: attendance.on_leave },
  ].filter((entry) => entry.value > 0);

  if (!data.length) return <p className="empty-chart">{t('noAttendanceToday')}</p>;
  return (
    <div className="attendance-chart">
      <ResponsiveContainer width="100%" height={230}>
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius={58} outerRadius={88} paddingAngle={3}>
            {data.map((entry) => <Cell key={entry.key} fill={statusColors[entry.key]} />)}
          </Pie>
          <Tooltip />
        </PieChart>
      </ResponsiveContainer>
      <div className="chart-legend">
        {data.map((entry) => (
          <span key={entry.key}>
            <i style={{ backgroundColor: statusColors[entry.key] }} />
            {entry.name}<b>{entry.value}</b>
          </span>
        ))}
      </div>
    </div>
  );
}

function DepartmentChart({ data, t }) {
  if (!data.length || !data.some((item) => Number(item.present_count) + Number(item.absent_count)
      + Number(item.late_count) + Number(item.on_leave_count) > 0)) {
    return <p className="empty-chart">{t('noAttendanceToday')}</p>;
  }
  return (
    <ResponsiveContainer width="100%" height={270}>
      <BarChart data={data} margin={{ top: 8, right: 12, left: -18, bottom: 8 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="department_name" tick={{ fontSize: 11 }} />
        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
        <Tooltip />
        <Bar dataKey="present_count" name={t('present')} stackId="attendance" fill={statusColors.present} />
        <Bar dataKey="absent_count" name={t('absent')} stackId="attendance" fill={statusColors.absent} />
        <Bar dataKey="late_count" name={t('late')} stackId="attendance" fill={statusColors.late} />
        <Bar dataKey="on_leave_count" name={t('onLeave')} stackId="attendance" fill={statusColors.on_leave} radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export default function Dashboard() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await apiRequest('/dashboard/summary'));
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const summary = data?.summary;
  const isFaculty = user?.role === 'faculty';
  const metrics = useMemo(() => {
    if (!summary) return [];
    if (isFaculty) {
      return [
        { label: t('assignedSubjects'), value: summary.assignedSubjects, note: t('basedOnTimetable'), icon: BookOpen },
        { label: t('todaysClasses'), value: summary.todayClasses, note: summary.date, icon: CalendarCheck },
        { label: t('accessibleStudents'), value: summary.students, note: t('assignedClasses'), icon: Users },
        { label: t('todaysAttendance'), value: summary.todayAttendance.total, note: t('studentRecords'), icon: ClipboardList },
      ];
    }
    return [
      { label: t('totalStudents'), value: summary.students, note: t('accessibleRecords'), icon: Users },
      { label: t('totalFaculty'), value: summary.faculty, note: t('accessibleRecords'), icon: BookOpen },
      { label: t('totalDepartments'), value: summary.departments, note: t('accessibleRecords'), icon: ClipboardList },
      { label: t('todaysClasses'), value: summary.todayClasses, note: summary.date, icon: CalendarCheck },
    ];
  }, [isFaculty, summary, t]);

  const pageTitle = user?.role === 'principal'
    ? t('principalDashboard')
    : user?.role === 'hod'
      ? t('hodDashboard')
      : user?.role === 'faculty'
        ? t('facultyDashboard')
        : t('adminDashboard');
  const attendance = summary?.todayAttendance;
  const todaySchedule = data?.todaySchedule ?? [];
  const departmentData = data?.attendanceByDepartment ?? [];

  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t('academicOverview')}</p>
          <h1>{t('welcome')}, {user?.full_name?.split(' ')[0] || t('there')}</h1>
          <p className="muted">{pageTitle}</p>
        </div>
        {summary && <div className="date-pill">{summary.date}</div>}
      </div>

      {error && (
        <div className="notice error" role="alert">
          <span>{t('dashboardLoadError')}: {error}</span>
          <button className="text-button" onClick={load}>{t('retry')}</button>
        </div>
      )}
      {loading && <div className="loading-inline" role="status">{t('loadingDashboard')}</div>}

      {!loading && summary && (
        <>
          <section className="stats-grid" aria-label={t('dashboardMetrics')}>
            {metrics.map((metric) => <MetricCard key={metric.label} {...metric} />)}
          </section>

          <section className="dashboard-grid">
            <article className="panel">
              <div className="panel-heading">
                <div><h2>{t('todaysAttendance')}</h2><p className="muted">{t('attendanceDistribution')}</p></div>
                <span className="live-dot">{attendance.total} {t('studentRecords')}</span>
              </div>
              <AttendanceChart attendance={attendance} t={t} />
            </article>

            {!isFaculty && (
              <article className="panel">
                <div className="panel-heading">
                  <div><h2>{t('departmentAttendance')}</h2><p className="muted">{t('todaysAttendanceByDepartment')}</p></div>
                </div>
                <DepartmentChart data={departmentData} t={t} />
              </article>
            )}

            {isFaculty && (
              <article className="panel">
                <div className="panel-heading">
                  <div><h2>{t('todaysTimetable')}</h2><p className="muted">{t('assignedLectures')}</p></div>
                </div>
                {todaySchedule.length ? (
                  <div className="schedule-list">
                    {todaySchedule.map((lecture) => (
                      <div className="schedule-row" key={lecture.id}>
                        <time>{String(lecture.start_time).slice(0, 5)}–{String(lecture.end_time).slice(0, 5)}</time>
                        <div>
                          <b>{lecture.subjects?.name || lecture.subjects?.code}</b>
                          <span>{lecture.classes?.name} · {t('semesterShort')} {lecture.classes?.semester} · {lecture.classes?.division}</span>
                        </div>
                        <small>{t('lectureShort')} {lecture.lecture_number}</small>
                      </div>
                    ))}
                  </div>
                ) : <p className="empty-chart">{t('noLecturesToday')}</p>}
              </article>
            )}
          </section>

          <section className="quick-links">
            <h2>{t('quickAccess')}</h2>
            <div className="shortcut-grid">
              <Link className="shortcut" to="/student-attendance">
                <span><ClipboardList size={20} /></span><b>{t('studentAttendance')}</b><ArrowUpRight size={15} className="shortcut-arrow" />
              </Link>
              <Link className="shortcut" to="/timetable">
                <span><CalendarCheck size={20} /></span><b>{t('timetable')}</b><ArrowUpRight size={15} className="shortcut-arrow" />
              </Link>
            </div>
          </section>
        </>
      )}
    </>
  );
}
