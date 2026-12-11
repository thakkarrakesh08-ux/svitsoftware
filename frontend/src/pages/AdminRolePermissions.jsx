import { useCallback, useEffect, useMemo, useState } from 'react';
import { Search, Shield, Loader2, Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import '../modules.css';

export default function AdminRolePermissions() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'university_admin';
  const [roles, setRoles] = useState([]);
  const [permissions, setPermissions] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(new Set());

  useEffect(() => {
    let active = true;
    Promise.all([apiRequest('/roles'), apiRequest('/permissions'), apiRequest('/role-permissions')])
      .then(([roleResult, permResult, rpResult]) => {
        if (!active) return;
        setRoles(roleResult.roles ?? []);
        setPermissions(permResult.permissions ?? []);
        setAssignments(rpResult.role_permissions ?? []);
      })
      .catch((loadError) => {
        if (active) setError(loadError.message);
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const assignmentMap = useMemo(() => {
    const map = new Map();
    assignments.forEach((a) => {
      map.set(`${a.role_id}:${a.permission_id}`, a.is_allowed);
    });
    return map;
  }, [assignments]);

  const modules = useMemo(() => {
    const set = new Set(permissions.map((p) => p.module_name));
    return [...set].sort();
  }, [permissions]);

  async function togglePermission(roleId, permissionId, currentAllowed) {
    if (!isSuperAdmin) return;
    const next = !currentAllowed;
    saving.add(`${roleId}:${permissionId}`);
    try {
      await apiRequest('/role-permissions', {
        method: 'PATCH',
        body: JSON.stringify({
          role_id: roleId,
          permissions: [{ permission_id: permissionId, is_allowed: next }],
        }),
      });
      setAssignments((prev) => prev.map((a) =>
        a.role_id === roleId && a.permission_id === permissionId
          ? { ...a, is_allowed: next }
          : a
      ));
    } catch (toggleError) {
      setError(toggleError.message);
    } finally {
      saving.delete(`${roleId}:${permissionId}`);
    }
  }

  if (loading) {
    return (
      <section className="module-page">
        <div className="loading-inline" role="status">{t('loadingMatrix')}</div>
      </section>
    );
  }

  return (
    <section className="module-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t('permissionMatrix')}</p>
          <h1>{t('rolePermissions')}</h1>
          <p className="muted">{t('permissionMatrixDescription')}</p>
        </div>
      </div>

      {error && <div className="notice error" role="alert">{error}</div>}

      <div className="permission-matrix-panel">
        <div className="matrix-toolbar">
          <label className="search-field">
            <Search size={16} />
            <input placeholder={t('searchPermissions')} />
          </label>
          <span className="matrix-legend">
            <span className="legend-item"><span className="legend-dot allowed" />{t('allowed')}</span>
            <span className="legend-item"><span className="legend-dot denied" />{t('denied')}</span>
          </span>
        </div>

        <div className="matrix-scroll">
          <table className="matrix-table">
            <thead>
              <tr>
                <th className="matrix-header-cell">{t('permission')}</th>
                <th className="matrix-header-cell">{t('module')}</th>
                {roles.map((r) => (
                  <th key={r.id} className="matrix-header-cell matrix-role-header">
                    <div className="role-badge">{r.role_name}</div>
                    <div className="role-code">{r.role_code}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {permissions.map((p) => {
                const modulePerms = permissions.filter((pp) => pp.module_name === p.module_name);
                const isFirstInModule = modulePerms[0].id === p.id;
                return (
                  <tr key={p.id} className="permission-row">
                    <td className="matrix-permission-cell">
                      <div className="permission-info">
                        <div className="permission-code">{p.permission_code}</div>
                        <div className="permission-name">{p.permission_name}</div>
                      </div>
                    </td>
                    <td className="matrix-module-cell">{isFirstInModule ? p.module_name : ''}</td>
                    {roles.map((r) => {
                      const key = `${r.id}:${p.id}`;
                      const isAllowed = assignmentMap.get(key) ?? false;
                      return (
                        <td key={r.id} className="matrix-cell">
                          <button
                            className={`matrix-toggle ${isAllowed ? 'allowed' : 'denied'}`}
                            disabled={saving.has(key)}
                            onClick={() => togglePermission(r.id, p.id, isAllowed)}
                            aria-label={`${p.permission_code} for ${r.role_code}: ${isAllowed ? t('deny') : t('allow')}`}
                          >
                            {saving.has(key) ? <Loader2 size={12} /> : <Check size={12} />}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
