<script lang="ts">
	import { DAY_NAMES } from '../../shared/calendar-schemas';

	type Option = { id: string; [k: string]: any };
	let {
		options,
		settings = {},
		initial = null,
		mode = 'create',
		role = 'university_admin',
		defaultCollegeId = null,
		defaultDepartmentId = null,
		timezone = 'Asia/Kolkata'
	}: {
		options: {
			colleges: Option[];
			departments: Option[];
			programmes: Option[];
			branches: Option[];
			semesters: Option[];
			divisions: Option[];
			academicYears: Option[];
			categories: Array<Option & { is_active: boolean }>;
			users: Option[];
		};
		settings?: Record<string, unknown>;
		initial?: Record<string, any> | null;
		mode?: 'create' | 'edit';
		role?: string;
		defaultCollegeId?: string | null;
		defaultDepartmentId?: string | null;
		timezone?: string;
	} = $props();

	const priorities: string[] = Array.isArray(settings.event_priorities)
		? (settings.event_priorities as string[])
		: ['low', 'normal', 'high', 'critical'];
	const isFaculty = role === 'faculty';
	const isAdmin = role === 'university_admin';
	const v = (name: string, fallback = '') => (initial?.[name] ?? fallback) as string;
	const activeCategories = options.categories.filter((c) => c.is_active);
	const bydaySelected: number[] = (() => {
		try {
			const rule = typeof initial?.recurrence_rule === 'string' ? JSON.parse(initial.recurrence_rule) : initial?.recurrence_rule;
			return Array.isArray(rule?.byday) ? rule.byday : [];
		} catch {
			return [];
		}
	})();
	const ruleObj: any = (() => {
		try {
			return typeof initial?.recurrence_rule === 'string' ? JSON.parse(initial.recurrence_rule) : initial?.recurrence_rule ?? {};
		} catch {
			return {};
		}
	})();
</script>

