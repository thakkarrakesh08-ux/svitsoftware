import { useCallback, useEffect, useState } from 'react';
import { BookOpen, Check, Clock3, History, Plus, Send, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import '../modules.css';

function localDate() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

const blankPlan = {
  timetable_id: '',
  lesson_date: localDate(),
  topic: '',
  description: '',
  teaching_methodology: '',
  learning_outcomes: '',
};

export default function LessonPlans() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const isFaculty = user?.role === 'faculty';
  const canReview = ['university_admin', 'principal', 'hod'].includes(user?.role);
  const [plans, setPlans] = useState([]);
  const [timetable, setTimetable] = useState([]);
  const [form, setForm] = useState(blankPlan);
  const [editing, setEditing] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [reviewDraft, setReviewDraft] = useState(null);
  const [audit, setAudit] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');

  const loadPlans = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { lesson_plans: rows } = await apiRequest('/lesson-plans');
      setPlans(rows);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadPlans(); }, [loadPlans]);

  useEffect(() => {
    if (!isFaculty) return undefined;
    let active = true;
    apiRequest(`/timetable?faculty_id=${encodeURIComponent(user.id)}`)
      .then(({ timetable: rows }) => {
        if (!active) return;
        setTimetable(rows);
        if (rows.length) setForm((current) => ({ ...current, timetable_id: rows[0].id }));
      })
      .catch((loadError) => { if (active) setError(loadError.message); });
    return () => { active = false; };
  }, [isFaculty, user.id]);

  function startCreate() {
    setForm({ ...blankPlan, timetable_id: timetable[0]?.id || '' });
    setEditing(null);
    setFormOpen(true);
    setActionError('');
    setNotice('');
  }

  function startEdit(plan) {
    setForm({
      timetable_id: plan.timetable_id,
      lesson_date: plan.lesson_date,
      topic: plan.topic,
      description: plan.description || '',
      teaching_methodology: plan.teaching_methodology || '',
      learning_outcomes: plan.learning_outcomes || '',
    });
    setEditing(plan);
    setFormOpen(true);
    setActionError('');
    setNotice('');
  }

  function closeForm() {
    setFormOpen(false);
    setEditing(null);
  }

  async function saveDraft(event) {
    event.preventDefault();
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      const content = {
        topic: form.topic,
        description: form.description,
        teaching_methodology: form.teaching_methodology,
        learning_outcomes: form.learning_outcomes,
      };
      if (editing) {
        await apiRequest(`/lesson-plans/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(content),
        });
        setNotice(t('lessonPlanSaved'));
      } else {
        await apiRequest('/lesson-plans', {
          method: 'POST',
          body: JSON.stringify({ ...content, timetable_id: form.timetable_id, lesson_date: form.lesson_date }),
        });
        setNotice(t('lessonPlanDraftCreated'));
      }
      closeForm();
      await loadPlans();
    } catch (saveError) {
      setActionError(saveError.message);
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(plan, action) {
    setActionError('');
    setNotice('');
    try {
      await apiRequest(`/lesson-plans/${plan.id}/${action}`, { method: 'POST', body: JSON.stringify({}) });
      setNotice(t(action === 'submit' ? 'lessonPlanSubmitted' : 'lessonPlanCompleted'));
      await loadPlans();
    } catch (statusError) {
      setActionError(statusError.message);
    }
  }

  async function reviewPlan(event) {
    event.preventDefault();
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      await apiRequest(`/lesson-plans/${reviewDraft.id}/review`, {
        method: 'PATCH',
        body: JSON.stringify({
          decision: reviewDraft.decision,
          rejection_reason: reviewDraft.decision === 'rejected' ? reviewDraft.rejection_reason : null,
        }),
      });
      setReviewDraft(null);
      setNotice(t(reviewDraft.decision === 'approved' ? 'lessonPlanApproved' : 'lessonPlanRejected'));
      await loadPlans();
    } catch (reviewError) {
      setActionError(reviewError.message);
    } finally {
      setBusy(false);
    }
  }

  async function showAudit(plan) {
    setActionError('');
    try {
      const { audit_logs: rows } = await apiRequest(`/lesson-plans/${plan.id}/audit`);
      setAudit({ id: plan.id, rows });
    } catch (auditError) {
      setActionError(auditError.message);
    }
  }

  function lectureLabel(item) {
    return `${item.subjects?.code || item.subjects?.name} · ${item.classes?.name} · ${item.classes?.division} · ${t('lectureShort')} ${item.lecture_number}`;
  }

  return (
    <section className="module-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t('academicPlanning')}</p>
          <h1>{t('lessonPlans')}</h1>
          <p className="muted">{t('lessonPlansDescription')}</p>
        </div>
        {isFaculty && <button className="primary-button compact-action" onClick={startCreate}><Plus size={16} />{t('newLessonPlan')}</button>}
      </div>
      {error && <div className="notice error" role="alert">{error}<button className="text-button" onClick={loadPlans}>{t('retry')}</button></div>}
      {actionError && <div className="notice error" role="alert">{actionError}</div>}
      {notice && <div className="notice info" role="status">{notice}</div>}

      {formOpen && (
        <form className="panel editor-panel" onSubmit={saveDraft}>
          <div className="panel-heading">
            <div><h2>{editing ? t('editLessonPlan') : t('newLessonPlan')}</h2><p className="muted">{t('lessonPlanDraftOnly')}</p></div>
            <button type="button" className="icon-button" aria-label={t('close')} onClick={closeForm}><X size={18} /></button>
          </div>
          <div className="form-grid">
            <label>{t('lecture')}<select required value={form.timetable_id} onChange={(event) => setForm({ ...form, timetable_id: event.target.value })} disabled={!!editing}>
              <option value="">{t('selectLecture')}</option>
              {timetable.map((item) => <option key={item.id} value={item.id}>{lectureLabel(item)}</option>)}
            </select></label>
            <label>{t('date')}<input type="date" required value={form.lesson_date} onChange={(event) => setForm({ ...form, lesson_date: event.target.value })} disabled={!!editing} /></label>
            <label>{t('lessonTopic')}<input required maxLength={200} value={form.topic} onChange={(event) => setForm({ ...form, topic: event.target.value })} /></label>
            <label>{t('teachingMethodology')}<textarea maxLength={2000} value={form.teaching_methodology} onChange={(event) => setForm({ ...form, teaching_methodology: event.target.value })} /></label>
            <label>{t('learningOutcomes')}<textarea maxLength={2000} value={form.learning_outcomes} onChange={(event) => setForm({ ...form, learning_outcomes: event.target.value })} /></label>
            <label className="full-width-field">{t('lessonDescription')}<textarea maxLength={4000} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
          </div>
          <div className="form-actions"><button className="primary-button compact-action" disabled={busy || !timetable.length}>{busy ? t('saving') : t('saveDraft')}</button><button type="button" className="secondary-button" onClick={closeForm}>{t('cancel')}</button></div>
        </form>
      )}

      {loading ? <div className="panel loading-inline" role="status">{t('loadingLessonPlans')}</div> : !plans.length ? (
        <div className="panel empty-table"><BookOpen size={25} /><p>{t('noLessonPlans')}</p></div>
      ) : (
        <div className="lesson-plan-list">
          {plans.map((plan) => (
            <article className="panel lesson-plan-card" key={plan.id}>
              <div className="lesson-plan-heading">
                <div>
                  <p className="eyebrow">{plan.lesson_date} · {lectureLabel(plan.timetables)}</p>
                  <h2>{plan.topic}</h2>
                  <p className="muted">{plan.timetables.classes.name} · {plan.timetables.subjects.name}</p>
                </div>
                <span className={`status-pill lesson-status-${plan.status}`}>{t(`lessonStatus_${plan.status}`)}</span>
              </div>
              {plan.description && <p className="lesson-description">{plan.description}</p>}
              <div className="lesson-metadata">
                {plan.teaching_methodology && <span><b>{t('teachingMethodology')}:</b> {plan.teaching_methodology}</span>}
                {plan.learning_outcomes && <span><b>{t('learningOutcomes')}:</b> {plan.learning_outcomes}</span>}
                {plan.rejection_reason && <span className="rejection-reason"><b>{t('rejectionReason')}:</b> {plan.rejection_reason}</span>}
              </div>
              <div className="lesson-actions">
                {isFaculty && ['draft', 'rejected'].includes(plan.status) && <>
                  <button className="secondary-button" onClick={() => startEdit(plan)}>{t('edit')}</button>
                  <button className="primary-button compact-action" onClick={() => changeStatus(plan, 'submit')}><Send size={14} />{t('submitForApproval')}</button>
                </>}
                {isFaculty && plan.status === 'approved' && <button className="primary-button compact-action" onClick={() => changeStatus(plan, 'complete')}><Check size={14} />{t('markCompleted')}</button>}
                {canReview && plan.status === 'submitted' && <button className="primary-button compact-action" onClick={() => setReviewDraft({ id: plan.id, decision: 'approved', rejection_reason: '' })}><Clock3 size={14} />{t('reviewPlan')}</button>}
                <button className="row-action" onClick={() => showAudit(plan)}><History size={15} />{t('viewAudit')}</button>
              </div>
              {reviewDraft?.id === plan.id && (
                <form className="correction-form review-form" onSubmit={reviewPlan}>
                  <label>{t('reviewDecision')}<select value={reviewDraft.decision} onChange={(event) => setReviewDraft({ ...reviewDraft, decision: event.target.value })}>
                    <option value="approved">{t('approve')}</option><option value="rejected">{t('reject')}</option>
                  </select></label>
                  {reviewDraft.decision === 'rejected' && <label>{t('rejectionReason')}<textarea required minLength={5} maxLength={1000} value={reviewDraft.rejection_reason} onChange={(event) => setReviewDraft({ ...reviewDraft, rejection_reason: event.target.value })} /></label>}
                  <div className="form-actions"><button className="primary-button compact-action" disabled={busy}>{busy ? t('saving') : t('saveReview')}</button><button type="button" className="secondary-button" onClick={() => setReviewDraft(null)}>{t('cancel')}</button></div>
                </form>
              )}
              {audit?.id === plan.id && <div className="lesson-audit">
                {!audit.rows.length ? <span className="muted">{t('noLessonPlanAudit')}</span> : audit.rows.map((entry) => (
                  <div key={entry.id}><span>{new Date(entry.created_at).toLocaleString()}</span><b>{t(`lessonStatus_${entry.from_status}`)} → {t(`lessonStatus_${entry.to_status}`)}</b><span>{entry.profiles.full_name}{entry.note ? ` · ${entry.note}` : ''}</span></div>
                ))}
              </div>}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
