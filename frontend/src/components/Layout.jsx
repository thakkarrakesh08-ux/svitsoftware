import { useState } from 'react';
import {
  Bell, BookOpen, Building2, CalendarDays, ChartNoAxesCombined, ClipboardCheck,
  FileText, GraduationCap, Languages, LayoutDashboard, LogOut, Menu,
  PanelLeftClose, PanelLeftOpen, Settings, Users, UserCheck, X, Shield,
  UserRound, Activity,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const items = [
  { path: '/dashboard', key: 'dashboard', icon: LayoutDashboard, roles: ['university_admin', 'principal', 'hod', 'faculty', 'student'] },
  { path: '/organization', key: 'organization', icon: Building2, roles: ['university_admin', 'principal', 'hod'] },
  { path: '/students', key: 'students', icon: Users, roles: ['university_admin', 'principal', 'hod', 'faculty'] },
  { path: '/timetable', key: 'timetable', icon: CalendarDays, roles: ['university_admin', 'principal', 'hod', 'faculty', 'student'] },
  { path: '/student-attendance', key: 'studentAttendance', icon: ClipboardCheck, roles: ['university_admin', 'principal', 'hod', 'faculty'] },
  { path: '/faculty-attendance', key: 'facultyAttendance', icon: UserCheck, roles: ['university_admin', 'principal', 'hod', 'faculty'] },
  { path: '/lesson-plans', key: 'lessonPlans', icon: BookOpen, roles: ['university_admin', 'principal', 'hod', 'faculty'] },
  { path: '/assignments', key: 'assignments', icon: FileText, roles: ['university_admin', 'principal', 'hod', 'faculty', 'student'] },
  { path: '/notifications', key: 'notifications', icon: Bell, roles: ['university_admin', 'principal', 'hod', 'faculty'] },
  { path: '/reports', key: 'reports', icon: ChartNoAxesCombined, roles: ['university_admin', 'principal', 'hod', 'faculty'] },
  { path: '/settings', key: 'settings', icon: Settings, roles: ['university_admin', 'principal', 'hod'] },
  { path: '/admin/users', key: 'adminUsers', icon: Users, roles: ['university_admin', 'principal', 'hod'] },
  { path: '/admin/roles', key: 'adminRoles', icon: Shield, roles: ['university_admin', 'principal', 'hod'] },
  { path: '/admin/permissions', key: 'adminPermissions', icon: FileText, roles: ['university_admin', 'principal', 'hod'] },
  { path: '/admin/role-permissions', key: 'adminRolePermissions', icon: Shield, roles: ['university_admin'] },
  { path: '/admin/user-activity', key: 'adminUserActivity', icon: Activity, roles: ['university_admin', 'principal', 'hod'] },
];

const roleLabels = {
  principal: 'principal',
  hod: 'hod',
  faculty: 'faculty',
  admin: 'admin',
  university_admin: 'universityAdmin',
  adminUsers: 'userManagement',
  adminRoles: 'roleManagement',
  adminPermissions: 'permissionManagement',
  adminRolePermissions: 'permissionMatrix',
  adminUserActivity: 'userActivity',
};

function initials(name) {
  return (name || 'EduTrack user')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');
}

export default function Layout() {
  const { t, i18n } = useTranslation();
  const { user, memberships, selectMembership, signOut } = useAuth();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  const role = roleLabels[user?.role] || 'faculty';
  const availableItems = items.filter((item) => item.roles.includes(user?.role));
  const currentPage = items.find((item) => item.path === location.pathname);

  async function handleSignOut() {
    setSignOutError('');
    try {
      await signOut();
    } catch (error) {
      setSignOutError(error.message);
    }
  }

  function toggleLanguage() {
    const nextLanguage = i18n.language === 'en' ? 'gu' : 'en';
    i18n.changeLanguage(nextLanguage);
    localStorage.setItem('edutrack-language', nextLanguage);
  }

  return (
    <div className={`app-shell${collapsed ? ' sidebar-collapsed' : ''}`}>
      {mobileOpen && (
        <button
          aria-label={t('closeMenu')}
          className="mobile-backdrop"
          onClick={() => setMobileOpen(false)}
        />
      )}
      <aside className={`sidebar desktop-sidebar${mobileOpen ? ' mobile-open' : ''}`}>
        <div className="sidebar-brand">
          <div className="brand-mark small"><GraduationCap size={23} /></div>
          {!collapsed && <div><b>EduTrack</b><span>COLLEGE ERP</span></div>}
          <button
            aria-label={collapsed ? t('expandSidebar') : t('collapseSidebar')}
            className="sidebar-toggle"
            onClick={() => setCollapsed((value) => !value)}
          >
            {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
          </button>
          <button
            aria-label={t('closeMenu')}
            className="close-menu"
            onClick={() => setMobileOpen(false)}
          >
            <X size={20} />
          </button>
        </div>
        {!collapsed && <div className="nav-caption">{t('workspace')}</div>}
        <nav aria-label={t('mainNavigation')}>
          {availableItems.map(({ path, key, icon: Icon }) => (
            <NavLink
              key={path}
              to={path}
              title={collapsed ? t(key) : undefined}
              className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}
              onClick={() => setMobileOpen(false)}
            >
              <Icon size={18} />
              {!collapsed && <span>{t(key)}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="user-mini">
            <div className="avatar">{initials(user?.full_name)}</div>
            {!collapsed && (
              <div className="user-info">
                <b>{user?.full_name || 'EduTrack user'}</b>
                <span>{t(role)}</span>
              </div>
            )}
          </div>
          <button className="nav-item" onClick={handleSignOut} title={collapsed ? t('signOut') : undefined}>
            <LogOut size={18} />
            {!collapsed && <span>{t('signOut')}</span>}
          </button>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <button
            aria-label={t('openMenu')}
            className="icon-button mobile-menu"
            onClick={() => { setCollapsed(false); setMobileOpen(true); }}
          >
            <Menu size={21} />
          </button>
          <div className="breadcrumb"><span>EduTrack</span><span aria-hidden="true">/</span><strong>{t(currentPage?.key || 'dashboard')}</strong></div>
          <div className="top-actions">
            <NavLink className="icon-button notification-link" to="/notifications" aria-label={t('notifications')}>
              <Bell size={18} />
            </NavLink>
            <button className="language-button compact" onClick={toggleLanguage}>
              <Languages size={16} />{i18n.language === 'en' ? 'ગુજરાતી' : 'English'}
            </button>
            {memberships.length > 1 && (
              <select
                aria-label="Active role and college"
                value={user?.role_assignment_id || ''}
                onChange={(event) => selectMembership(event.target.value)}
              >
                {memberships.map((membership) => (
                  <option key={membership.id} value={membership.id}>
                    {membership.role.replaceAll('_', ' ')} ·
                    {[membership.university_name, membership.college_name, membership.department_name]
                      .filter(Boolean).join(' · ')}
                  </option>
                ))}
              </select>
            )}
            <details className="profile-menu">
              <summary aria-label={t('profileMenu')}>
                <span className="top-avatar">{initials(user?.full_name)}</span>
              </summary>
              <div className="profile-popover">
                <b>{user?.full_name}</b>
                <span>{t(role)}</span>
                {user?.department_id && <small>{t('departmentAssigned')}</small>}
                <button onClick={handleSignOut}><LogOut size={16} />{t('signOut')}</button>
              </div>
            </details>
          </div>
        </header>
        {signOutError && <div className="notice error signout-error">{signOutError}</div>}
        <div className="page-content"><Outlet key={user?.role_assignment_id} /></div>
      </main>
    </div>
  );
}