{#if initial?.id}<input type="hidden" name="id" value={initial.id} />{/if}

<div class="form-section-grid">
	<label class="form-field">
		<span>Event title *</span>
		<input name="event_title" required value={v('event_title')} placeholder="e.g. Internal Examination 1" />
	</label>
	<label class="form-field">
		<span>Category *</span>
		<select name="category_id" required>
			{#each activeCategories as c (c.id)}
				<option value={c.id} selected={initial?.category_id === c.id}>{c.category_name} ({c.category_type})</option>
			{/each}
		</select>
	</label>
	<label class="form-field">
		<span>Description</span>
		<textarea name="event_description" rows="2">{v('event_description')}</textarea>
	</label>
	<label class="form-field">
		<span>Location</span>
		<input name="event_location" value={v('event_location')} />
	</label>
	<label class="form-field">
		<span>Start date *</span>
		<input type="date" name="start_date" required value={v('start_date')} />
	</label>
	<label class="form-field">
		<span>End date *</span>
		<input type="date" name="end_date" required value={v('end_date')} />
	</label>
	<label class="form-field">
		<span>Start time</span>
		<input type="time" name="start_time" value={v('start_time', '').slice(0, 5)} />
	</label>
	<label class="form-field">
		<span>End time</span>
		<input type="time" name="end_time" value={v('end_time', '').slice(0, 5)} />
	</label>
	<label class="checkbox-field">
		<input type="checkbox" name="is_all_day" checked={Boolean(initial?.is_all_day)} /> All-day event
	</label>
	<label class="form-field">
		<span>Timezone</span>
		<input name="timezone" value={v('timezone', timezone)} />
	</label>
	<label class="form-field">
		<span>Priority</span>
		<select name="event_priority">
			{#each priorities as p (p)}
				<option value={p} selected={(initial?.event_priority ?? 'normal') === p}>{p}</option>
			{/each}
		</select>
	</label>
	<label class="form-field">
		<span>Visibility</span>
		{#if isFaculty}
			<input value="Personal (only you)" disabled />
			<input type="hidden" name="visibility" value="personal" />
		{:else}
			<select name="visibility">
				{#each ['university', 'college', 'department', 'staff', 'students', 'public'] as vis (vis)}
					<option value={vis} selected={(initial?.visibility ?? 'college') === vis}>{vis}</option>
				{/each}
			</select>
		{/if}
	</label>
</div>

{#if !isFaculty}
	<div class="form-section">
		<h3 class="form-section-heading">Scope</h3>
		<div class="form-section-grid">
			<label class="form-field">
				<span>Academic year *</span>
				<select name="academic_year_id" required>
					{#each options.academicYears as y (y.id)}
						<option value={y.id} selected={initial?.academic_year_id === y.id || (!initial && y.is_current)}>{y.year_name}{y.is_current ? ' (current)' : ''}</option>
					{/each}
				</select>
			</label>
			{#if isAdmin}
				<label class="form-field">
					<span>College (leave blank = university-wide)</span>
					<select name="college_id">
						<option value="">University-wide</option>
						{#each options.colleges as c (c.id)}
							<option value={c.id} selected={initial?.college_id === c.id}>{c.college_name}</option>
						{/each}
					</select>
				</label>
				<fieldset class="form-field span-all">
					<span>Or select specific colleges (multi-college event)</span>
					<div class="checkbox-grid">
						{#each options.colleges as c (c.id)}
							<label class="checkbox-option">
								<input type="checkbox" name="college_ids" value={c.id} checked={(initial?.college_ids ?? []).includes?.(c.id)} />
								{c.college_code} — {c.college_name}
							</label>
						{/each}
					</div>
				</fieldset>
			{:else if role === 'principal' || role === 'hod'}
				<input type="hidden" name="college_id" value={defaultCollegeId ?? ''} />
			{/if}
			{#if role !== 'principal' || true}
				<label class="form-field">
					<span>Department</span>
					<select name="department_id">
						<option value="">All departments</option>
						{#each options.departments.filter((d) => !defaultCollegeId || !d.college_id || d.college_id === defaultCollegeId) as d (d.id)}
							<option value={d.id} selected={(initial?.department_id ?? defaultDepartmentId) === d.id}>{d.department_name}</option>
						{/each}
					</select>
				</label>
			{/if}
			<label class="form-field">
				<span>Programme</span>
				<select name="programme_id">
					<option value="">Any</option>
					{#each options.programmes as p (p.id)}<option value={p.id} selected={initial?.programme_id === p.id}>{p.programme_name}</option>{/each}
				</select>
			</label>
			<label class="form-field">
				<span>Branch</span>
				<select name="branch_id">
					<option value="">Any</option>
					{#each options.branches as b (b.id)}<option value={b.id} selected={initial?.branch_id === b.id}>{b.branch_name}</option>{/each}
				</select>
			</label>
			<label class="form-field">
				<span>Semester</span>
				<select name="semester_id">
					<option value="">Any</option>
					{#each options.semesters as s (s.id)}<option value={s.id} selected={initial?.semester_id === s.id}>{s.semester_name}</option>{/each}
				</select>
			</label>
			<label class="form-field">
				<span>Division</span>
				<select name="division_id">
					<option value="">Any</option>
					{#each options.divisions as dv (dv.id)}<option value={dv.id} selected={initial?.division_id === dv.id}>{dv.division_name}</option>{/each}
				</select>
			</label>
		</div>
	</div>

	<div class="form-section">
		<h3 class="form-section-heading">Recipients (optional — determines reminders)</h3>
		<div class="form-section-grid">
			<fieldset class="form-field span-all">
				<span>Individual users</span>
				<select name="recipient_user_ids" multiple size="5">
					{#each options.users as u (u.id)}
						<option value={u.id}>{u.full_name} ({u.role})</option>
					{/each}
				</select>
			</fieldset>
			<fieldset class="form-field span-all">
				<span>By role</span>
				<div class="checkbox-grid">
					{#each ['university_admin', 'principal', 'hod', 'faculty', 'student'] as r (r)}
						<label class="checkbox-option"><input type="checkbox" name="recipient_roles" value={r} />{r.replace('_', ' ')}</label>
					{/each}
				</div>
			</fieldset>
		</div>
	</div>
{:else}
	<input type="hidden" name="academic_year_id" value={initial?.academic_year_id ?? options.academicYears.find((y) => y.is_current)?.id ?? options.academicYears[0]?.id ?? ''} />
{/if}

<div class="form-section">
	<h3 class="form-section-heading">Recurrence</h3>
	<label class="checkbox-field">
		<input type="checkbox" name="is_recurring" checked={Boolean(initial?.is_recurring)} /> This event repeats
	</label>
	<div class="form-section-grid">
		<label class="form-field">
			<span>Frequency</span>
			<select name="recurrence_freq">
				{#each ['weekly', 'daily', 'monthly', 'yearly', 'custom'] as f (f)}
					<option value={f} selected={(ruleObj.freq ?? 'weekly') === f}>{f}</option>
				{/each}
			</select>
		</label>
		<label class="form-field">
			<span>Every (interval)</span>
			<input type="number" name="recurrence_interval" min="1" max="99" value={ruleObj.interval ?? 1} />
		</label>
		<label class="form-field">
			<span>Repeat until</span>
			<input type="date" name="recurrence_until" value={initial?.recurrence_end_date ?? ruleObj.until ?? ''} />
		</label>
		<label class="form-field">
			<span>Or repeat count times</span>
			<input type="number" name="recurrence_count" min="1" max="5000" value={ruleObj.count ?? ''} placeholder="Leave blank when using until" />
		</label>
		<fieldset class="form-field span-all">
			<span>Repeat on days (weekly/custom)</span>
			<div class="checkbox-grid">
				{#each DAY_NAMES as day, i (day)}
					<label class="checkbox-option"><input type="checkbox" name="byday" value={i} checked={bydaySelected.includes(i)} />{day.slice(0, 3)}</label>
				{/each}
			</div>
		</fieldset>
	</div>
</div>

<div class="form-section">
	<h3 class="form-section-heading">Attachments (optional)</h3>
	<label class="form-field">
		<span>Files (PDF, Office, images — max 10 MB each)</span>
		<input type="file" name="attachments" multiple />
	</label>
	<p class="form-hint">Files are stored privately and shared only with people who can view this event, via signed links.</p>
</div>

{#if mode === 'edit'}
	<label class="form-field">
		<span>Revision reason</span>
		<input name="revision_reason" placeholder="Why is this event changing?" />
	</label>
{/if}
