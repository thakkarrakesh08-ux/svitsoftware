import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Search, Shield, Users, Edit, X, Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import '../modules.css';

const pageSize = 20;

export default function AdminRoles() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'university_admin';
  const [roles, setRoles] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: pageSize, total: 0, total_pages: 1 });
  const [search, setSearch] = useState('');
  const [systemFilter, setSystemFilter] = useState('');
  const [activeFilter, setActiveFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editor, setEditor] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    apiRequest('/roles')
      .then(({ roles: rows }) => {
        if (!active) return;
        setRoles(rows);
      })
      .catch((loadError) => {
        if (active) setError(loadError.message);
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return roles.filter((r) => {
      if (term) {
        const haystack = [r.role_code, r.role_name, r.description || ''].join(' ').toLowerCase();
        if (!haystack.includes(term)) return false;
      }
      if (systemFilter && r.is_system_role !== (systemFilter === 'true')) return false;
      if (activeFilter && r.is_active !== (activeFilter === 'true')) return false;
      return true;
    });
  }, [roles, search, systemFilter, activeFilter]);

  function startCreate() {
    setEditor({ mode: 'create', role_code: '', role_name: '', description: '', is_system_role: false, college_id: '' });
  }

  function startEdit(roleRow) {
    setEditor({
      mode: 'edit',
      id: roleRow.id,
      role_code: roleRow.role_code,
      role_name: roleRow.role_name,
      description: roleRow.description || '',
      is_system_role: !!roleRow.is_system_role,
      college_id: roleRow.college_id || '',
    });
  }

  async function saveRole(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (editor.mode === 'edit' && editor.id) {
        await apiRequest(`/roles/${editor.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            role_name: editor.role_name,
            description: editor.description || null,
            is_system_role: editor.is_system_role,
            college_id: editor.college_id || null,
          }),
        });
      } else {
        await apiRequest('/roles', {
          method: 'POST',
          body: JSON.stringify({
            role_code: editor.role_code,
            role_name: editor.role_name,
            description: editor.description || null,
            is_system_role: editor.is_system_role,
            college_id: editor.college_id || null,
          }),
        });
      }
      setEditor(null);
      // Reload roles
      const result = await apiRequest('/roles');
      setRoles(result.roles ?? []);
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive(roleRow) {
    if (roleRow.is_system_role && !isSuperAdmin) return;
    setBusy(true);
    try {
      await apiRequest(`/roles/${roleRow.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !roleRow.is_active }),
      });
      const result = await apiRequest('/roles');
      setRoles(result.roles ?? []);
    } catch (toggleError) {
      setError(toggleError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="module-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t('roleManagement')}</p>
          <h1>{t('roles')}</h1>
          <p className="muted">{t('roleDescription')}</p>
        </div>
        {isSuperAdmin && (
          <button className="primary-button compact-action" onClick={startCreate}>
            <Plus size={16} />{t('addRole')}
          </button>
        )}
      </div>

      {error && <div className="notice error" role="alert">{error}</div>}

      {editor && (
        <form className="panel editor-panel" onSubmit={saveRole}>
          <div className="panel-heading">
            <div>
              <h2>{editor.mode === 'create' ? t('addRole') : t('editRole')}</h2>
              <p className="muted">{t('roleDescription')}</p>
            </div>
            <button type="button" className="icon-button" aria-label={t('close')} onClick={() => setEditor(null)}><X size={18} /></button>
          </div>
          <div className="form-grid">
            <label>{t('roleCode')}<input required maxLength={32} value={editor.role_code} onChange={(event) => setEditor({ ...editor, role_code: event.target.value })} /></label>
            <label>{t('roleName')}<input required maxLength={100} value={editor.role_name} onChange={(event) => setEditor({ ...editor, role_name: event.target.value })} /></label>
            <label>{t('description')}<input maxLength={500} value={editor.description} onChange={(event) => setEditor({ ...editor, description: event.target.value })} /></label>
            <label className="check-field"><input type="checkbox" checked={editor.is_system_role} onChange={(event) => setEditor({ ...editor, is_system_role: event.target.checked })} disabled={editor.mode === 'edit' && editor.is_system_role && !isSuperAdmin} />{t('isSystemRole')}</label>
          </div>
          <div className="form-actions">
            <button className="primary-button compact-action" disabled={busy}>{busy ? t('saving') : t('saveChanges')}</button>
            <button type="button" className="secondary-button" onClick={() => setEditor(null)}>{t('cancel')}</button>
          </div>
        </form>
      )}

      <div className="panel">
        <div className="table-toolbar">
          <div className="filter-group">
            <label className="search-field">
              <Search size={16} />
              <input value={search} onChange={(event) => { setSearch(event.target.value); setPagination((prev) => ({ ...prev, page: 1 })); }} placeholder={t('searchRoles')} />
            </label>
            <label className="filter-field">
              <span>{t('systemRole')}</span>
              <select value={systemFilter} onChange={(event) => { setSystemFilter(event.target.value); setPagination((prev) => ({ ...prev, page: 1 })); }}>
                <option value="">{t('all')}</option>
                <option value="true">{t('yes')}</option>
                <option value="false">{t('no')}</option>
              </select>
            </label>
            <label className="filter-field">
              <span>{t('accountStatus')}</span>
              <select value={activeFilter} onChange={(event) => { setActiveFilter(event.target.value); setPagination((prev) => ({ ...prev, page: 1 })); }}>
                <option value="">{t('all')}</option>
                <option value="true">{t('active')}</option>
                <option value="false">{t('inactive')}</option>
              </select>
            </label>
          </div>
        </div>

        {loading ? (
          <div className="loading-inline" role="status">{t('loadingRoles')}</div>
        ) : !filtered.length ? (
          <div className="empty-table"><Shield size={25} /><p>{t('noRoles')}</p></div>
        ) : (
          <>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t('roleCode')}</th>
                    <th>{t('roleName')}</th>
                    <th>{t('description')}</th>
                    <th>{t('type')}</th>
                    <th>{t('status')}</th>
                    {isSuperAdmin && <th>{t('actions')}</th>}
                  </tr>
                </thead>
                <tbody>
                  {filtered.slice((pagination.page - 1) * pagination.limit, pagination.page * pagination.limit).map((r) => (
                    <tr key={r.id}>
                      <td className="primary-cell"><code>{r.role_code}</code></td>
                      <td>{r.role_name}</td>
                      <td>{r.description || '—'}</td>
                      <td><span className={`badge ${r.is_system_role ? 'badge-system' : 'badge-custom'}`}>{r.is_system_role ? t('system') : t('custom')}</span></td>
                      <td><span className={`status-pill ${r.is_active ? 'status-active' : 'status-inactive'}`}>{r.is_active ? t('active') : t('inactive')}</span></td>
                      {isSuperAdmin && <td>
                        <div className="row-actions">
                          <button className="row-action" onClick={() => startEdit(r)}>{t('edit')}</button>
                          <button className="row-action" onClick={() => toggleActive(r)}>{r.is_active ? t('deactivate') : t('activate')}</button>
                        </div>
                      </td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pagination">
              <span>{t('showingRows', { from: Math.min((pagination.page - 1) * pagination.limit + 1, filtered.length), to: Math.min(pagination.page * pagination.limit, filtered.length), count: filtered.length })}</span>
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
