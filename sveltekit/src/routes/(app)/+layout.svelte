<script lang="ts">
import {
	Activity,
	AlertTriangle,
	BarChart3,
	BookOpen,
	Building2,
	CalendarDays,
	CheckCheck,
	ChevronDown,
	ClipboardList,
	Clock,
	FileText,
	GitBranch,
	GraduationCap,
	History,
	LayoutDashboard,
	Layers3,
	LogOut,
	Mail,
	Settings,
	ShieldCheck,
	Shuffle,
	Star,
	Users,
	UserRound
} from '@lucide/svelte';
	import { page } from '$app/state';
	import NotificationBell from '../../lib/components/notifications/NotificationBell.svelte';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();
	let role = $derived(data.role);
	let mobileNavOpen = $state(false);
	let currentPath = $derived(page.url.pathname);
	const workspaceOptions = $derived.by(() => {
		const byUniversity = new Map<string, (typeof data.roleAssignments)[number]>();
		for (const assignment of data.roleAssignments) {
			if (assignment.role !== 'university_admin' || !assignment.universityName) continue;
			const existing = byUniversity.get(assignment.universityId);
			if (!existing || assignment.id === data.selectedRoleId) {
				byUniversity.set(assignment.universityId, assignment);
			}
		}
		return [...byUniversity.values()];
	});

	const primaryNavigation = $derived([
		{ label: 'Dashboard', href: role === 'hod' ? '/hod/dashboard' : '/dashboard', Icon: LayoutDashboard, available: true },
		{ label: 'University', href: '/university', Icon: Building2, available: role === 'university_admin' },
		{ label: 'Colleges', href: '/admin/colleges', Icon: GraduationCap, available: true },
		{ label: 'Academic Structure', href: '/admin/academic-structure', Icon: CalendarDays, available: true },
		{ label: 'Departments', href: '/admin/departments', Icon: GitBranch, available: true },
		{ label: 'Programmes', href: '/admin/programmes', Icon: GraduationCap, available: true },
		{ label: 'Branches', href: '/admin/branches', Icon: Layers3, available: true },
		{ label: 'Semesters', href: '/admin/semesters', Icon: CalendarDays, available: true },
		{ label: 'Divisions', href: '/admin/divisions', Icon: Layers3, available: true },
		{ label: 'Subjects', href: '/admin/subjects', Icon: BookOpen, available: true },
		{ label: 'Subject Mapping', href: '/admin/subject-mapping', Icon: ClipboardList, available: true },
		{ label: 'Academic Reports', href: '/admin/reports/academic-structure', Icon: BarChart3, available: true }
	]);
	const operationsNavigation = [
		{ label: 'Users & Roles', href: '/admin/users', Icon: Users },
		{ label: 'Students', href: '/admin/students', Icon: UserRound },
		{ label: 'Faculty', href: '/admin/faculty', Icon: Users },
		{ label: 'Attendance', href: '/admin/attendance', Icon: CheckCheck },
		{ label: 'Warnings', href: '/admin/warnings', Icon: AlertTriangle },
		{ label: 'Assignments', href: '/admin/assignments', Icon: ClipboardList },
		{ label: 'Work Reports', href: '/admin/assignments/reports', Icon: BarChart3 },
		{ label: 'Assignment Settings', href: '/admin/assignments/settings', Icon: Settings },
		{ label: 'Faculty Leave', href: '/admin/leave', Icon: Activity },
		{ label: 'Proxy', href: '/admin/proxy', Icon: Shuffle },
		{ label: 'Settings', href: '/settings', Icon: Settings }
	];

	function initials(name: string) {
		return name
			.split(/\s+/)
			.filter(Boolean)
			.slice(0, 2)
			.map((part) => part[0]?.toUpperCase())
			.join('');
	}
</script>

<svelte:head><title>{data.university.name} | SVIT CAMPUS360</title></svelte:head>

