import { useCallback, useEffect, useMemo, useState } from 'react';
import { Search, Activity, FileText, X, Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import '../modules.css';

const pageSize = 50;

export default function AdminUserActivity() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [activities, setActivities] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: pageSize, total: 0, total_pages: 1 });
  const [actorFilter, setActorFilter] = useState('');
  const [entityTypeFilter, setEntityTypeFilter] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [collegeFilter, setCollegeFilter] = useState('');
  const [fromFilter, setFromFilter] = useState('');
  const [toFilter, setToFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    loadActivities();
    return () => { active = false; };
  }, []);

  const loadActivities = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({
        page: String(pagination.page),
        limit: String(pagination.limit),
      });
      if (actorFilter) params.set('actor_id', actorFilter);
      if (entityTypeFilter) params.set('entity_type', entityTypeFilter);
      if (actionFilter) params.set('action', actionFilter);
      if (collegeFilter) params.set('college_id', collegeFilter);
      if (fromFilter) params.set('from', fromFilter);
      if (toFilter) params.set('to', toFilter);

      const result = await apiRequest(`/user-activity?${params}`);
      setActivities(result.activities ?? []);
      setPagination((prev) => ({ ...prev, total: result.pagination?.total ?? 0, total_pages: result.pagination?.total_pages ?? 1 }));
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [actorFilter, entityTypeFilter, actionFilter, collegeFilter, fromFilter, toFilter, pagination.page, pagination.limit]);

  useEffect(() => {
    loadActivities();
  }, [loadActivities]);

  return (
    <section className="module-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t('userActivity')}</p>
          <h1>{t('auditLog')}</h1>
          <p className="muted">{t('auditLogDescription')}</p>
        </div>
      </div>

      {error && <div className="notice error" role="alert">{error}</div>}

      <div className="panel">
        <div className="table-toolbar">
          <div className="filter-group">
            <label className="search-field">
              <Search size={16} />
              <input placeholder={t('searchActivity')} />
            </label>
            <label className="filter-field">
              <span>{t('actor')}</span>
              <input value={actorFilter} onChange={(event) => setActorFilter(event.target.value)} placeholder={t('actorId')} />
            </label>
            <label className="filter-field">
              <span>{t('entityType')}</span>
              <input value={entityTypeFilter} onChange={(event) => setEntityTypeFilter(event.target.value)} placeholder={t('entityType')} />
            </label>
            <label className="filter-field">
              <span>{t('action')}</span>
              <input value={actionFilter} onChange={(event) => setActionFilter(event.target.value)} placeholder={t('action')} />
            </label>
            <label className="filter-field">
              <span>{t('from')}</span>
              <input type="date" value={fromFilter} onChange={(event) => setFromFilter(event.target.value)} />
            </label>
            <label className="filter-field">
              <span>{t('to')}</span>
              <input type="date" value={toFilter} onChange={(event) => setToFilter(event.target.value)} />
            </label>
          </div>
        </div>

        {loading ? (
          <div className="loading-inline" role="status">{t('loadingActivity')}</div>
        ) : !activities.length ? (
          <div className="empty-table"><Activity size={25} /><p>{t('noActivity')}</p></div>
        ) : (
          <>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t('createdAt')}</th>
                    <th>{t('actor')}</th>
                    <th>{t('entityType')}</th>
                    <th>{t('entityId')}</th>
                    <th>{t('action')}</th>
                    <th>{t('changes')}</th>
                  </tr>
                </thead>
                <tbody>
                  {activities.slice((pagination.page - 1) * pagination.limit, pagination.page * pagination.limit).map((a) => (
                    <tr key={a.id}>
                      <td>{a.created_at}</td>
                      <td className="primary-cell">{a.actor_id || '—'}</td>
                      <td>{a.entity_type}</td>
                      <td>{a.entity_id}</td>
                      <td><span className={`badge ${a.action === 'INSERT' ? 'badge-insert' : a.action === 'UPDATE' ? 'badge-update' : 'badge-delete'}`}>{a.action}</span></td>
                      <td><pre className="changes-json">{JSON.stringify(a.changes || {}, null, 2).slice(0, 200)}</pre></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pagination">
              <span>{t('showingRows', { from: Math.min((pagination.page - 1) * pagination.limit + 1, activities.length), to: Math.min(pagination.page * pagination.limit, activities.length), count: pagination.total })}</span>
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
