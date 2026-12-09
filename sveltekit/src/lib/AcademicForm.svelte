<script lang="ts">
	import { Save } from '@lucide/svelte';
	import type { AcademicEntity } from '#lib/academic';
	import { ACADEMIC_ENTITY_META, SUBJECT_CATEGORIES } from '#lib/academic';
	import {
		ENTITY_FIELDS,
		recordToValues,
		type FieldDef
	} from '#lib/academic-fields';
	import type { FormOptions, OptionRow } from '#lib/server/academic-management';

	type Opt = { value: string; label: string; hint?: string };

	let {
		entity,
		mode,
		record,
		initialValues,
		options,
		errorMessage,
		successMessage
	}: {
		entity: AcademicEntity;
		mode: 'create' | 'edit';
		record: Record<string, unknown>;
		initialValues: Record<string, string | boolean>;
		options: FormOptions;
		errorMessage?: string;
		successMessage?: string;
	} = $props();

	function masterOptions(category: string): Opt[] {
		const seen = new Set<string>();
		return options.masterOptions
			.filter((option) => option.category === category)
			.filter((option) => {
				if (seen.has(option.code)) return false;
				seen.add(option.code);
				return true;
			})
			.map((option) => ({ value: option.code, label: option.label }));
	}

	function toOpts(rows: OptionRow[]): Opt[] {
		return rows.map((row) => ({
			value: row.id,
			label: row.label,
			hint: row.code ?? undefined
		}));
	}

	function normalizeValues(input: Record<string, string | boolean> | undefined) {
		const base: Record<string, string | boolean> = { ...recordToValues(entity, record) };
		if (!input) return base;
		for (const [key, value] of Object.entries(input)) {
			if (typeof value === 'boolean') base[key] = value;
			else if (value === 'true' && typeof base[key] === 'boolean') base[key] = true;
			else if (value === 'false' && typeof base[key] === 'boolean') base[key] = false;
			else base[key] = value;
		}
		return base;
	}

	function initialFormValues() {
		return normalizeValues(initialValues);
	}

	function initialOptionState(): Record<string, Opt[]> {
		return {
			colleges: toOpts(options.colleges),
			departments: toOpts(options.departments),
			programmes: toOpts(options.programmes),
			branches: toOpts(options.branches),
			semesters: toOpts(options.semesters),
			academic_years: toOpts(options.academicYears),
			subjects: toOpts(options.subjects),
			hod_users: toOpts(options.hodUsers),
			master_programme_type: masterOptions('programme_type'),
			master_qualification_level: masterOptions('qualification_level'),
			master_subject_type: masterOptions('subject_type'),
			master_semester_level: masterOptions('semester_level'),
			subject_category: SUBJECT_CATEGORIES.map((option) => ({
				value: option.value,
				label: option.label
			}))
		};
	}

	let values = $state<Record<string, string | boolean>>(initialFormValues());
	let optionState = $state<Record<string, Opt[]>>(initialOptionState());
	let busy = $state(false);
	let asyncError = $state('');

	const fields = $derived(ENTITY_FIELDS[entity]);
	const title = $derived(mode === 'create' ? 'Create' : 'Save changes');

	function text(name: string) {
		return String(values[name] ?? '');
	}

	function checked(name: string) {
		return values[name] === true || values[name] === 'true';
	}

	async function fetchOptions(type: string, params: Record<string, string>) {
		const url = new URL('/api/academic/options', window.location.origin);
		url.searchParams.set('type', type);
		for (const [key, value] of Object.entries(params)) {
			if (value) url.searchParams.set(key, value);
		}
		const response = await fetch(url, { headers: { accept: 'application/json' } });
		if (!response.ok) return [];
		const payload = (await response.json()) as { options?: OptionRow[] };
		return payload.options ?? [];
	}

	async function load(source: string, type: string, params: Record<string, string>) {
		busy = true;
		asyncError = '';
		try {
			optionState[source] = toOpts(await fetchOptions(type, params));
		} catch (cause) {
			asyncError = cause instanceof Error ? cause.message : 'Unable to load dependent options.';
		} finally {
			busy = false;
		}
	}

	async function onCollegeChange() {
		for (const key of [
			'department_id',
			'programme_id',
			'branch_id',
			'semester_id',
			'subject_id',
			'hod_user_id',
			'academic_year_id'
		]) {
			if (key in values) values[key] = '';
		}
		const college = text('college_id');
		if (!college) return;
		await Promise.all([
			load('departments', 'departments', { college_id: college }),
			load('programmes', 'programmes', { college_id: college }),
			load('branches', 'branches', { college_id: college }),
			load('subjects', 'subjects', { college_id: college }),
			load('academic_years', 'academic_years', { college_id: college })
		]);
	}

	async function onDepartmentChange() {
		if ('subject_id' in values) values.subject_id = '';
		if ('hod_user_id' in values) values.hod_user_id = '';
		const college = text('college_id');
		const department = text('department_id');
		if (!college) return;
		const tasks: Promise<void>[] = [];
		if ('hod_user_id' in values && department) {
			tasks.push(load('hod_users', 'hod_users', { college_id: college, department_id: department }));
		}
		if ('subject_id' in values) {
			tasks.push(load('subjects', 'subjects', { college_id: college, department_id: department }));
		}
		await Promise.all(tasks);
	}

	async function onBranchChange() {
		if ('semester_id' in values) values.semester_id = '';
		if ('subject_id' in values) values.subject_id = '';
		const college = text('college_id');
		const branch = text('branch_id');
		if (!college || !branch) return;
		const tasks: Promise<void>[] = [];
		if ('semester_id' in values) {
			tasks.push(load('semesters', 'semesters', { college_id: college, branch_id: branch }));
		}
		if ('subject_id' in values) {
			tasks.push(load('subjects', 'subjects', { college_id: college, branch_id: branch }));
		}
		await Promise.all(tasks);
	}

	function sourceFor(field: FieldDef) {
		return field.options ? optionState[field.options] ?? [] : [];
	}

	function entityRoute() {
		return ACADEMIC_ENTITY_META[entity].route;
	}

	function addMissingOption(field: FieldDef) {
		const source = field.options;
		if (!source || !optionState[source]) return;
		const current = text(field.name);
		if (!current || optionState[source].some((option) => option.value === current)) return;
		optionState[source] = [{ value: current, label: current }, ...optionState[source]];
	}

	$effect(() => {
		for (const field of fields) addMissingOption(field);
	});
