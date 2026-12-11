<script lang="ts">
	import type { MonthCell } from '../../shared/leave-utils';

	type Props = {
		grid: MonthCell[][];
		byDate: Record<string, any[]>;
		holidaysByDate?: Record<string, string>;
		monthLabel: string;
		showFaculty?: boolean;
	};
	let { grid, byDate, holidaysByDate = {}, monthLabel, showFaculty = true }: Props = $props();
	const weekdayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
</script>

<section class="panel">
	<header class="panel-header"><div><h2>{monthLabel}</h2><p>Approved leave is official absence; pending leave is tentative. Holidays are marked.</p></div></header>
	<div class="panel-body">
		<div style="display:grid;grid-template-columns:repeat(7,1fr);gap:6px">
			{#each [1, 2, 3, 4, 5, 6, 0] as wd}
				<div style="font-weight:700;font-size:12px;text-align:center;padding:4px 0">{weekdayNames[wd]}</div>
			{/each}
			{#each grid.flat() as cell (cell.date)}
				{@const apps = byDate[cell.date] ?? []}
				{@const holiday = holidaysByDate[cell.date]}
				<div
					style="border:1px solid var(--border, #d8dee9);border-radius:8px;min-height:74px;padding:6px;opacity:{cell.inMonth ? 1 : 0.45};background:{holiday ? '#fdf2f2' : 'transparent'}"
					title={apps.map((a) => `${a.faculty_name ?? ''} (${a.leave_application_number}) — ${a.status}`).join('\n')}
				>
					<strong style="font-size:12px">{cell.date.slice(8)}</strong>
					{#if holiday}<div style="font-size:11px;color:#b3261e">{holiday}</div>{/if}
					{#each apps.slice(0, 3) as app}
						<div style="font-size:11px;margin-top:2px">
							{#if app.status === 'pending' || app.status === 'clarification_requested'}
								<span style="color:#9a6b00">{showFaculty ? app.faculty_name : 'Pending'} ({app.leave_code ?? ''})?</span>
							{:else}
								<span>{showFaculty ? app.faculty_name : app.leave_code ?? 'Leave'}</span>
							{/if}
						</div>
					{/each}
					{#if apps.length > 3}<div style="font-size:11px">+{apps.length - 3} more</div>{/if}
				</div>
			{/each}
		</div>
	</div>
</section>
