<script lang="ts">
	import { ArrowLeft, CheckCircle2, Download, FileSpreadsheet, Upload, XCircle } from '@lucide/svelte';
	import type { ImportPreview } from '#lib/server/academic-import';
	import { ACADEMIC_ENTITY_META, type AcademicEntity } from '#lib/academic';
	import type { PageProps } from './$types';

	type ImportFailure = {
		error?: string | null;
		preview?: ImportPreview | null;
		csvText?: string;
		entity?: AcademicEntity | null;
	} | null;

	let { data, form }: PageProps = $props();
	const failure = $derived((form as ImportFailure) ?? null);
	const preview = $derived(failure?.preview ?? null);
	const csvText = $derived(failure?.csvText ?? '');
	const activeEntity = $derived((failure?.entity ?? data.entity) as AcademicEntity);

	let selectedEntity = $state<AcademicEntity>(initialEntity());
	const templateHref = $derived(`/admin/academic-structure/import/template?entity=${selectedEntity}`);
	const definition = $derived(data.definitions[selectedEntity]);

	function initialEntity() {
		return data.entity;
	}

	function downloadErrors() {
		if (!preview) return;
		const lines = [['line', 'errors', ...preview.headers].map(csvEscape).join(',')];
		for (const row of preview.rows) {
			if (!row.errors.length) continue;
			lines.push(
				[String(row.line), row.errors.join('; '), ...preview.headers.map((header) => row.values[header] ?? '')]
					.map(csvEscape)
					.join(',')
			);
		}
		const blob = new Blob([lines.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
		const url = URL.createObjectURL(blob);
		const link = document.createElement('a');
		link.href = url;
		link.download = `${activeEntity}-import-errors.csv`;
		link.click();
		URL.revokeObjectURL(url);
	}

	function csvEscape(value: string) {
		return `"${value.replaceAll('"', '""')}"`;
	}
</script>

<svelte:head><title>Bulk import | SVIT CAMPUS360</title></svelte:head>

<div class="page-heading">
	<div>
		<p class="eyebrow">BULK IMPORT</p>
		<h1>Import academic data</h1>
		<p>Upload a CSV export from Excel or Google Sheets. Every row is validated before the all-or-nothing import runs.</p>
	</div>
	<a class="secondary-button" href="/admin/academic-structure"><ArrowLeft size={15} /> Back to structure</a>
</div>

{#if failure?.error}
	<div class="alert error-banner" role="alert">{failure.error}</div>
{/if}

<section class="panel">
	<header class="panel-header">
		<div><h2>1. Choose data and file</h2><p>Download the template, fill it in, then upload or paste CSV text.</p></div>
		<a class="panel-action" href={templateHref}><Download size={14} /> Download template</a>
	</header>
	<form class="import-form" method="POST" action="?/preview" enctype="multipart/form-data">
		<div class="fields-grid">
			<label class="form-field">
				<span>Data type</span>
				<select name="entity" value={selectedEntity} onchange={(event) => (selectedEntity = event.currentTarget.value as AcademicEntity)}>
					{#each data.entities as option (option.value)}
						<option value={option.value}>{option.label}</option>
					{/each}
				</select>
			</label>
			<label class="form-field">
				<span>CSV file</span>
				<input type="file" name="file" accept=".csv,.txt,text/csv" />
				<small>CSV UTF-8, maximum 2 MB and 2,000 rows. Save Excel workbooks as CSV UTF-8.</small>
			</label>
			<label class="form-field span-three">
				<span>Or paste CSV content</span>
				<textarea name="csv_text" rows="6" placeholder="college_code,department_code,department_name,…"></textarea>
			</label>
		</div>
		<footer class="form-actions">
			<button class="primary-button" type="submit"><FileSpreadsheet size={16} /> Preview import</button>
		</footer>
	</form>
</section>

<section class="panel">
	<header class="panel-header">
		<div><h2>Template columns</h2><p>{ACADEMIC_ENTITY_META[selectedEntity].title} import format</p></div>
	</header>
	<div class="panel-body">
		<div class="chip-row">
			{#each definition.columns as column (column)}<code>{column}</code>{/each}
		</div>
		<p class="form-hint">Boolean cells accept true/false, yes/no, 1/0 or active/inactive. Codes are matched case-insensitively within the selected university.</p>
	</div>
</section>

{#if preview}
	<section class="panel">
		<header class="panel-header">
			<div>
				<h2>2. Review preview</h2>
				<p>{preview.totalCount} row(s): {preview.validCount} ready, {preview.errorCount} with errors</p>
			</div>
			{#if preview.errorCount}
				<button class="secondary-button" type="button" onclick={downloadErrors}><Download size={15} /> Download error report</button>
			{/if}
		</header>
		<div class="panel-body">
			<div class="import-summary">
				<span class="import-stat ready"><CheckCircle2 size={16} /> {preview.validCount} ready</span>
				<span class="import-stat blocked"><XCircle size={16} /> {preview.errorCount} blocked</span>
			</div>
		</div>
		<div class="table-wrap">
			<table class="manager-table import-table">
				<thead>
					<tr>
						<th>Line</th>
						<th>Status</th>
						{#each preview.headers as header (header)}<th>{header}</th>{/each}
					</tr>
				</thead>
				<tbody>
					{#each preview.rows as row (row.line)}
						<tr class:row-invalid={row.errors.length}>
							<td>{row.line}</td>
							<td>
								{#if row.errors.length}
									<span class="status-pill inactive">Error</span>
								{:else}
									<span class="status-pill active">Ready</span>
								{/if}
							</td>
							{#each preview.headers as header (header)}
								<td>{row.values[header] ?? ''}</td>
							{/each}
						</tr>
						{#if row.errors.length}
							<tr class="row-error-detail">
								<td></td>
								<td colspan={preview.headers.length + 1}>
									<ul>{#each row.errors as message (message)}<li>{message}</li>{/each}</ul>
								</td>
							</tr>
						{/if}
					{/each}
				</tbody>
			</table>
		</div>
		<footer class="form-actions">
			<form method="POST" action="?/confirm">
				<input type="hidden" name="entity" value={activeEntity} />
				<textarea name="csv_text" hidden>{csvText}</textarea>
				<button class="primary-button" type="submit" disabled={preview.errorCount > 0 || preview.validCount === 0}>
					<Upload size={16} /> Import {preview.validCount} row(s)
				</button>
			</form>
		</footer>
	</section>
{/if}
