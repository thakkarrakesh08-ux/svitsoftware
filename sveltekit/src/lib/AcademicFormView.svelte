<script lang="ts">
	import { ArrowLeft, ShieldCheck } from '@lucide/svelte';
	import AcademicForm from './AcademicForm.svelte';
	import { ACADEMIC_ENTITY_META, type AcademicEntity } from '#lib/academic';
	import type { FormOptions } from '#lib/server/academic-management';

	type FormFailure = { error?: string; values?: Record<string, string | boolean> } | null;

	let {
		data,
		form
	}: {
		data: {
			entity: AcademicEntity;
			mode: 'create' | 'edit';
			record: Record<string, unknown>;
			values: Record<string, string | boolean>;
			options: FormOptions;
			university: { name: string };
			success?: string | null;
		};
		form?: unknown;
	} = $props();

	const failure = $derived((form as FormFailure) ?? null);
	const meta = $derived(ACADEMIC_ENTITY_META[data.entity]);
	const values = $derived(failure?.values ?? data.values);
	const successMessage = $derived(data.success ?? undefined);
</script>

<svelte:head><title>{data.mode === 'create' ? `Add ${meta.singular.toLowerCase()}` : `Edit ${meta.singular.toLowerCase()}`} | SVIT CAMPUS360</title></svelte:head>

<div class="page-heading">
	<div>
		<p class="eyebrow">{data.mode === 'create' ? 'NEW RECORD' : 'EDIT RECORD'}</p>
		<h1>{data.mode === 'create' ? `Add ${meta.singular.toLowerCase()}` : `Edit ${meta.singular.toLowerCase()}`}</h1>
		<p>{meta.description} Scoped to {data.university.name}.</p>
	</div>
	<a class="secondary-button" href={meta.route}><ArrowLeft size={15} /> Back to {meta.title.toLowerCase()}</a>
</div>

<div class="form-layout">
	<div class="panel security-panel">
		<span class="form-section-icon"><ShieldCheck size={18} /></span>
		<div>
			<strong>Tenant-isolated record</strong>
			<p>This record is validated against the selected university, college and parent hierarchy. Inactive parents and cross-college references are rejected.</p>
		</div>
	</div>
	<AcademicForm
		entity={data.entity}
		mode={data.mode}
		record={data.record}
		initialValues={values}
		options={data.options}
		errorMessage={failure?.error}
		successMessage={successMessage}
	/>
</div>
