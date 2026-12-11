<script lang="ts">
	import { formatTimeRange, processingStatusLabel, proxyStatusTone } from '../../shared/proxy-utils';

	type Props = {
		rows: any[];
		basePath: string;
		showOriginal?: boolean;
		showProxy?: boolean;
		emptyTitle?: string;
		emptyText?: string;
	};
	let {
		rows,
		basePath,
		showOriginal = true,
		showProxy = true,
		emptyTitle = 'No proxy allocations',
		emptyText = 'Proxy allocations in your scope will appear here.'
	}: Props = $props();
</script>

{#if rows.length}
	<div class="table-wrap">
		<table class="manager-table">
			<thead>
				<tr>
					<th>Date & time</th>
					{#if showOriginal}<th>Original faculty</th>{/if}
					{#if showProxy}<th>Proxy faculty</th>{/if}
					<th>Subject</th>
					<th>Allocation</th>
					<th>Status</th>
					<th>Action</th>
				</tr>
			</thead>
			<tbody>
				{#each rows as row (row.id)}
					<tr>
						<td style="white-space:normal;min-width:150px">
							{row.proxy_date_resolved ?? row.allocation_date ?? '—'}
							<small class="cell-subtitle">{formatTimeRange(row.start_time, row.end_time)}</small>
						</td>
						{#if showOriginal}
							<td>{row.original_faculty_name}<small class="cell-subtitle">{row.department_name ?? ''}</small></td>
						{/if}
						{#if showProxy}
							<td>{row.proxy_faculty_name}<small class="cell-subtitle">{row.proxy_employee_code ?? row.department_name ?? ''}</small></td>
						{/if}
						<td>{row.subject_name ?? row.subject_label ?? '—'}<small class="cell-subtitle">{row.allocation_type ?? ''}</small></td>
						<td style="white-space:normal;min-width:180px">{row.allocation_reason ?? row.reason ?? '—'}</td>
						<td><span class="status-pill {proxyStatusTone(row.allocation_status)}">{processingStatusLabel(row.allocation_status)}</span></td>
						<td><a class="secondary-button" href={`${basePath}/${row.id}`}>Open</a></td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{:else}
	<div class="empty-state"><strong>{emptyTitle}</strong>{emptyText}</div>
{/if}
