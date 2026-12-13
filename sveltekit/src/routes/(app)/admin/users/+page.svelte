<script lang="ts">
	import { Filter, KeyRound, Plus, Power, Search, ShieldCheck, UserRound, Pencil, Trash2, Save, X } from '@lucide/svelte';
	import { page } from '$app/state';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let successMessage = $derived(page.url.searchParams.get('success'));
	let permissionSet = $derived(
		new Set(
			data.rolePermissions
				.filter((row) => row.is_allowed)
				.map((row) => `${row.role_id}:${row.permission_id}`)
		)
	);
	let permissionsByModule = $derived.by(() => {
		const grouped = new Map<string, typeof data.permissions>();
		for (const permission of data.permissions) {
			const list = grouped.get(permission.module_name) ?? [];
			list.push(permission);
			grouped.set(permission.module_name, list);
		}
		return [...grouped.entries()];
	});
	let editingUserId = $state<string | null>(null);
	let editFormData = $state({ full_name: '', email: '', mobile_number: '' });

	function successText(value: string | null) {
		switch (value) {
			case 'assigned': return 'Role assigned to the user.';
			case 'activated': return 'Activated.';
			case 'deactivated': return 'Deactivated. Existing records are retained.';
			case 'role-created': return 'Dynamic role created.';
			case 'role-updated': return 'Role status updated.';
			case 'permission': return 'Role permission updated.';
			case 'password-reset-sent': return 'Password reset link sent to the user.';
			case 'updated': return 'User profile updated.';
			case 'deleted': return 'User deleted.';
			default: return '';
		}
	}

	function startEdit(user: typeof data.users[0]) {
		editingUserId = user.id;
		editFormData = { full_name: user.full_name, email: user.email ?? '', mobile_number: user.mobile_number ?? '' };
	}

	function cancelEdit() {
		editingUserId = null;
	}

	function updateEditField(field: string, value: string) {
		editFormData = { ...editFormData, [field]: value };
	}
</script>

<svelte:head>
	<title>Users & Roles | SVIT CAMPUS360</title>
	<meta name="description" content="Manage university users, role memberships and permissions." />
</svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">ACCESS MANAGEMENT</p>
		<h1>Users & Roles</h1>
		<p>Create login accounts, assign university-scoped roles, and manage access for {data.university.name}.</p>
	</div>
</section>

