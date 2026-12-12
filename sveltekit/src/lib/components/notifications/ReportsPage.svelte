<script lang="ts">
	let { data }: { data: any } = $props();
	const report = data.report;
	const titles: Record<string, string> = {
		summary: 'Notification summary (college-wise)',
		announcements: 'Announcements & circulars',
		acknowledgement: 'Acknowledgements (pending / completed)',
		delivery: 'Email / SMS / push delivery & provider usage',
		failed: 'Failed notifications & retry history',
		messages: 'Internal message activity'
	};
	function exportHref(format: string): string {
		return `/api/notifications/export.${format}?type=${data.type}`;
	}
</script>

<header class="page-heading">
	<div>
		<p class="eyebrow">Communication reports</p>
		<h1>Reports</h1>
		<p>Role-scoped figures from actual records. Export as PDF, Excel, CSV or print.</p>
	</div>
	<div class="head-actions">
		<a class="secondary-button" href={exportHref('pdf')} target="_blank" rel="noreferrer">PDF</a>
		<a class="secondary-button" href={exportHref('xls')}>Excel</a>
		<a class="secondary-button" href={exportHref('csv')}>CSV</a>
		<button class="secondary-button" type="button" onclick={() => window.print()}>Print</button>
	</div>
</header>

<nav class="tabs" aria-label="Report types">
	{#each data.types as t (t)}
		<a class:active={data.type === t} href="?type={t}">{titles[t] ?? t}</a>
	{/each}
</nav>

<section class="panel">
	<div class="panel-header"><div><h2>{report.title}</h2><p>{report.rows.length} rows · generated from live data</p></div></div>
	<div class="table-wrap">
		<table>
			<thead><tr>{#each report.headers as h (h)}<th>{h}</th>{/each}</tr></thead>
			<tbody>
				{#each report.rows as row, i (i)}
					<tr>{#each report.headers as h (h)}<td>{row[h] ?? ''}</td>{/each}</tr>
				{:else}
					<tr><td colspan={report.headers.length}><div class="empty-state"><strong>No rows</strong><span>No data for this report in your scope.</span></div></td></tr>
				{/each}
			</tbody>
		</table>
	</div>
</section>

<style>
	.head-actions {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
	}
	.tabs {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
		margin-bottom: 14px;
	}
	.tabs a {
		padding: 7px 12px;
		border-radius: 8px;
		background: #edf2f8;
		color: #42526a;
		font-size: 11px;
		font-weight: 700;
		text-decoration: none;
	}
	.tabs a.active {
		background: var(--navy);
		color: #fff;
	}
	@media print {
		.tabs,
		.head-actions {
			display: none;
		}
	}
</style>