</script>

{#if errorMessage}
	<div class="alert error-banner" role="alert">{errorMessage}</div>
{/if}
{#if asyncError}
	<div class="alert error-banner" role="alert">{asyncError}</div>
{/if}
{#if successMessage === 'created'}
	<div class="alert success-banner" role="status">Record created successfully.</div>
{:else if successMessage === 'updated'}
	<div class="alert success-banner" role="status">Changes saved successfully.</div>
{:else if successMessage === 'activated'}
	<div class="alert success-banner" role="status">Record activated.</div>
{:else if successMessage === 'deactivated'}
	<div class="alert success-banner" role="status">Record deactivated.</div>
{/if}

<form method="POST" action={mode === 'create' ? '?/create' : '?/update'} class="academic-form">
	{#if mode === 'edit'}<input type="hidden" name="id" value={String(record.id ?? '')} />{/if}

	<section class="panel form-section">
		<div class="fields-grid">
			{#each fields as field (field.name)}
				{@const span = field.span === 3 ? 'span-three' : field.span === 2 ? 'span-two' : ''}
				{#if field.type === 'textarea'}
					<label class="form-field {span}">
						<span>{field.label}{#if field.required}<b>*</b>{/if}</span>
						<textarea
							name={field.name}
							rows="3"
							maxlength="4000"
							placeholder={field.placeholder ?? ''}
							required={field.required}
							value={text(field.name)}
							oninput={(event) => (values[field.name] = event.currentTarget.value)}
						></textarea>
						{#if field.help}<small>{field.help}</small>{/if}
					</label>
				{:else if field.type === 'select'}
					<label class="form-field {span}">
						<span>{field.label}{#if field.required}<b>*</b>{/if}</span>
						<select
							name={field.name}
							required={field.required}
							value={text(field.name)}
							disabled={field.name === 'hod_user_id' && mode === 'create'}
							onchange={(event) => {
								values[field.name] = event.currentTarget.value;
								if (field.name === 'college_id') void onCollegeChange();
								if (field.name === 'department_id') void onDepartmentChange();
								if (field.name === 'branch_id') void onBranchChange();
							}}
						>
							<option value="">{field.required ? 'Select…' : 'None'}</option>
							{#each sourceFor(field) as option (option.value)}
								<option value={option.value}>{option.label}{option.hint ? ` · ${option.hint}` : ''}</option>
							{/each}
						</select>
						{#if field.name === 'hod_user_id' && mode === 'create'}
							<small>Create the department first, then assign an HOD membership and return here.</small>
						{:else if field.help}
							<small>{field.help}</small>
						{/if}
					</label>
				{:else if field.type === 'date'}
					<label class="form-field {span}">
						<span>{field.label}{#if field.required}<b>*</b>{/if}</span>
						<input
							type="date"
							name={field.name}
							required={field.required}
							value={text(field.name)}
							oninput={(event) => (values[field.name] = event.currentTarget.value)}
						/>
					</label>
				{:else if field.type === 'toggle'}
					<div class="form-field {span}">
						<span>{field.label}</span>
						<div class="segmented-toggle" role="group" aria-label={field.label}>
							<label class:active={checked(field.name)}>
								<input
									type="radio"
									name={field.name}
									value="true"
									checked={checked(field.name)}
									onchange={() => (values[field.name] = true)}
								/>
								Active
							</label>
							<label class:active={!checked(field.name)}>
								<input
									type="radio"
									name={field.name}
									value="false"
									checked={!checked(field.name)}
									onchange={() => (values[field.name] = false)}
								/>
								Inactive
							</label>
						</div>
					</div>
				{:else}
					<label class="form-field {span}">
						<span>{field.label}{#if field.required}<b>*</b>{/if}</span>
						<input
							type={field.type}
							name={field.name}
							required={field.required}
							placeholder={field.placeholder ?? ''}
							min={field.min}
							max={field.max}
							step={field.step}
							maxlength={field.type === 'text' || field.type === 'email' || field.type === 'tel' ? 200 : undefined}
							value={text(field.name)}
							oninput={(event) => (values[field.name] = event.currentTarget.value)}
						/>
						{#if field.help}<small>{field.help}</small>{/if}
					</label>
				{/if}
			{/each}
		</div>
		{#if busy}<p class="form-hint">Loading dependent options…</p>{/if}
	</section>

	<footer class="form-actions">
		<a class="secondary-button" href={mode === 'create' ? entityRoute() : `${entityRoute()}/${String(record.id ?? '')}/edit`}>
			Cancel
		</a>
		<button class="primary-button" type="submit" disabled={busy}><Save size={16} />{title}</button>
	</footer>
</form>
