<script lang="ts">
	import {
		ArrowUpRight,
		Bell,
		BookOpen,
		Building2,
		CalendarDays,
		GitBranch,
		GraduationCap,
		Landmark,
		Layers3,
		Users
	} from '@lucide/svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const cards = $derived([
		{ label: 'Total Colleges', value: data.summary.total_colleges, Icon: Building2, tone: '' },
		{ label: 'Departments', value: data.summary.total_departments, Icon: Landmark, tone: 'purple' },
		{ label: 'Programmes', value: data.summary.total_programmes, Icon: GraduationCap, tone: '' },
		{ label: 'Branches', value: data.summary.total_branches, Icon: GitBranch, tone: 'green' },
		{ label: 'Semesters', value: data.summary.total_semesters, Icon: Layers3, tone: 'purple' },
		{ label: 'Divisions', value: data.summary.total_divisions, Icon: CalendarDays, tone: 'green' },
		{ label: 'Subjects', value: data.summary.total_subjects, Icon: BookOpen, tone: '' },
		{ label: 'Total Faculty', value: data.summary.total_faculty, Icon: Users, tone: 'green' },
		{ label: 'Total Students', value: data.summary.total_students, Icon: GraduationCap, tone: 'purple' },
		{ label: 'Active Colleges', value: data.summary.active_colleges, Icon: Building2, tone: 'green' },
		{ label: 'Inactive Colleges', value: data.summary.inactive_colleges, Icon: Building2, tone: 'red' }
	]);

	function formatDate(value: string) {
		return new Intl.DateTimeFormat('en', {
			month: 'short',
			day: 'numeric',
			year: 'numeric',
			timeZone: 'UTC'
		}).format(new Date(value));
	}
</script>

<svelte:head>
	<title>Dashboard | SVIT CAMPUS360</title>
	<meta name="description" content="Live university overview and college management." />
</svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">OVERVIEW</p>
		<h1>University dashboard</h1>
		<p>Your university’s live institutional overview.</p>
	</div>
	<div class="date-pill"><CalendarDays size={15} />{data.dateLabel}</div>
</section>

