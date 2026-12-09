import { useCallback, useEffect, useMemo, useState } from 'react';
import { Building2, Pencil, Search, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { apiRequest } from '../lib/api';
import '../modules.css';

export default function Organization() {
  const { t } = useTranslation();
  const [departments, setDepartments] = useState([]);
  const [faculty, setFaculty] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState(null);
  const [employeeNumber, setEmployeeNumber] = useState('');
  const [busy, setBusy] = useState(false);

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [departmentResult, facultyResult] = await Promise.all([
        apiRequest('/departments'),
        apiRequest('/faculty'),
      ]);
      setDepartments(departmentResult.departments);
      setFaculty(facultyResult.faculty);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadDirectory(); }, [loadDirectory]);

  const departmentMap = useMemo(
    () => new Map(departments.map((department) => [department.id, department])),
    [departments],
  );
  const term = search.trim().toLocaleLowerCase();
  const visibleDepartments = departments.filter((department) => (
    [department.name, department.code].some((value) => value.toLocaleLowerCase().includes(term))
  ));
  const visibleFaculty = faculty.filter((member) => (
    [
      member.profiles.full_name,
      member.employee_number,
      ...(member.profiles.department_ids || [member.profiles.department_id])
        .map((id) => departmentMap.get(id)?.name),
    ]
      .some((value) => value?.toLocaleLowerCase().includes(term))
  ));

  function startEdit(member) {
    setEditing(member.profile_id);
    setEmployeeNumber(member.employee_number);
    setActionError('');
    setNotice('');
  }

  async function saveFaculty(event) {
    event.preventDefault();
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      await apiRequest(`/faculty/${editing}`, {
        method: 'PATCH',
        body: JSON.stringify({ employee_number: employeeNumber }),
      });
      setEditing(null);
      setNotice(t('facultyUpdated'));
      await loadDirectory();
    } catch (saveError) {
      setActionError(saveError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="module-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t('institution')}</p>
          <h1>{t('organization')}</h1>
          <p className="muted">{t('organizationDescription')}</p>
        </div>
      </div>

      {error && <div className="notice error" role="alert">{error}<button className="text-button" onClick={loadDirectory}>{t('retry')}</button></div>}
      {actionError && <div className="notice error" role="alert">{actionError}</div>}
      {notice && <div className="notice info" role="status">{notice}</div>}
      <div className="notice info">{t('organizationProvisioningNotice')}</div>

      <div className="panel">
        <div className="panel-heading">
          <div><h2>{t('facultyDirectory')}</h2><p className="muted">{t('facultyDirectoryDescription')}</p></div>
          <span className="live-dot">{faculty.length} {t('facultyMembers')}</span>
        </div>
        <label className="search-field module-search">
          <Search size={16} />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t('searchOrganization')} />
        </label>
        {loading ? (
          <div className="loading-inline" role="status">{t('loading')}</div>
        ) : !visibleFaculty.length ? (
          <div className="empty-table"><Users size={25} /><p>{faculty.length ? t('noSearchResults') : t('noFacultyAvailable')}</p></div>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>{t('facultyName')}</th><th>{t('employeeNumber')}</th><th>{t('department')}</th><th>{t('actions')}</th></tr></thead>
              <tbody>
                {visibleFaculty.map((member) => (
                  <tr key={member.profile_id}>
                    <td className="primary-cell">{member.profiles.full_name}</td>
                    <td>
                      {editing === member.profile_id ? (
                        <form className="inline-edit" onSubmit={saveFaculty}>
                          <input required maxLength={50} value={employeeNumber} onChange={(event) => setEmployeeNumber(event.target.value)} />
                          <button className="row-action" disabled={busy}>{t('save')}</button>
                          <button type="button" className="row-action" onClick={() => setEditing(null)}>{t('cancel')}</button>
                        </form>
                      ) : member.employee_number}
                    </td>
                    <td>{(member.profiles.department_ids || [member.profiles.department_id])
                      .map((id) => departmentMap.get(id)?.name).filter(Boolean).join(', ') || '—'}</td>
                    <td>{editing !== member.profile_id && <button className="row-action" aria-label={t('edit')} onClick={() => startEdit(member)}><Pencil size={15} />{t('edit')}</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="panel organization-departments">
        <div className="panel-heading">
          <div><h2>{t('departments')}</h2><p className="muted">{t('departmentDirectoryDescription')}</p></div>
          <span className="live-dot">{departments.length} {t('departments')}</span>
        </div>
        {loading ? (
          <div className="loading-inline" role="status">{t('loading')}</div>
        ) : !visibleDepartments.length ? (
          <div className="empty-table"><Building2 size={25} /><p>{departments.length ? t('noSearchResults') : t('noDepartmentsAvailable')}</p></div>
        ) : (
          <div className="department-grid">
            {visibleDepartments.map((department) => (
              <article className="department-card" key={department.id}>
                <span className="department-icon"><Building2 size={18} /></span>
                <div><b>{department.name}</b><span>{department.code}</span></div>
                <small>{faculty.filter((member) => (
                  member.profiles.department_ids?.includes(department.id)
                  || member.profiles.department_id === department.id
                )).length} {t('facultyMembers')}</small>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
