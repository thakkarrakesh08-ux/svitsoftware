import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bell, CheckCheck, Mail, Megaphone, Send } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import '../modules.css';

const blankMessage = { department_id: '', recipient_id: '', title: '', message: '' };

export default function Notifications() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const canSend = ['university_admin', 'principal', 'hod'].includes(user?.role);
  const isHod = user?.role === 'hod';
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [departments, setDepartments] = useState([]);
  const [faculty, setFaculty] = useState([]);
  const [form, setForm] = useState({ ...blankMessage, department_id: user?.department_id || '' });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [listResult, countResult] = await Promise.all([
        apiRequest('/notifications'),
        apiRequest('/notifications/unread-count'),
      ]);
      setNotifications(listResult.notifications);
      setUnreadCount(countResult.unread_count);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadNotifications(); }, [loadNotifications]);

  useEffect(() => {
    if (!canSend) return undefined;
    let active = true;
    Promise.all([apiRequest('/departments'), apiRequest('/faculty')])
      .then(([departmentResult, facultyResult]) => {
        if (!active) return;
        setDepartments(departmentResult.departments);
        setFaculty(facultyResult.faculty);
        if (!user.department_id && departmentResult.departments.length) {
          setForm((current) => ({ ...current, department_id: departmentResult.departments[0].id }));
        }
      })
      .catch((loadError) => { if (active) setError(loadError.message); });
    return () => { active = false; };
  }, [canSend, user.department_id]);

  const visibleFaculty = useMemo(
    () => faculty.filter((member) => member.profiles.department_id === form.department_id),
    [faculty, form.department_id],
  );

  async function sendNotification(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiRequest('/notifications', {
        method: 'POST',
        body: JSON.stringify({
          department_id: isHod ? user.department_id : form.department_id,
          recipient_id: form.recipient_id || null,
          title: form.title,
          message: form.message,
        }),
      });
      setForm((current) => ({ ...current, recipient_id: '', title: '', message: '' }));
      setNotice(t('notificationSent'));
      await loadNotifications();
    } catch (sendError) {
      setError(sendError.message);
    } finally {
      setBusy(false);
    }
  }

  async function updateReceipt(notification, action) {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/notifications/${notification.id}/receipt`, {
        method: 'PATCH',
        body: JSON.stringify({ action }),
      });
      await loadNotifications();
      setNotice(t(action === 'read' ? 'notificationMarkedRead' : 'notificationAcknowledged'));
    } catch (updateError) {
      setError(updateError.message);
    }
  }

  return (
    <section className="module-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t('workspace')}</p>
          <h1>{t('notifications')}</h1>
          <p className="muted">{t('notificationsDescription')}</p>
        </div>
        <span className="unread-count"><Bell size={16} />{t('unreadCount', { count: unreadCount })}</span>
      </div>
      {error && <div className="notice error" role="alert">{error}<button className="text-button" onClick={loadNotifications}>{t('retry')}</button></div>}
      {notice && <div className="notice info" role="status">{notice}</div>}

      {canSend && (
        <form className="panel editor-panel" onSubmit={sendNotification}>
          <div className="panel-heading"><div><h2>{t('sendReminder')}</h2><p className="muted">{t('notificationAudienceHelp')}</p></div><Megaphone size={19} color="#168c82" /></div>
          <div className="form-grid">
            {!isHod && <label>{t('department')}<select required value={form.department_id} onChange={(event) => setForm({ ...form, department_id: event.target.value, recipient_id: '' })}>
              <option value="">{t('selectDepartment')}</option>
              {departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
            </select></label>}
            <label>{t('recipient')}<select value={form.recipient_id} onChange={(event) => setForm({ ...form, recipient_id: event.target.value })}>
              <option value="">{t('wholeDepartment')}</option>
              {visibleFaculty.map((member) => <option key={member.profile_id} value={member.profile_id}>{member.profiles.full_name} · {member.employee_number}</option>)}
            </select></label>
            <label className="full-width-field">{t('notificationTitle')}<input required maxLength={160} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label>
            <label className="full-width-field">{t('message')}<textarea required maxLength={4000} value={form.message} onChange={(event) => setForm({ ...form, message: event.target.value })} /></label>
          </div>
          <div className="form-actions"><button className="primary-button compact-action" disabled={busy || !form.department_id}>{busy ? t('sending') : <><Send size={14} />{t('sendNotification')}</>}</button></div>
        </form>
      )}

      <div className="notification-list">
        {loading ? <div className="panel loading-inline" role="status">{t('loadingNotifications')}</div> : !notifications.length ? (
          <div className="panel empty-table"><Bell size={25} /><p>{t('noNotifications')}</p></div>
        ) : notifications.map((notification) => {
          const receipt = notification.notification_receipts?.[0];
          const isUnread = !receipt?.read_at;
          return (
            <article className={`panel notification-card${isUnread ? ' notification-unread' : ''}`} key={notification.id}>
              <span className="notification-icon"><Mail size={17} /></span>
              <div className="notification-body">
                <div className="notification-title-row"><h2>{notification.title}</h2><time>{new Date(notification.created_at).toLocaleString()}</time></div>
                <p>{notification.message}</p>
                <small>{t('sentBy')} {notification.sender?.full_name || t('edutrackAdmin')}</small>
                <div className="notification-actions">
                  {isUnread && <button className="row-action" onClick={() => updateReceipt(notification, 'read')}>{t('markAsRead')}</button>}
                  {!receipt?.acknowledged_at && <button className="row-action" onClick={() => updateReceipt(notification, 'acknowledge')}><CheckCheck size={14} />{t('acknowledge')}</button>}
                  {receipt?.acknowledged_at && <span className="status-pill status-active">{t('acknowledged')}</span>}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