<section class="stats-grid" aria-label="University totals">
	{#each cards as card (card.label)}
		<article class="stat-card">
			<div class="stat-top">
				<span class="stat-icon {card.tone}"><card.Icon size={18} /></span>
				<span class="stat-caption">Live total</span>
			</div>
			<p class="stat-value">{card.value.toLocaleString()}</p>
			<p class="stat-label">{card.label}</p>
		</article>
	{/each}
</section>

<section class="panel">
	<header class="panel-header">
		<div><h2>Academic structure</h2><p>Build and manage your dynamic college hierarchy</p></div>
		<a class="panel-action" href="/admin/academic-structure">Open structure explorer <ArrowUpRight size={14} /></a>
	</header>
	<div class="panel-body">
		<div class="quick-links">
			<a class="quick-link" href="/admin/departments"><span><Landmark size={17} /></span><strong>Departments</strong><small>{data.summary.total_departments.toLocaleString()} records</small></a>
			<a class="quick-link" href="/admin/programmes"><span><GraduationCap size={17} /></span><strong>Programmes</strong><small>{data.summary.total_programmes.toLocaleString()} records</small></a>
			<a class="quick-link" href="/admin/branches"><span><GitBranch size={17} /></span><strong>Branches</strong><small>{data.summary.total_branches.toLocaleString()} records</small></a>
			<a class="quick-link" href="/admin/semesters"><span><Layers3 size={17} /></span><strong>Semesters</strong><small>{data.summary.total_semesters.toLocaleString()} records</small></a>
			<a class="quick-link" href="/admin/divisions"><span><CalendarDays size={17} /></span><strong>Divisions</strong><small>{data.summary.total_divisions.toLocaleString()} records</small></a>
			<a class="quick-link" href="/admin/subjects"><span><BookOpen size={17} /></span><strong>Subjects</strong><small>{data.summary.total_subjects.toLocaleString()} records</small></a>
		</div>
	</div>
</section>

<div class="content-grid">
	<section class="panel">
		<header class="panel-header">
			<div><h2>College overview</h2><p>Live status and institution totals</p></div>
			<a class="panel-action" href="/admin/colleges">Manage colleges <ArrowUpRight size={14} /></a>
		</header>
		{#if data.summary.colleges.length}
			<div class="table-wrap">
				<table>
					<thead>
						<tr>
							<th>College</th>
							<th>Status</th>
							<th>Departments</th>
							<th>Programmes</th>
							<th>Faculty</th>
							<th>Students</th>
						</tr>
					</thead>
					<tbody>
						{#each data.summary.colleges as college (college.id)}
							<tr>
								<td>
									<div class="college-name">
										<span class="college-symbol"><Building2 size={16} /></span>
										<span><strong>{college.college_name}</strong><small>{college.college_code}</small></span>
									</div>
								</td>
								<td><span class:active={college.is_active} class:inactive={!college.is_active} class="status-pill">{college.is_active ? 'Active' : 'Inactive'}</span></td>
								<td class="table-count">{college.department_count.toLocaleString()}</td>
								<td class="table-count">{college.programme_count.toLocaleString()}</td>
								<td class="table-count">{college.faculty_count.toLocaleString()}</td>
								<td class="table-count">{college.student_count.toLocaleString()}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{:else}
			<div class="empty-state"><strong>No colleges yet</strong>Add a college to start building your university structure.</div>
		{/if}
	</section>

	<div class="right-column">
		<section class="panel">
			<header class="panel-header">
				<div><h2>University profile</h2><p>Current tenant workspace</p></div>
				<a class="panel-action" href="/university" aria-label="View university profile"><ArrowUpRight size={15} /></a>
			</header>
			<div class="panel-body">
				<div class="summary-highlight">
					<span class="college-symbol"><Landmark size={21} /></span>
					<span><strong>{data.university.name}</strong><small>University account</small></span>
				</div>
				<div class="university-summary">
					<div class="summary-row"><span>University code</span><strong>{data.university.code}</strong></div>
					<div class="summary-row"><span>Account status</span><span class:active={data.university.is_active} class:inactive={!data.university.is_active} class="status-pill">{data.university.is_active ? 'Active' : 'Inactive'}</span></div>
				</div>
			</div>
		</section>

		<section class="panel">
			<header class="panel-header">
				<div><h2>Recently added colleges</h2><p>Latest colleges in this university</p></div>
				<a class="panel-action" href="/admin/colleges">View all <ArrowUpRight size={14} /></a>
			</header>
			<div class="panel-body">
				{#if data.recentlyAddedColleges.length}
					<div class="recent-colleges">
						{#each data.recentlyAddedColleges as college (college.id)}
							<a class="recent-college" href={`/admin/colleges/${college.id}`}>
								<span class="college-symbol"><Building2 size={16} /></span>
								<span><strong>{college.college_name}</strong><small>{college.college_code}{college.city ? ` · ${college.city}` : ''}</small></span>
								<span class:active={college.is_active} class:inactive={!college.is_active} class="status-pill">{college.is_active ? 'Active' : 'Inactive'}</span>
							</a>
						{/each}
					</div>
				{:else}
					<div class="empty-state"><strong>No colleges added</strong>New college records will appear here.</div>
				{/if}
			</div>
		</section>

		<section class="panel">
			<header class="panel-header">
				<div><h2>Notifications</h2><p>Latest university updates</p></div>
				<span class="notification-icon"><Bell size={16} /></span>
			</header>
			<div class="panel-body">
				{#if data.summary.notifications.length}
					<div class="notification-list">
						{#each data.summary.notifications as notification (notification.id)}
							<article class="notification-item">
								<span class="notification-icon"><Bell size={14} /></span>
								<div>
									<strong>{notification.title}</strong>
									<p>{notification.message}</p>
									<time datetime={notification.created_at}>{formatDate(notification.created_at)}</time>
								</div>
							</article>
						{/each}
					</div>
				{:else}
					<div class="empty-state"><strong>You’re all caught up</strong>No notifications are available for this university.</div>
				{/if}
			</div>
		</section>
	</div>
</div>
