<script lang="ts">
	import {
		AlertTriangle,
		BookOpen,
		CalendarDays,
		CheckCheck,
		ClipboardList,
		Clock,
		GraduationCap,
		Users
	} from '@lucide/svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const cards = $derived([
		...(data.permissions.faculty ? [{ label: 'Department faculty', value: data.metrics.faculty, Icon: Users }] : []),
		...(data.permissions.students ? [{ label: 'Active students', value: data.metrics.students, Icon: GraduationCap }] : []),
		...(data.permissions.attendance ? [
			{ label: 'Student attendance', value: `${data.metrics.attendance.studentPercentage}%`, Icon: CheckCheck },
			{ label: 'Sessions submitted', value: `${data.metrics.attendance.submittedSessions}/${data.metrics.attendance.totalSessions}`, Icon: CalendarDays }
		] : []),
		...(data.permissions.assignments ? [
			{ label: 'Pending assignments', value: data.metrics.pendingAssignments, Icon: ClipboardList },
			{ label: 'Overdue assignments', value: data.metrics.overdueAssignments, Icon: Clock }
		] : []),
		...(data.permissions.corrections ? [{ label: 'Pending attendance corrections', value: data.metrics.pendingCorrections, Icon: CheckCheck }] : []),
		...(data.permissions.studentWarnings || data.permissions.facultyWarnings
			? [{ label: 'Active warnings', value: data.metrics.activeWarnings, Icon: AlertTriangle }]
			: []),
		...(data.permissions.lessonPlans ? [{ label: 'Pending lesson plans', value: data.metrics.pendingLessonPlans, Icon: BookOpen }] : []),
		...(data.permissions.leave ? [{ label: 'Faculty leave requests', value: data.metrics.pendingLeave, Icon: CalendarDays }] : [])
	]);

	function formatDate(value: string) {
		return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(value));
	}
</script>

<svelte:head>
	<title>Department dashboard | SVIT CAMPUS360</title>
	<meta name="description" content="Department-scoped academic and operational overview." />
</svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">DEPARTMENT OVERVIEW</p>
		<h1>{data.department.department_name}</h1>
		<p>Authorized department activity and current operational status.</p>
	</div>
	<div class="date-pill"><CalendarDays size={15} />{data.dateLabel}</div>
</section>

<section class="stats-grid" aria-label="Department metrics">
	{#each cards as card (card.label)}
		<article class="stat-card">
			<div class="stat-top"><span class="stat-icon"><card.Icon size={18} /></span><span class="stat-caption">Live data</span></div>
			<p class="stat-value">{card.value ?? 0}</p>
			<p class="stat-label">{card.label}</p>
		</article>
	{/each}
</section>

{#if data.permissions.attendance}
	<section class="panel">
		<header class="panel-header"><div><h2>Faculty attendance today</h2><p>Recorded attendance for {data.dateLabel}</p></div></header>
		<div class="quick-links">
			<div class="quick-link"><strong>{data.metrics.attendance.facultyPresent}</strong><small>Present</small></div>
			<div class="quick-link"><strong>{data.metrics.attendance.facultyAbsent}</strong><small>Absent</small></div>
			<div class="quick-link"><strong>{data.metrics.attendance.facultyOnLeave}</strong><small>On leave</small></div>
		</div>
	</section>
{/if}

<div class="content-grid">
	{#if data.permissions.proxy}
		<section class="panel">
			<header class="panel-header"><div><h2>Upcoming proxy lectures</h2><p>Open proxy requirements in this department</p></div><a class="panel-action" href="/hod/proxy">Manage proxy</a></header>
			{#if data.metrics.activeProxy.length}
				<div class="table-wrap"><table><thead><tr><th>Date</th><th>Time</th><th>Status</th><th>Details</th></tr></thead><tbody>
					{#each data.metrics.activeProxy as proxy (proxy.id)}
						<tr><td>{formatDate(proxy.proxy_date)}</td><td>{proxy.start_time.slice(0, 5)}–{proxy.end_time.slice(0, 5)}</td><td>{proxy.requirement_status}</td><td>{proxy.reason_details || '—'}</td></tr>
					{/each}
				</tbody></table></div>
			{:else}<div class="panel-body"><p>No upcoming proxy requirements.</p></div>{/if}
		</section>
	{/if}

	{#if data.permissions.calendar}
		<section class="panel">
			<header class="panel-header"><div><h2>Academic calendar</h2><p>Upcoming published department events</p></div><a class="panel-action" href="/hod/academic-calendar">Open calendar</a></header>
			{#if data.metrics.calendar.length}
				<div class="panel-body"><ul>
					{#each data.metrics.calendar as item (item.id)}
						<li><strong>{item.event_title}</strong><span>{formatDate(item.start_date)}{item.end_date !== item.start_date ? ` – ${formatDate(item.end_date)}` : ''}</span></li>
					{/each}
				</ul></div>
			{:else}<div class="panel-body"><p>No upcoming published events.</p></div>{/if}
		</section>
	{/if}
</div>
