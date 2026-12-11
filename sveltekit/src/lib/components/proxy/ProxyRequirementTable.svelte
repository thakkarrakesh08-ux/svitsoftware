<script lang="ts">
	import { formatTimeRange, processingStatusLabel, proxyStatusTone } from '../../shared/proxy-utils';

	type Props = {
		rows: any[];
		basePath: string;
		emptyTitle?: string;
		emptyText?: string;
	};
	let {
		rows,
		basePath,
		emptyTitle = 'No proxy requirements',
		emptyText = 'Requirements generated from approved leave will appear here.'
	}: Props = $props();
</script>

{#if rows.length}
	<div class="table-wrap">
		<table class="manager-table">
			<thead>
				<tr>
					<th>Requirement</th>
					<th>Date & time</th>
					<th>Original faculty</th>
					<th>Subject</th>
					<th>Reason</th>
					<th>Status</th>
					<th>Action</th>
				</tr>
			</thead>
			<tbody>
				{#each rows as row (row.id)}
					<tr>
						<td style="white-space:normal;min-width:170px">
							<a class="text-link" style="margin:0" href={`${basePath}/${row.id}`}>
								<strong>{row.requirement_number}</strong>
							</a>
							<small class="cell-subtitle">{row.department_name ?? ''}</small>
						</td>
						<td>{row.proxy_date}<small class="cell-subtitle">{formatTimeRange(row.start_time, row.end_time)}</small></td>
						<td>{row.original_faculty_name}</td>
						<td>{row.subject_name ?? '—'}</td>
						<td style="white-space:normal;min-width:180px">{row.reason_name ?? 'Proxy required'}<small class="cell-subtitle">{row.reason_details ?? ''}</small></td>
						<td><span class="status-pill {proxyStatusTone(row.requirement_status)}">{processingStatusLabel(row.requirement_status)}</span></td>
						<td><a class="secondary-button" href={`${basePath}/${row.id}`}>Open</a></td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{:else}
	<div class="empty-state"><strong>{emptyTitle}</strong>{emptyText}</div>
{/if}
