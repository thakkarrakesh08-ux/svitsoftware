import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Search, Users, User, Edit, Shield, Trash2, Activity, Mail, Loader2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import '../modules.css';

const pageSize = 20;

const statusColors = {
  active: 'status-active',
  inactive: 'status-inactive',
  suspended: 'status-suspended',
  invited: 'status-invited',
  archived: 'status-archived',
};

export default function AdminUsers() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'university_admin';
  const isPrincipal = user?.role === 'principal';
  const canManage = isSuperAdmin || isPrincipal || user?.role === 'hod';
  const [users, setUsers] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: pageSize, total: 0, total_pages: 1 });
  const [search, setSearch] = useState('');
  const [collegeFilter, setCollegeFilter] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [colleges, setColleges] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [roles, setRoles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editor, setEditor] = useState(null);
  const [busy, setBusy] = useState(false);
  const [viewing, setViewing] = useState(null);

  const loadReferenceData = useCallback(async () => {
    try {
      const [collegeResult, deptResult, roleResult] = await Promise.all([
        apiRequest('/colleges'),
        apiRequest('/departments'),
        apiRequest('/roles'),
      ]);
      setColleges(collegeResult.colleges ?? []);
      setDepartments(deptResult.departments ?? []);
      setRoles(roleResult.roles ?? []);
    } catch (refError) {
      setError(refError.message);
    }
  }, []);

  useEffect(() => {
    let active = true;
    loadReferenceData()
      .then(() => { if (active) loadUsers(); })
      .catch((err) => { if (active) setError(err.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadReferenceData]);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({
        page: String(pagination.page),
        limit: String(pagination.limit),
      });
      if (search) params.set('search', search);
      if (collegeFilter) params.set('college_id', collegeFilter);
      if (departmentFilter) params.set('department_id', departmentFilter);
      if (roleFilter) params.set('role_code', roleFilter);
      if (statusFilter) params.set('account_status', statusFilter);

      const result = await apiRequest(`/users?${params}`);
      setUsers(result.users ?? []);
      setPagination((prev) => ({ ...prev, total: result.pagination?.total ?? 0, total_pages: result.pagination?.total_pages ?? 1 }));
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [search, collegeFilter, departmentFilter, roleFilter, statusFilter, pagination.page, pagination.limit]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const filteredRoles = useMemo(() => {
    return roles.filter((r) => !collegeFilter || r.college_id === collegeFilter || r.college_id === null);
  }, [roles, collegeFilter]);

  function startCreate() {
    setEditor({ mode: 'create', full_name: '', email: '', role_code: '', college_id: '', department_id: '', account_status: 'invited', must_change_password: true });
  }

  function startEdit(userRow) {
    setEditor({
      mode: 'edit',
      id: userRow.id,
      full_name: userRow.full_name || '',
      display_name: userRow.display_name || '',
      email: userRow.email || '',
      mobile_number: userRow.mobile_number || '',
      employee_code: userRow.employee_code || '',
      student_code: userRow.student_code || '',
      designation: userRow.designation || '',
      account_status: userRow.account_status || 'active',
      must_change_password: !!userRow.must_change_password,
      college_id: userRow.college_id || '',
      department_id: userRow.department_id || '',
      role_code: userRow.user_roles?.[0]?.roles?.role_code || '',
    });
  }

  function viewUser(userRow) {
    setViewing(userRow);
  }

  async function saveUser(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const payload = {
        full_name: editor.full_name,
        display_name: editor.display_name || null,
        email: editor.email,
        mobile_number: editor.mobile_number || null,
        employee_code: editor.employee_code || null,
        student_code: editor.student_code || null,
        designation: editor.designation || null,
        account_status: editor.account_status,
        must_change_password: editor.must_change_password,
        college_id: editor.college_id || null,
        department_id: editor.department_id || null,
        role_code: editor.role_code,
      };

      if (editor.mode === 'edit' && editor.id) {
        await apiRequest(`/users/${editor.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('/users', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setEditor(null);
      await loadUsers();
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setBusy(false);
    }
  }

  async function toggleStatus(userRow) {
    if (!confirm(t('confirmStatusChange', { status: userRow.account_status === 'active' ? 'deactivate' : 'activate', name: userRow.full_name }))) return;
    setBusy(true);
    try {
      await apiRequest(`/users/${userRow.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          account_status: userRow.account_status === 'active' ? 'inactive' : 'active',
          updated_by: user.id,
        }),
      });
      await loadUsers();
    } catch (toggleError) {
      setError(toggleError.message);
    } finally {
      setBusy(false);
    }
  }

  const visibleRows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return users.filter((u) => {
      if (!term) return true;
      const haystack = [u.full_name, u.email, u.employee_code, u.student_code].join(' ').toLowerCase();
      return haystack.includes(term);
    });
  }, [users, search]);

  return (
    <section className="module-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t('userManagement')}</p>
          <h1>{t('users')}</h1>
          <p className="muted">{t('userDirectoryDescription')}</p>
        </div>
        {canManage && (
          <button className="primary-button compact-action" onClick={startCreate}>
            <Plus size={16} />{t('addUser')}
          </button>
        )}
      </div>

      {error && <div className="notice error" role="alert">{error}<button className="text-button" onClick={loadUsers}>{t('retry')}</button></div>}

      {editor && (
        <form className="panel editor-panel" onSubmit={saveUser}>
          <div className="panel-heading">
            <div>
              <h2>{editor.mode === 'create' ? t('addUser') : t('editUser')}</h2>
              <p className="muted">{t('createUserDescription')}</p>
            </div>
            <button type="button" className="icon-button" aria-label={t('close')} onClick={() => setEditor(null)}><Loader2 size={18} /></button>
          </div>
          <div className="form-grid">
            <label>{t('fullName')}<input required maxLength={150} value={editor.full_name} onChange={(event) => setEditor({ ...editor, full_name: event.target.value })} /></label>
            <label>{t('email')}<input required type="email" maxLength={255} value={editor.email} onChange={(event) => setEditor({ ...editor, email: event.target.value })} /></label>
            <label>{t('role')}<select required value={editor.role_code} onChange={(event) => setEditor({ ...editor, role_code: event.target.value })}>
              <option value="">{t('selectRole')}</option>
              {filteredRoles.map((r) => <option key={r.id} value={r.role_code}>{r.role_name}</option>)}
            </select></label>
            <label>{t('college')}<select value={editor.college_id} onChange={(event) => setEditor({ ...editor, college_id: event.target.value })}>
              <option value="">{t('noCollege')}</option>
              {colleges.map((c) => <option key={c.id} value={c.id}>{c.college_name}</option>)}
            </select></label>
            <label>{t('department')}<select value={editor.department_id} onChange={(event) => setEditor({ ...editor, department_id: event.target.value })}>
              <option value="">{t('noDepartment')}</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.department_name}</option>)}
            </select></label>
            <label>{t('accountStatus')}<select value={editor.account_status} onChange={(event) => setEditor({ ...editor, account_status: event.target.value })}>
              <option value="active">{t('active')}</option>
              <option value="invited">{t('invited')}</option>
              <option value="inactive">{t('inactive')}</option>
              <option value="suspended">{t('suspended')}</option>
            </select></label>
            <label className="check-field"><input type="checkbox" checked={editor.must_change_password} onChange={(event) => setEditor({ ...editor, must_change_password: event.target.checked })} />{t('mustChangePassword')}</label>
          </div>
          <div className="form-actions">
            <button className="primary-button compact-action" disabled={busy}>{busy ? t('saving') : t('saveChanges')}</button>
            <button type="button" className="secondary-button" onClick={() => setEditor(null)}>{t('cancel')}</button>
          </div>
        </form>
      )}

      {viewing && (
        <div className="panel viewer-panel">
          <div className="panel-heading">
            <div><h2>{t('userProfile')}</h2><p className="muted">{viewing.email}</p></div>
            <button type="button" className="icon-button" aria-label={t('close')} onClick={() => setViewing(null)}><X size={18} /></button>
          </div>
          <div className="profile-details">
            <div className="detail-row"><span>{t('name')}</span><span>{viewing.full_name}</span></div>
            <div className="detail-row"><span>{t('email')}</span><span>{viewing.email}</span></div>
            <div className="detail-row"><span>{t('role')}</span><span>{viewing.user_roles?.[0]?.roles?.role_name || '—'}</span></div>
            <div className="detail-row"><span>{t('college')}</span><span>{viewing.college_id ? viewing.college_id : '—'}</span></div>
            <div className="detail-row"><span>{t('department')}</span><span>{viewing.department_id ? viewing.department_id : '—'}</span></div>
            <div className="detail-row"><span>{t('accountStatus')}</span><span className={`status-pill ${statusColors[viewing.account_status] || ''}`}>{viewing.account_status}</span></div>
            <div className="detail-row"><span>{t('lastLogin')}</span><span>{viewing.last_login_at || t('never')}</span></div>
          </div>
          <div className="form-actions">
            {canManage && <button className="secondary-button compact-action" onClick={() => { startEdit(viewing); setViewing(null); }}>{t('editUser')}</button>}
            {canManage && <button className="secondary-button compact-action" onClick={() => { toggleStatus(viewing); setViewing(null); }}>{viewing.account_status === 'active' ? t('deactivate') : t('activate')}</button>}
            <button className="text-button" onClick={() => setViewing(null)}>{t('close')}</button>
          </div>
        </div>
      )}

      <div className="panel">
        <div className="table-toolbar">
          <div className="filter-group">
            <label className="filter-field">
              <Search size={16} />
              <input value={search} onChange={(event) => { setSearch(event.target.value); setPagination((prev) => ({ ...prev, page: 1 })); }} placeholder={t('searchUsers')} />
            </label>
            <label className="filter-field">
              <span>{t('college')}</span>
              <select value={collegeFilter} onChange={(event) => { setCollegeFilter(event.target.value); setPagination((prev) => ({ ...prev, page: 1 })); }}>
                <option value="">{t('allColleges')}</option>
                {colleges.map((c) => <option key={c.id} value={c.id}>{c.college_name}</option>)}
              </select>
            </label>
            <label className="filter-field">
              <span>{t('department')}</span>
              <select value={departmentFilter} onChange={(event) => { setDepartmentFilter(event.target.value); setPagination((prev) => ({ ...prev, page: 1 })); }}>
                <option value="">{t('allDepartments')}</option>
                {departments.map((d) => <option key={d.id} value={d.id}>{d.department_name}</option>)}
              </select>
            </label>
            <label className="filter-field">
              <span>{t('role')}</span>
              <select value={roleFilter} onChange={(event) => { setRoleFilter(event.target.value); setPagination((prev) => ({ ...prev, page: 1 })); }}>
                <option value="">{t('allRoles')}</option>
                {roles.map((r) => <option key={r.id} value={r.role_code}>{r.role_name}</option>)}
              </select>
            </label>
            <label className="filter-field">
              <span>{t('accountStatus')}</span>
              <select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPagination((prev) => ({ ...prev, page: 1 })); }}>
                <option value="">{t('allStatuses')}</option>
                <option value="active">{t('active')}</option>
                <option value="invited">{t('invited')}</option>
                <option value="inactive">{t('inactive')}</option>
                <option value="suspended">{t('suspended')}</option>
              </select>
            </label>
          </div>
          {canManage && (
            <button className="primary-button compact-action" onClick={startCreate}>
              <Plus size={16} />{t('addUser')}
            </button>
          )}
        </div>

        {loading ? (
          <div className="loading-inline" role="status">{t('loadingUsers')}</div>
        ) : !users.length ? (
          <div className="empty-table"><Users size={25} /><p>{users.length === 0 && search ? t('noSearchResults') : t('noUsers')}</p></div>
        ) : (
          <>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t('photo')}</th>
                    <th>{t('name')}</th>
                    <th>{t('email')}</th>
                    <th>{t('employeeCode')}</th>
                    <th>{t('studentCode')}</th>
                    <th>{t('role')}</th>
                    <th>{t('accountStatus')}</th>
                    <th>{t('lastLogin')}</th>
                    {canManage && <th>{t('actions')}</th>}
                  </tr>
                </thead>
                <tbody>
                  {users.slice((pagination.page - 1) * pagination.limit, pagination.page * pagination.limit).map((u) => (
                    <tr key={u.id}>
                      <td><div className="avatar-sm">{u.full_name ? u.full_name.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase() : '?'}</div></td>
                      <td className="primary-cell">{u.full_name}</td>
                      <td>{u.email}</td>
                      <td>{u.employee_code || '—'}</td>
                      <td>{u.student_code || '—'}</td>
                      <td>{u.user_roles?.[0]?.roles?.role_name || '—'}</td>
                      <td><span className={`status-pill ${statusColors[u.account_status] || ''}`}>{u.account_status}</span></td>
                      <td>{u.last_login_at || '—'}</td>
                      {canManage && <td>
                        <div className="row-actions">
                          <button className="row-action" onClick={() => viewUser(u)}>{t('view')}</button>
                          <button className="row-action" onClick={() => { startEdit(u); }}>{t('edit')}</button>
                          <button className="row-action" onClick={() => toggleStatus(u)}>{u.account_status === 'active' ? t('deactivate') : t('activate')}</button>
                        </div>
                      </td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pagination">
              <span>{t('showingRows', { from: Math.min((pagination.page - 1) * pagination.limit + 1, users.length), to: Math.min(pagination.page * pagination.limit, users.length), count: pagination.total })}</span>
              <div>
                <button className="secondary-button" disabled={pagination.page <= 1} onClick={() => setPagination((prev) => ({ ...prev, page: prev.page - 1 }))}>{t('previous')}</button>
                <span>{pagination.page} / {Math.max(1, pagination.total_pages)}</span>
                <button className="secondary-button" disabled={pagination.page >= pagination.total_pages} onClick={() => setPagination((prev) => ({ ...prev, page: prev.page + 1 }))}>{t('next')}</button>
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
