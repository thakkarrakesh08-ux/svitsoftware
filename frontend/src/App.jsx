import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AuthProvider, useAuth } from './context/AuthContext';
import SignIn from './components/SignIn';
import Layout from './components/Layout';
import Dashboard from './pages/Dashboard';
import Students from './pages/Students';
import Timetable from './pages/Timetable';
import Organization from './pages/Organization';
import StudentAttendance from './pages/StudentAttendance';
import FacultyAttendance from './pages/FacultyAttendance';
import Reports from './pages/Reports';
import LessonPlans from './pages/LessonPlans';
import Notifications from './pages/Notifications';
import Assignments from './pages/Assignments';
import './dashboard.css';
import './modules.css';

const modules = [
  { path: 'organization', title: 'organization', roles: ['admin', 'principal', 'hod'] },
  { path: 'settings', title: 'settings', roles: ['admin', 'principal', 'hod'] },
];

function LoadingScreen() {
  return <div className="loading-screen" role="status"><div className="spinner" />Loading EduTrack…</div>;
}

function RequireAuth() {
  const { t } = useTranslation();
  const { session, user, loading, profileError, refreshProfile } = useAuth();
  const location = useLocation();

  if (loading) return <LoadingScreen />;
  if (!session) return <Navigate to="/login" replace state={{ from: location }} />;
  if (!user) {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <h1>{t('profileAccessRequired')}</h1>
          <p className="muted">
            {profileError || t('profileInactive')}
          </p>
          <p className="muted">{t('profileProvisioningHelp')}</p>
          <button className="primary-button" onClick={refreshProfile}>{t('retryProfile')}</button>
        </section>
      </main>
    );
  }
  return <Outlet />;
}

function RequireRole({ roles, children }) {
  const { user } = useAuth();
  if (!roles.includes(user?.role)) return <Navigate to="/dashboard" replace />;
  return children;
}

function LoginRoute() {
  const { session, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  return session ? <Navigate to="/dashboard" replace /> : <SignIn />;
}

function ModulePlaceholder({ title }) {
  const { t } = useTranslation();
  return (
    <section className="module-placeholder">
      <p className="eyebrow">EDUTRACK MODULE</p>
      <h1>{t(title)}</h1>
      <p>{t('comingSoon')}</p>
    </section>
  );
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginRoute />} />
      <Route element={<RequireAuth />}>
        <Route element={<Layout />}>
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route path="dashboard" element={<Dashboard />} />
          <Route path="students" element={<Students />} />
          <Route path="timetable" element={<Timetable />} />
          <Route path="organization" element={<RequireRole roles={['admin', 'principal', 'hod']}><Organization /></RequireRole>} />
          <Route path="student-attendance" element={<StudentAttendance />} />
          <Route path="faculty-attendance" element={<FacultyAttendance />} />
          <Route path="reports" element={<Reports />} />
          <Route path="lesson-plans" element={<LessonPlans />} />
          <Route path="notifications" element={<Notifications />} />
          <Route path="assignments" element={<Assignments />} />
          {modules.map((module) => (
            <Route
              key={module.path}
              path={module.path}
              element={(
                <RequireRole roles={module.roles}>
                  <ModulePlaceholder title={module.title} />
                </RequireRole>
              )}
            />
          ))}
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}

export default function App() {
  return <AuthProvider><AppRoutes /></AuthProvider>;
}