{#if form && 'temporaryPassword' in form}
	<div class="success error-banner" role="status">
		<strong>Account created for {form.createdName}</strong>
		<p>Login ID: <code>{form.createdEmail}</code></p>
		<p>Temporary password: <code>{form.temporaryPassword}</code></p>
		<p>Shown only once. Share it securely; the user must choose a new password before their role is activated.</p>
	</div>
{:else if form?.error}
	<div class="alert error-banner" role="alert">{form.error}</div>
{:else if successMessage}
	<div class="success error-banner" role="status">{successText(successMessage)}</div>
{/if}

<section class="college-count-grid" aria-label="User counts">
	<div class="count-card"><span>Users with memberships</span><strong>{data.counts.users.toLocaleString()}</strong></div>
	<div class="count-card"><span>Active memberships</span><strong class="count-active">{data.counts.activeMemberships.toLocaleString()}</strong></div>
	<div class="count-card"><span>Active University Admins</span><strong>{data.counts.universityAdmins.toLocaleString()}</strong></div>
</section>

<section class="panel" style="margin-bottom:16px">
	<header class="panel-header">
		<div><h2>Create user account</h2><p>The email is the login ID. A generated temporary password is shown once, and role access stays disabled until the user changes it.</p></div>
		<UserRound size={18} />
	</header>
	<form method="POST" action="?/createUser" class="filter-toolbar" style="border-bottom:0;align-items:flex-end">
		<label class="filter-field">Full name
			<input name="full_name" autocomplete="name" maxlength="120" required />
		</label>
		<label class="filter-field">Login email
			<input name="email" type="email" autocomplete="email" maxlength="254" required />
		</label>
		<label class="filter-field">Role
			<select name="role" required>
				<option value="">Select role…</option>
				{#each data.assignableRoleCodes as code (code)}<option value={code}>{code.replaceAll('_', ' ')}</option>{/each}
			</select>
		</label>
		<label class="filter-field">College
			<select name="college_id">
				<option value="">— None (university-wide) —</option>
				{#each data.colleges as college (college.id)}<option value={college.id}>{college.college_name}</option>{/each}
			</select>
		</label>
		<label class="filter-field">Department
			<select name="department_id">
				<option value="">— None —</option>
				{#each data.departments as department (department.id)}<option value={department.id}>{department.department_name}</option>{/each}
			</select>
		</label>
		<button class="primary-button" type="submit" style="min-height:39px"><Plus size={15} /> Create account</button>
	</form>
</section>

<section class="panel" style="margin-bottom:16px">
	<header class="panel-header">
		<div><h2>Assign a role</h2><p>HOD roles require an approved appointment. Use HOD Appointments to assign one; other role scope is enforced by the database.</p></div>
		<ShieldCheck size={18} />
	</header>
	<form method="POST" action="?/assignRole" class="filter-toolbar" style="border-bottom:0;align-items:flex-end">
		<label class="filter-field">User (existing profile)
			<select name="user_id" required>
				<option value="">Select user…</option>
				{#each data.users as user (user.id)}
					<option value={user.id}>{user.full_name}{user.email ? ` · ${user.email}` : ''}</option>
				{/each}
			</select>
		</label>
		<label class="filter-field">Role
			<select name="role" required>
				{#each data.assignableRoleCodes as code (code)}<option value={code}>{code.replaceAll('_', ' ')}</option>{/each}
			</select>
		</label>
		<label class="filter-field">College
			<select name="college_id">
				<option value="">— None (university-wide) —</option>
				{#each data.colleges as college (college.id)}<option value={college.id}>{college.college_name}</option>{/each}
			</select>
		</label>
		<label class="filter-field">Department
			<select name="department_id">
				<option value="">— None —</option>
				{#each data.departments as department (department.id)}<option value={department.id}>{department.department_name}</option>{/each}
			</select>
		</label>
		<button class="primary-button" type="submit" style="min-height:39px"><Plus size={15} /> Assign role</button>
	</form>
</section>

<section class="panel college-directory">
	<header class="panel-header">
		<div><h2>User directory</h2><p>Every profile that holds a membership in this university.</p></div>
	</header>
	<form class="filter-toolbar" method="GET" action="/admin/users">
		<label class="search-field"><Search size={16} /><input name="q" value={data.filters.q} placeholder="Search name or email" aria-label="Search users" /></label>
		<label class="filter-field"><Filter size={15} />
			<select name="role" value={data.filters.role} aria-label="Filter by role">
				<option value="all">All roles</option>
				{#each data.roleCodes as code (code)}<option value={code}>{code.replaceAll('_', ' ')}</option>{/each}
			</select>
		</label>
		<button class="secondary-button filter-submit" type="submit">Apply filters</button>
	</form>

	{#if data.users.length}
		<div class="table-wrap">
			<table class="manager-table">
				<thead><tr><th>User</th><th>Role</th><th>College</th><th>Department</th><th>Membership status</th><th>Profile status</th><th>Actions</th></tr></thead>
				<tbody>
					{#each data.users as user (user.id)}
						{#if editingUserId === user.id}
							<tr class="editing-row">
								<td colspan="7">
									<form method="POST" action="?/updateProfile" class="edit-form-inline" style="display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;padding:8px 0">
										<input type="hidden" name="id" value={user.id} />
										<label class="filter-field" style="flex:1;min-width:200px">Full name
											<input name="full_name" bind:value={editFormData.full_name} required />
										</label>
										<label class="filter-field" style="flex:1;min-width:200px">Email
											<input name="email" type="email" bind:value={editFormData.email} />
										</label>
										<label class="filter-field" style="flex:1;min-width:180px">Mobile
											<input name="mobile_number" bind:value={editFormData.mobile_number} />
										</label>
										<button class="primary-button" type="submit" style="min-height:39px"><Save size={14} /> Save</button>
										<button class="secondary-button" type="button" onclick={cancelEdit} style="min-height:39px"><X size={14} /> Cancel</button>
									</form>
								</td>
							</tr>
						{:else}
							{#each user.memberships as membership (membership.id), membershipIndex}
								<tr class:first-membership={membershipIndex === 0}>
									<td>
										{#if membershipIndex === 0}
											<div class="college-name">
												<span class="avatar"><UserRound size={15} /></span>
												<span><strong>{user.full_name}</strong><small>{user.email ?? 'No email on profile'}{user.mobile_number ? ` · ${user.mobile_number}` : ''}</small></span>
											</div>
										{:else}
											<div class="college-name" style="opacity:0.5">
												<span class="avatar"><UserRound size={15} /></span>
												<span><strong>{user.full_name}</strong></span>
											</div>
										{/if}
									</td>
									<td><span class="status-pill" class:active={membership.is_active} class:inactive={!membership.is_active}>{membership.role.replaceAll('_', ' ')}</span></td>
									<td>{membership.college_name ?? 'University'}</td>
									<td>{membership.department_name ?? '—'}</td>
									<td>
										<form method="POST" action="?/setMembershipActive" style="margin:0">
											<input type="hidden" name="id" value={membership.id} />
											<input type="hidden" name="next_active" value={String(!membership.is_active)} />
											<button class="secondary-button" type="submit" style="min-height:26px;padding:0 9px" disabled={!membership.is_active && user.must_change_password} title={membership.is_active ? 'Deactivate membership' : user.must_change_password ? 'Activates after the user changes their password' : 'Reactivate membership'}><Power size={12} /> {membership.is_active ? 'Deactivate' : 'Activate'}</button>
										</form>
									</td>
									<td>
										{#if membershipIndex === 0}
											<span class="status-pill" class:active={user.is_active} class:inactive={!user.is_active}>{user.is_active ? 'Active' : 'Inactive'}</span>
											{#if user.must_change_password}<small class="cell-subtitle">Password setup required</small>{:else if user.account_status}<small class="cell-subtitle">{user.account_status}</small>{/if}
										{:else}
											<span style="color:#9ca3af">—</span>
										{/if}
									</td>
									<td>
										{#if membershipIndex === 0}
											<div style="display:flex;flex-wrap:wrap;gap:6px">
												<form method="POST" action="?/sendPasswordReset">
													<input type="hidden" name="user_id" value={user.id} />
													<button class="secondary-button" type="submit" style="min-height:32px" disabled={!user.email} title={user.email ? 'Email a password reset link' : 'No email address is available'}><KeyRound size={14} /> Send reset link</button>
												</form>
												<form method="POST" action="?/setProfileActive" onsubmit={(e) => { if (user.is_active && !window.confirm(`Deactivate profile for ${user.full_name}?`)) e.preventDefault(); }}>
													<input type="hidden" name="id" value={user.id} />
													<input type="hidden" name="next_active" value={String(!user.is_active)} />
													<button class="secondary-button" type="submit" style="min-height:32px"><Power size={14} /> {user.is_active ? 'Deactivate profile' : 'Activate profile'}</button>
												</form>
												<button class="secondary-button" type="button" onclick={() => startEdit(user)} style="min-height:32px"><Pencil size={14} /> Edit</button>
												<form method="POST" action="?/deleteUser" onsubmit={(e) => { if (!window.confirm(`Delete user ${user.full_name}? This will remove all memberships and cannot be undone.`)) e.preventDefault(); }}>
													<input type="hidden" name="id" value={user.id} />
													<button class="secondary-button" type="submit" style="min-height:32px;color:#dc2626;border-color:#dc2626"><Trash2 size={14} /> Delete</button>
												</form>
											</div>
										{:else}
											<span style="color:#9ca3af">—</span>
										{/if}
									</td>
								</tr>
							{/each}
						{/if}
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<div class="empty-state"><strong>No users match</strong>Provision Auth users and profiles in Supabase, then assign a role above.</div>
	{/if}
</section>

{#if data.permissionsAvailable}
	<section class="panel" style="margin-top:16px">
		<header class="panel-header">
			<div><h2>Dynamic roles &amp; permissions</h2><p>Create custom roles and toggle which permissions each role is granted. System roles cannot be deleted.</p></div>
			<KeyRound size={18} />
		</header>
		<form method="POST" action="?/createRole" class="filter-toolbar" style="border-bottom:0;align-items:flex-end">
			<label class="filter-field">Role code<input name="role_code" placeholder="e.g. librarian" required /></label>
			<label class="filter-field">Role name<input name="role_name" placeholder="e.g. Librarian" required /></label>
			<label class="filter-field">Description<input name="description" placeholder="Optional" /></label>
			<button class="primary-button" type="submit" style="min-height:39px"><Plus size={15} /> Create role</button>
		</form>
		{#if data.roles.length}
			<div class="table-wrap">
				<table class="manager-table">
					<thead><tr><th>Role</th><th>Type</th><th>Status</th><th>Action</th></tr></thead>
					<tbody>
						{#each data.roles as role (role.id)}
							<tr>
								<td><strong>{role.role_name}</strong><small class="cell-subtitle">{role.role_code}</small></td>
								<td>{role.is_system_role ? 'System' : 'Custom'}</td>
								<td><span class="status-pill" class:active={role.is_active} class:inactive={!role.is_active}>{role.is_active ? 'Active' : 'Inactive'}</span></td>
								<td>
									{#if !role.is_system_role}
										<form method="POST" action="?/setRoleActive">
											<input type="hidden" name="id" value={role.id} />
											<input type="hidden" name="next_active" value={String(!role.is_active)} />
											<button class="secondary-button" type="submit" style="min-height:32px">{role.is_active ? 'Deactivate' : 'Activate'}</button>
										</form>
									{:else}<span class="cell-subtitle">System role</span>{/if}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{:else}
			<div class="empty-state">No dynamic role rows yet for this university. Membership roles above still work from <code>user_roles</code>.</div>
		{/if}

		{#if data.roles.length && data.permissions.length}
			{#each permissionsByModule as [moduleName, permissions] (moduleName)}
				<h3 style="margin:16px 19px 4px;font-size:12px">{moduleName}</h3>
				<div class="table-wrap">
					<table class="manager-table">
						<thead><tr><th>Permission</th>{#each data.roles as role (role.id)}<th>{role.role_name}</th>{/each}</tr></thead>
						<tbody>
							{#each permissions as permission (permission.id)}
								<tr>
									<td><strong>{permission.permission_name}</strong><small class="cell-subtitle">{permission.permission_code}</small></td>
									{#each data.roles as role (role.id)}
										{@const granted = permissionSet.has(`${role.id}:${permission.id}`)}
										<td>
											<form method="POST" action="?/togglePermission">
												<input type="hidden" name="role_id" value={role.id} />
												<input type="hidden" name="permission_id" value={permission.id} />
												<input type="hidden" name="allowed" value={String(!granted)} />
												<button class="secondary-button" type="submit" style="min-height:30px">{granted ? 'Granted — tap to revoke' : 'Grant'}</button>
											</form>
										</td>
									{/each}
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/each}
		{/if}
	</section>
{:else}
	<div class="alert error-banner" role="status" style="margin-top:16px">Dynamic roles/permissions need migration <code>202612090011_phase4_user_role_permission.sql</code>. Basic membership management above works without it.</div>
{/if}