<div class="app-shell">
	{#if mobileNavOpen}
		<button class="nav-scrim" aria-label="Close navigation" onclick={() => (mobileNavOpen = false)}></button>
	{/if}

	<aside class:mobile-open={mobileNavOpen} class="sidebar">
		<a class="brand" href="/dashboard" aria-label="SVIT CAMPUS360 dashboard">
			<span class="brand-mark small"><Building2 size={20} /></span>
			<span><strong>SVIT CAMPUS360</strong><small>UNIVERSITY ERP</small></span>
		</a>

		<div class="tenant-chip">
			<span class="tenant-icon"><Building2 size={17} /></span>
			<span class="tenant-copy"><small>WORKSPACE</small><strong>{data.university.name}</strong></span>
			{#if workspaceOptions.length > 1}
				<ChevronDown size={15} />
			{/if}
		</div>

		{#if workspaceOptions.length > 1}
			<form class="workspace-switch" action="/auth/select-university" method="POST">
				<label for="role-assignment">University workspace</label>
				<select
					id="role-assignment"
					name="roleAssignmentId"
					value={workspaceOptions.some((a) => a.id === data.selectedRoleId)
						? data.selectedRoleId
						: (workspaceOptions.find((a) => a.universityId === data.university.id)?.id ?? data.selectedRoleId)}
					onchange={(event) => event.currentTarget.form?.requestSubmit()}
				>
					{#each workspaceOptions as assignment (assignment.id)}
						<option value={assignment.id}>{assignment.universityName}</option>
					{/each}
				</select>
			</form>
		{/if}

		<div class="nav-label">WORKSPACE</div>
		<nav aria-label="Main navigation">
			{#each primaryNavigation as item (item.href)}
				{#if item.available}
					<a
						class:active={currentPath === item.href || (item.href !== '/dashboard' && currentPath.startsWith(item.href + '/'))}
						href={item.href}
						onclick={() => (mobileNavOpen = false)}
					>
						<item.Icon size={18} strokeWidth={1.8} />
						<span>{item.label}</span>
					</a>
				{/if}
			{/each}
		</nav>

		<div class="nav-label future-label">OPERATIONS</div>
		<nav aria-label="Operations modules">
			{#each operationsNavigation as item (item.href)}
				<a
					class:active={currentPath === item.href || currentPath.startsWith(item.href + '/')}
					href={item.href}
					onclick={() => (mobileNavOpen = false)}
				>
					<item.Icon size={18} strokeWidth={1.8} />
					<span>{item.label}</span>
				</a>
			{/each}
		</nav>

		{#if role === 'hod' || role === 'principal'}
			<div class="nav-label">WARNINGS</div>
			<nav aria-label="Warning management">
				<a
					class:active={currentPath === '/hod/warnings' || currentPath.startsWith('/hod/warnings/') || currentPath === '/principal/warnings' || currentPath.startsWith('/principal/warnings/')}
					href={role === 'hod' ? '/hod/warnings' : '/principal/warnings'}
					onclick={() => (mobileNavOpen = false)}
				>
					<AlertTriangle size={18} strokeWidth={1.8} />
					<span>Warnings</span>
				</a>
			</nav>
			<div class="nav-label">ASSIGNMENTS</div>
			<nav aria-label="Assignment management">
				<a
					class:active={currentPath.startsWith(role === 'hod' ? '/hod/assignments' : '/principal/assignments')}
					href={role === 'hod' ? '/hod/assignments' : '/principal/assignments'}
					onclick={() => (mobileNavOpen = false)}
				>
					<ClipboardList size={18} strokeWidth={1.8} />
					<span>Assignments</span>
				</a>
				<a
					class:active={currentPath.startsWith((role === 'hod' ? '/hod' : '/principal') + '/assignments/monitor')}
					href={`${role === 'hod' ? '/hod' : '/principal'}/assignments/monitor`}
					onclick={() => (mobileNavOpen = false)}
				>
					<BarChart3 size={18} strokeWidth={1.8} />
					<span>Monitor</span>
				</a>
				{#if role === 'hod'}
					<a class:active={currentPath.startsWith('/hod/assignments/review')} href="/hod/assignments/review" onclick={() => (mobileNavOpen = false)}>
						<Star size={18} strokeWidth={1.8} /><span>Review queue</span>
					</a>
					<a class:active={currentPath.startsWith('/hod/assignments/overdue')} href="/hod/assignments/overdue" onclick={() => (mobileNavOpen = false)}>
						<Clock size={18} strokeWidth={1.8} /><span>Overdue</span>
					</a>
					<a class:active={currentPath.startsWith('/hod/assignments/history')} href="/hod/assignments/history" onclick={() => (mobileNavOpen = false)}>
						<History size={18} strokeWidth={1.8} /><span>History</span>
					</a>
				{/if}
				<a
					class:active={currentPath.startsWith((role === 'hod' ? '/hod' : '/principal') + '/assignments/settings')}
					href={`${role === 'hod' ? '/hod' : '/principal'}/assignments/settings`}
					onclick={() => (mobileNavOpen = false)}
				>
					<Settings size={18} strokeWidth={1.8} />
					<span>Assignment settings</span>
				</a>
			</nav>
			<div class="nav-label">LEAVE</div>
			<nav aria-label="Leave management">
				<a
					class:active={currentPath.startsWith(role === 'hod' ? '/hod/leave' : '/principal/leave')}
					href={role === 'hod' ? '/hod/leave' : '/principal/leave'}
					onclick={() => (mobileNavOpen = false)}
				>
					<CalendarDays size={18} strokeWidth={1.8} />
					<span>Leave</span>
				</a>
				{#if role === 'hod'}
					<a class:active={currentPath.startsWith('/hod/leave/pending')} href="/hod/leave/pending" onclick={() => (mobileNavOpen = false)}>
						<Star size={18} strokeWidth={1.8} /><span>Approval queue</span>
					</a>
					<a class:active={currentPath.startsWith('/hod/leave/department-availability')} href="/hod/leave/department-availability" onclick={() => (mobileNavOpen = false)}>
						<Users size={18} strokeWidth={1.8} /><span>Availability</span>
					</a>
				{:else}
					<a class:active={currentPath.startsWith('/principal/leave/holidays')} href="/principal/leave/holidays" onclick={() => (mobileNavOpen = false)}>
						<CalendarDays size={18} strokeWidth={1.8} /><span>Holidays</span>
					</a>
					<a class:active={currentPath.startsWith('/principal/leave/reports')} href="/principal/leave/reports" onclick={() => (mobileNavOpen = false)}>
						<BarChart3 size={18} strokeWidth={1.8} /><span>Leave reports</span>
					</a>
				{/if}
				<a
					class:active={currentPath.startsWith((role === 'hod' ? '/hod' : '/principal') + '/leave/calendar')}
					href={`${role === 'hod' ? '/hod' : '/principal'}/leave/calendar`}
					onclick={() => (mobileNavOpen = false)}
				>
					<Clock size={18} strokeWidth={1.8} />
					<span>Leave calendar</span>
				</a>
			</nav>
			{#if role === 'principal'}
				<div class="nav-label">HOD APPOINTMENTS</div>
				<nav aria-label="HOD appointment recommendations">
					<a
						class:active={currentPath === '/principal/hod-appointments' || currentPath.startsWith('/principal/hod-appointments/')}
						href="/principal/hod-appointments"
						onclick={() => (mobileNavOpen = false)}
					>
						<ClipboardList size={18} strokeWidth={1.8} />
						<span>HOD recommendations</span>
					</a>
				</nav>
			{/if}
		{/if}

		{#if role === 'student' || role === 'faculty'}
			<div class="nav-label">WARNINGS</div>
			<nav aria-label="Warning management">
				<a
					class:active={currentPath === '/student/warnings' || currentPath.startsWith('/student/warnings/') || currentPath === '/faculty/warnings' || currentPath.startsWith('/faculty/warnings/')}
					href={role === 'student' ? '/student/warnings' : '/faculty/warnings'}
					onclick={() => (mobileNavOpen = false)}
				>
					<Mail size={18} strokeWidth={1.8} />
					<span>My Warnings</span>
				</a>
				{#if role === 'faculty'}
					<a class:active={currentPath.startsWith('/faculty/assignments')} href="/faculty/assignments" onclick={() => (mobileNavOpen = false)}>
						<ClipboardList size={18} strokeWidth={1.8} /><span>My Assignments</span>
					</a>
					<a class:active={currentPath.startsWith('/faculty/leave')} href="/faculty/leave" onclick={() => (mobileNavOpen = false)}>
						<CalendarDays size={18} strokeWidth={1.8} /><span>My Leave</span>
					</a>
					<a class:active={currentPath.startsWith('/faculty/leave/apply')} href="/faculty/leave/apply" onclick={() => (mobileNavOpen = false)}>
						<Star size={18} strokeWidth={1.8} /><span>Apply for leave</span>
					</a>
				{/if}
			</nav>
		{/if}

		{#if role === 'university_admin'}
			<div class="nav-label">HOD APPOINTMENTS</div>
			<nav aria-label="HOD appointment management">
				<a
					class:active={currentPath === '/admin/hod-appointments' || currentPath.startsWith('/admin/hod-appointments/')}
					href="/admin/hod-appointments"
					onclick={() => (mobileNavOpen = false)}
				>
					<ClipboardList size={18} strokeWidth={1.8} />
					<span>HOD appointments</span>
				</a>
			</nav>
			<div class="nav-label">WARNING MASTERS</div>
			<nav aria-label="Warning master settings">
				<a
					class:active={currentPath === '/admin/warnings' || currentPath.startsWith('/admin/warnings/')}
					href="/admin/warnings"
					onclick={() => (mobileNavOpen = false)}
				>
					<AlertTriangle size={18} strokeWidth={1.8} />
					<span>Warnings</span>
				</a>
				<a
					class:active={currentPath.startsWith('/admin/warnings/categories')}
					href="/admin/warnings/categories"
					onclick={() => (mobileNavOpen = false)}
				>
					<FileText size={18} strokeWidth={1.8} />
					<span>Categories</span>
				</a>
				<a
					class:active={currentPath.startsWith('/admin/warnings/severities')}
					href="/admin/warnings/severities"
					onclick={() => (mobileNavOpen = false)}
				>
					<BarChart3 size={18} strokeWidth={1.8} />
					<span>Severity levels</span>
				</a>
				<a
					class:active={currentPath.startsWith('/admin/warnings/templates')}
					href="/admin/warnings/templates"
					onclick={() => (mobileNavOpen = false)}
				>
					<ClipboardList size={18} strokeWidth={1.8} />
					<span>Templates</span>
				</a>
				<a
					class:active={currentPath.startsWith('/admin/warnings/settings')}
					href="/admin/warnings/settings"
					onclick={() => (mobileNavOpen = false)}
				>
					<Settings size={18} strokeWidth={1.8} />
					<span>Settings</span>
				</a>
				<a
					class:active={currentPath.startsWith('/admin/warnings/escalation-rules')}
					href="/admin/warnings/escalation-rules"
					onclick={() => (mobileNavOpen = false)}
				>
					<Shuffle size={18} strokeWidth={1.8} />
					<span>Escalation rules</span>
				</a>
			</nav>
		{/if}

		<div class="nav-label">COMMUNICATION</div>
		<nav aria-label="Notifications and messages">
			<a
				class:active={currentPath.startsWith('/notifications')}
				href="/notifications"
				onclick={() => (mobileNavOpen = false)}
			>
				<Mail size={18} strokeWidth={1.8} />
				<span>Notifications</span>
			</a>
			<a
				class:active={currentPath.startsWith('/messages')}
				href="/messages"
				onclick={() => (mobileNavOpen = false)}
			>
				<ClipboardList size={18} strokeWidth={1.8} />
				<span>Messages</span>
			</a>
			<a
				class:active={currentPath.startsWith(
					(role === 'university_admin'
						? '/admin'
						: role === 'principal'
							? '/principal'
							: role === 'hod'
								? '/hod'
								: role === 'faculty'
									? '/faculty'
									: '/student') + '/announcements'
				)}
				href={(role === 'university_admin'
					? '/admin'
					: role === 'principal'
						? '/principal'
						: role === 'hod'
							? '/hod'
							: role === 'faculty'
								? '/faculty'
								: '/student') + '/announcements'}
				onclick={() => (mobileNavOpen = false)}
			>
				<FileText size={18} strokeWidth={1.8} />
				<span>Announcements</span>
			</a>
			{#if role === 'university_admin' || role === 'principal' || role === 'hod'}
				<a
					class:active={currentPath.startsWith(
						(role === 'university_admin' ? '/admin' : role === 'principal' ? '/principal' : '/hod') +
							'/notifications/reports'
					)}
					href={(role === 'university_admin' ? '/admin' : role === 'principal' ? '/principal' : '/hod') +
						'/notifications/reports'}
					onclick={() => (mobileNavOpen = false)}
				>
					<BarChart3 size={18} strokeWidth={1.8} />
					<span>Comm. reports</span>
				</a>
			{/if}
			{#if role === 'university_admin'}
				<a
					class:active={currentPath.startsWith('/admin/notifications/categories')}
					href="/admin/notifications/categories"
					onclick={() => (mobileNavOpen = false)}
				>
					<Layers3 size={18} strokeWidth={1.8} />
					<span>Notif. categories</span>
				</a>
				<a
					class:active={currentPath.startsWith('/admin/notifications/templates')}
					href="/admin/notifications/templates"
					onclick={() => (mobileNavOpen = false)}
				>
					<FileText size={18} strokeWidth={1.8} />
					<span>Notif. templates</span>
				</a>
				<a
					class:active={currentPath.startsWith('/admin/notifications/delivery')}
					href="/admin/notifications/delivery"
					onclick={() => (mobileNavOpen = false)}
				>
					<Activity size={18} strokeWidth={1.8} />
					<span>Delivery monitor</span>
				</a>
			{/if}
		</nav>

		<div class="nav-label">ACADEMIC CALENDAR</div>
		<nav aria-label="Academic calendar">
			<a
				class:active={currentPath.startsWith(
					(role === 'university_admin'
						? '/admin'
						: role === 'principal'
							? '/principal'
							: role === 'hod'
								? '/hod'
								: role === 'faculty'
									? '/faculty'
									: '/student') + '/academic-calendar'
				)}
				href={(role === 'university_admin'
					? '/admin'
					: role === 'principal'
						? '/principal'
						: role === 'hod'
							? '/hod'
							: role === 'faculty'
								? '/faculty'
								: '/student') + '/academic-calendar'}
				onclick={() => (mobileNavOpen = false)}
			>
				<CalendarDays size={18} strokeWidth={1.8} />
				<span>Calendar</span>
			</a>
			<a
				class:active={currentPath.startsWith(
					(role === 'university_admin'
						? '/admin'
						: role === 'principal'
							? '/principal'
							: role === 'hod'
								? '/hod'
								: role === 'faculty'
									? '/faculty'
									: '/student') + '/reminders'
				)}
				href={(role === 'university_admin'
					? '/admin'
					: role === 'principal'
						? '/principal'
						: role === 'hod'
							? '/hod'
							: role === 'faculty'
								? '/faculty'
								: '/student') + '/reminders'}
				onclick={() => (mobileNavOpen = false)}
			>
				<Mail size={18} strokeWidth={1.8} />
				<span>Reminders</span>
			</a>
		</nav>

		<div class="sidebar-bottom">
			<div class="security-note">
				<ShieldCheck size={18} />
				<span><strong>Protected workspace</strong><small>University-scoped access</small></span>
			</div>
			<div class="profile-row">
				<span class="avatar">{initials(data.profile.full_name)}</span>
				<span class="profile-copy">
					<strong>{data.profile.full_name}</strong>
					<small>Super Admin</small>
				</span>
				<form action="/auth/logout" method="POST">
					<button class="icon-button logout-button" type="submit" aria-label="Sign out">
						<LogOut size={17} />
					</button>
				</form>
			</div>
		</div>
	</aside>

	<div class="main-shell">
		<header class="topbar">
			<button
				class="icon-button mobile-menu-button"
				aria-label="Open navigation"
				onclick={() => (mobileNavOpen = true)}
			>
				<Building2 size={19} />
			</button>
			<div class="breadcrumb"><span>Workspace</span><span class="crumb-separator">/</span><strong>{currentPath === '/dashboard' ? 'Dashboard' : currentPath.split('/')[1]?.replaceAll('-', ' ')}</strong></div>
			<div class="topbar-actions">
				<NotificationBell />
				<span class="secure-indicator"><ShieldCheck size={16} /> Secure session</span>
				<span class="top-avatar">{initials(data.profile.full_name)}</span>
			</div>
		</header>
		<main class="page-content">
			{@render children()}
		</main>
	</div>
</div>
