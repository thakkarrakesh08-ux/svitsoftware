<script lang="ts">
	import { Settings2 } from '@lucide/svelte';

	type Props = {
		data: any;
		readonly?: boolean;
		showCollegePicker?: boolean;
		form?: any;
	};
	let { data, readonly = false, showCollegePicker = false, form }: Props = $props();
	const s = $derived(data.settings?.effective ?? {});
	const success = $derived(data.successMessage);

	function handleCollegeChange(event: Event) {
		const value = (event.currentTarget as HTMLSelectElement).value;
		const url = new URL(window.location.href);
		if (value) {
			url.searchParams.set('collegeId', value);
		} else {
			url.searchParams.delete('collegeId');
		}
		url.searchParams.delete('success');
		window.location.href = url.toString();
	}
</script>

{#if form?.error}<div class="alert error-banner" role="alert">{form.error}</div>{/if}
{#if success}<div class="success error-banner" role="status">{success}</div>{/if}

<form method="POST" action="?/upsert" class="panel form-section">
	<div class="form-section-heading"><span class="form-section-icon"><Settings2 size={16} /></span><div><h2>Assignment settings</h2><p>{readonly ? 'Effective (inherited) settings — managed by your Principal / University Admin.' : 'University-level defaults are inherited by colleges unless a college row overrides them.'}</p></div></div>
	<div class="fields-grid">
		{#if showCollegePicker}
			<label class="form-field"><span>Applies to college (blank = university level)</span>
				<select name="college_id" disabled={readonly} onchange={handleCollegeChange}><option value="">University level</option>{#each data.colleges as c (c.id)}<option value={c.id} selected={c.id === (data.settings?.selectedCollegeId ?? data.settings?.collegeRow?.college_id)}>{c.college_name}</option>{/each}</select>
			</label>
		{/if}
		<label class="form-field"><span>Assignment numbering format</span><input name="numbering_format" value={s.numbering_format ?? 'ASG-{YYYY}-{SEQ5}'} disabled={readonly} /><small class="muted">Tokens: {"{YYYY}"}, {"{SEQ5}"}, {"{COLLEGE}"}</small></label>
		<label class="form-field"><span>Default priority code</span><input name="default_priority_code" value={s.default_priority_code ?? 'normal'} disabled={readonly} /></label>
		<label class="form-field"><span>Default reminder days before due</span><input name="reminder_days_before" value={(s.reminder_days_before ?? [3, 1, 0]).join(', ')} disabled={readonly} /></label>
		<label class="form-field"><span>Overdue repeat reminder (days)</span><input type="number" name="overdue_repeat_days" min="0" max="365" value={s.overdue_repeat_days ?? 1} disabled={readonly} /></label>
		<label class="form-field"><span>Maximum upload size (bytes)</span><input type="number" name="max_file_size_bytes" min="1024" value={s.max_file_size_bytes ?? 10485760} disabled={readonly} /></label>
		<label class="form-field"><span>Allowed file extensions</span><input name="allowed_file_extensions" value={(s.allowed_file_extensions ?? []).join(', ')} disabled={readonly} /></label>
		<label class="form-field"><span>Maximum submission versions</span><input type="number" name="max_submission_versions" min="1" max="100" value={s.max_submission_versions ?? 10} disabled={readonly} /></label>
		<label class="form-field"><span>Maximum revision count</span><input type="number" name="max_revision_count" min="0" max="50" value={s.max_revision_count ?? 3} disabled={readonly} /></label>
		<label class="form-field"><span>Completion rule</span>
			<select name="completion_rule" disabled={readonly}>
				<option value="approved_over_eligible" selected={s.completion_rule !== 'submitted_or_approved_over_eligible'}>approved_over_eligible</option>
				<option value="submitted_or_approved_over_eligible" selected={s.completion_rule === 'submitted_or_approved_over_eligible'}>submitted_or_approved_over_eligible</option>
			</select>
		</label>
		<label class="form-field"><span>Retention / archival (days, 0 = keep)</span><input type="number" name="retention_days" min="0" max="3650" value={s.retention_days ?? 0} disabled={readonly} /></label>
		<label class="checkbox-option"><input type="checkbox" name="allow_late_submission" checked={s.allow_late_submission !== false} disabled={readonly} /><span>Allow late submission by default</span></label>
		<label class="checkbox-option"><input type="checkbox" name="revision_allowed" checked={s.revision_allowed !== false} disabled={readonly} /><span>Revision allowed by default</span></label>
		<label class="checkbox-option"><input type="checkbox" name="hod_review_required" checked={s.hod_review_required !== false} disabled={readonly} /><span>HOD review required by default</span></label>
		<label class="checkbox-option"><input type="checkbox" name="principal_review_required" checked={!!s.principal_review_required} disabled={readonly} /><span>Principal review required by default</span></label>
		<label class="checkbox-option"><input type="checkbox" name="marks_enabled" checked={!!s.marks_enabled} disabled={readonly} /><span>Marks/score enabled by default</span></label>
	</div>
	{#if !readonly}<button class="primary-button" type="submit" style="margin-top:14px">Save settings</button>{/if}
	<p class="profile-note">Overdue calculation: open recipients past their (possibly extended) due date become Overdue server-side; returned work past its revision deadline also becomes Overdue. Cancelled assignments and valid submitted work never count as overdue.</p>
</form>
