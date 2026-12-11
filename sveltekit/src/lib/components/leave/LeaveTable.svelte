<script lang="ts">
	import { leaveStatusLabel, leaveStatusTone } from '../../shared/leave-utils';

	type Props = {
		rows: any[];
		basePath: string;
		showFaculty?: boolean;
		emptyTitle?: string;
		emptyText?: string;
	};
	let { rows, basePath, showFaculty = true, emptyTitle = 'No leave applications', emptyText = 'Applications in your scope will appear here.' }: Props = $props();

	function sessionLabel(s: string): string {
		if (s === 'first_half') return 'First half';
		if (s === 'second_half') return 'Second half';
		return 'Full day';
	}
</script>

{#if rows.length}
	<div class="table-wrap">
		<table class="manager-table">
			<thead>
				<tr>
					<th>Application</th>
					{#if showFaculty}<th>Faculty</th>{/if}
					<th>Department</th>
					<th>Dates</th>
					<th>Leave units</th>
					<th>Status</th>
					<th>Action</th>
				</tr>
			</thead>
			<tbody>
				{#each rows as row (row.id)}
					<tr>
						<td style="white-space:normal;min-width:190px">
							<a class="text-link" style="margin:0" href={`${basePath}/${row.id}`}>
								<strong>{row.leave_application_number}</strong>
							</a>
							<small class="cell-subtitle">{row.leave_code} · {row.leave_type_name}{row.is_emergency ? ' · Emergency' : ''}</small>
						</td>
						{#if showFaculty}
							<td>{row.faculty_name}<small class="cell-subtitle">{row.employee_code ?? ''}</small></td>
						{/if}
						<td>{row.department_name ?? '—'}</td>
						<td>
							{row.from_date} to {row.to_date}<small class="cell-subtitle">{sessionLabel(row.start_session)} to {sessionLabel(row.end_session)}</small>
						</td>
						<td>{row.total_leave_days} day(s)<small class="cell-subtitle">{row.total_calendar_days} calendar day(s)</small></td>
						<td><span class="status-pill {leaveStatusTone(row.status)}">{leaveStatusLabel(row.status)}</span></td>
						<td><a class="secondary-button" href={`${basePath}/${row.id}`}>Open</a></td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{:else}
	<div class="empty-state"><strong>{emptyTitle}</strong>{emptyText}</div>
{/if}
