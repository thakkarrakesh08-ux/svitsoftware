import { useCallback, useEffect, useMemo, useState } from 'react';
import { Search, FileText, Shield, X, Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import '../modules.css';

const pageSize = 50;

export default function AdminPermissions() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'university_admin';
  const [permissions, setPermissions] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: pageSize, total: 0, total_pages: 1 });
  const [search, setSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState('');
  const [activeFilter, setActiveFilter] = useState('');
  const [modules, setModules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    apiRequest('/permissions')
      .then(({ permissions: rows }) => {
        if (!active) return;
        setPermissions(rows);
        const modSet = new Set(rows.map((p) => p.module_name));
        setModules([...modSet].sort());
      })
      .catch((loadError) => {
        if (active) setError(loadError.message);
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return permissions.filter((p) => {
      if (term) {
        const haystack = [p.permission_code, p.permission_name, p.module_name, p.description || ''].join(' ').toLowerCase();
        if (!haystack.includes(term)) return false;
      }
      if (moduleFilter && p.module_name !== moduleFilter) return false;
      if (activeFilter && p.is_active !== (activeFilter === 'true')) return false;
      return true;
    });
  }, [permissions, search, moduleFilter, activeFilter]);

  return (
    <section className="module-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t('permissionManagement')}</p>
          <h1>{t('permissions')}</h1>
          <p className="muted">{t('permissionDescription')}</p>
        </div>
      </div>

      {error && <div className="notice error" role="alert">{error}</div>}

      <div className="panel">
        <div className="table-toolbar">
          <div className="filter-group">
            <label className="search-field">
              <Search size={16} />
              <input value={search} onChange={(event) => { setSearch(event.target.value); setPagination((prev) => ({ ...prev, page: 1 })); }} placeholder={t('searchPermissions')} />
            </label>
            <label className="filter-field">
              <span>{t('module')}</span>
              <select value={moduleFilter} onChange={(event) => { setModuleFilter(event.target.value); setPagination((prev) => ({ ...prev, page: 1 })); }}>
                <option value="">{t('allModules')}</option>
                {modules.map((m) => <option key={m} value={m}>{m}</option>)}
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
          <div className="loading-inline" role="status">{t('loadingPermissions')}</div>
        ) : !filtered.length ? (
          <div className="empty-table"><FileText size={25} /><p>{t('noPermissions')}</p></div>
        ) : (
          <>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t('permissionCode')}</th>
                    <th>{t('permissionName')}</th>
                    <th>{t('module')}</th>
                    <th>{t('description')}</th>
                    <th>{t('status')}</th>
                    {isSuperAdmin && <th>{t('actions')}</th>}
                  </tr>
                </thead>
                <tbody>
                  {filtered.slice((pagination.page - 1) * pagination.limit, pagination.page * pagination.limit).map((p) => (
                    <tr key={p.id}>
                      <td className="primary-cell"><code>{p.permission_code}</code></td>
                      <td>{p.permission_name}</td>
                      <td>{p.module_name}</td>
                      <td>{p.description || '—'}</td>
                      <td><span className={`status-pill ${p.is_active ? 'status-active' : 'status-inactive'}`}>{p.is_active ? t('active') : t('inactive')}</span></td>
                      {isSuperAdmin && <td>
                        <button className="row-action" disabled>{t('edit')}</button>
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
