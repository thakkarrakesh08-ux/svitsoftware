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
		FileText,
		GitBranch,
		GraduationCap,
		LayoutDashboard,
		Layers3,
		LogOut,
		Settings,
		ShieldCheck,
		Shuffle,
		Users,
		UserRound
	} from '@lucide/svelte';
	import { page } from '$app/state';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();
	let mobileNavOpen = $state(false);
	let currentPath = $derived(page.url.pathname);

	const primaryNavigation = [
		{ label: 'Dashboard', href: '/dashboard', Icon: LayoutDashboard, available: true },
		{ label: 'University', href: '/university', Icon: Building2, available: true },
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
	];
	const futureNavigation = [
		{ label: 'Users & Roles', Icon: Users },
		{ label: 'Students', Icon: UserRound },
		{ label: 'Faculty', Icon: Users },
		{ label: 'Attendance', Icon: CheckCheck },
		{ label: 'Warnings', Icon: AlertTriangle },
		{ label: 'Assignments', Icon: ClipboardList },
		{ label: 'Leave', Icon: Activity },
		{ label: 'Proxy', Icon: Shuffle },
		{ label: 'Settings', Icon: Settings }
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

<svelte:head><title>{data.university.name} | EduTrack</title></svelte:head>

<div class="app-shell">
	{#if mobileNavOpen}
		<button class="nav-scrim" aria-label="Close navigation" onclick={() => (mobileNavOpen = false)}></button>
	{/if}

	<aside class:mobile-open={mobileNavOpen} class="sidebar">
		<a class="brand" href="/dashboard" aria-label="EduTrack dashboard">
			<span class="brand-mark small"><Building2 size={20} /></span>
			<span><strong>EduTrack</strong><small>UNIVERSITY ERP</small></span>
		</a>

		<div class="tenant-chip">
			<span class="tenant-icon"><Building2 size={17} /></span>
			<span class="tenant-copy"><small>WORKSPACE</small><strong>{data.university.name}</strong></span>
			{#if data.roleAssignments.length > 1}
				<ChevronDown size={15} />
			{/if}
		</div>

		{#if data.roleAssignments.length > 1}
			<form class="workspace-switch" action="/auth/select-university" method="POST">
				<label for="role-assignment">University workspace</label>
				<select
					id="role-assignment"
					name="roleAssignmentId"
					value={data.selectedRoleId}
					onchange={(event) => event.currentTarget.form?.requestSubmit()}
				>
					{#each data.roleAssignments as assignment (assignment.id)}
						<option value={assignment.id}>{assignment.universityName}</option>
					{/each}
				</select>
			</form>
		{/if}

		<div class="nav-label">WORKSPACE</div>
		<nav aria-label="Main navigation">
			{#each primaryNavigation as item (item.href)}
				<a
					class:active={currentPath === item.href || (item.href !== '/dashboard' && currentPath.startsWith(item.href + '/'))}
					href={item.href}
					onclick={() => (mobileNavOpen = false)}
				>
					<item.Icon size={18} strokeWidth={1.8} />
					<span>{item.label}</span>
				</a>
			{/each}
		</nav>

		<div class="nav-label future-label">COMING SOON</div>
		<nav aria-label="Planned modules">
			{#each futureNavigation as item (item.label)}
				<div class="nav-disabled" aria-disabled="true" title="This module is not yet available">
					<item.Icon size={18} strokeWidth={1.8} />
					<span>{item.label}</span>
					<span class="soon-tag">Soon</span>
				</div>
			{/each}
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
				<span class="secure-indicator"><ShieldCheck size={16} /> Secure session</span>
				<span class="top-avatar">{initials(data.profile.full_name)}</span>
			</div>
		</header>
		<main class="page-content">
			{@render children()}
		</main>
	</div>
</div>
