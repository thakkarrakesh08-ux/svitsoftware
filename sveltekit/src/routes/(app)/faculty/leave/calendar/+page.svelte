<script lang="ts">
	import { ArrowLeft, ChevronLeft, ChevronRight } from '@lucide/svelte';
	import LeaveCalendar from '../../../../../lib/components/leave/LeaveCalendar.svelte';
	import { buildMonthGrid } from '../../../../../lib/shared/leave-utils';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
	const grid = $derived(buildMonthGrid(data.year, data.month));
	const byDate = $derived.by(() => {
		const map: Record<string, any[]> = {};
		for (const app of data.applications) {
			const start = new Date(`${app.from_date}T00:00:00Z`);
			const end = new Date(`${app.to_date}T00:00:00Z`);
			for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
				const iso = d.toISOString().slice(0, 10);
				(map[iso] ??= []).push(app);
			}
		}
		return map;
	});
	function monthHref(delta: number): string {
		const d = new Date(Date.UTC(data.year, data.month - 1 + delta, 1));
		const m = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
		const qs = new URLSearchParams({ month: m });
		if (data.filters.department) qs.set('department', data.filters.department);
		if (data.filters.college) qs.set('college', data.filters.college);
		return `/faculty/leave/calendar?${qs.toString()}`;
	}
</script>

<svelte:head><title>Leave calendar | SVIT CAMPUS360</title><meta name="description" content="Monthly leave calendar with holidays and tentative pending leave." /></svelte:head>

<a class="back-link" href="/faculty/leave"><ArrowLeft size={15} /> My leave dashboard</a>

<section class="page-heading">
	<div>
		<p class="eyebrow">CALENDAR</p>
		<h1>Leave calendar</h1>
		<p>Approved leave is official absence; pending leave is shown tentatively for your scope. Holidays are marked.</p>
	</div>
	<div class="heading-actions no-print">
		<a class="secondary-button" href={monthHref(-1)}><ChevronLeft size={14} /> Prev</a>
		<a class="secondary-button" href="/faculty/leave/calendar">This month</a>
		<a class="secondary-button" href={monthHref(1)}>Next <ChevronRight size={14} /></a>
	</div>
</section>

<LeaveCalendar {grid} {byDate} holidaysByDate={data.holidaysByDate} monthLabel={data.monthLabel} showFaculty={data.role === 'principal' || data.role === 'hod'} />
