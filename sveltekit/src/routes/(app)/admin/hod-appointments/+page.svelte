<script lang="ts">
	import { Plus, Search, Settings2 } from '@lucide/svelte';
	import { page } from '$app/state';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let successMessage = $derived(page.url.searchParams.get('success'));
	let statusFilter = $state(data.status);

	const statuses = [
		['all', 'All statuses'],
		['draft', 'Draft'],
		['pending_approval', 'Pending Approval'],
		['active', 'Active'],
		['completed', 'Completed'],
		['cancelled', 'Cancelled']
	] as const;

	function statusLabel(status: string) {
		return status.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
	}
</script>

<svelte:head>
	<title>HOD Appointments | SVIT CAMPUS360</title>
</svelte:head>

<section class="mx-auto max-w-7xl space-y-6 p-6">
	<header class="flex flex-wrap items-start justify-between gap-4">
		<div>
			<p class="text-sm font-semibold uppercase tracking-wide text-primary-700">Access Management</p>
			<h1 class="mt-1 text-2xl font-bold text-gray-900">HOD Appointments</h1>
			<p class="mt-1 text-sm text-gray-600">Manage approved, pending, and historical Head of Department appointments for {data.university.name}.</p>
		</div>
		{#if data.canManage}
			<a href="/admin/hod-appointments/new" class="inline-flex items-center gap-2 rounded-lg bg-primary-600 px-4 py-2 text-sm font-semibold text-white hover:bg-primary-700">
				<Plus size={16} /> New appointment
			</a>
		{/if}
	</header>

	{#if form?.error}
		<div class="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert">{form.error}</div>
	{:else if successMessage}
		<div class="rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-800" role="status">
			{successMessage === 'policy' ? 'Approval policy saved.' : 'Appointment updated.'}
		</div>
	{/if}

	{#if data.canManage}
		<section class="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
			<div class="mb-4 flex items-center gap-2">
				<Settings2 size={18} />
				<h2 class="font-semibold text-gray-900">Approval workflow</h2>
			</div>
			<form method="POST" action="?/setPolicy" class="flex flex-wrap items-end gap-4">
				<label class="min-w-64 text-sm font-medium text-gray-700">
					Principal recommendation
					<select name="principal_approval_required" value={String(data.principalApprovalRequired)} class="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2">
						<option value="true">Required before University Admin approval</option>
						<option value="false">Not required</option>
					</select>
				</label>
				<button type="submit" class="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-800 hover:bg-gray-50">Save policy</button>
			</form>
		</section>
	{/if}

	<section class="rounded-xl border border-gray-200 bg-white shadow-sm">
		<form method="GET" action="/admin/hod-appointments" class="flex flex-wrap items-end gap-3 border-b border-gray-200 p-4">
			<label class="text-sm font-medium text-gray-700">
				Status
				<select name="status" bind:value={statusFilter} class="mt-1 block min-w-56 rounded-lg border border-gray-300 px-3 py-2">
					{#each statuses as [value, label]}
						<option {value}>{label}</option>
					{/each}
				</select>
			</label>
			<button type="submit" class="inline-flex items-center gap-2 rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-800 hover:bg-gray-50">
				<Search size={15} /> Filter
			</button>
		</form>

		{#if data.appointments.length}
			<div class="overflow-x-auto">
				<table class="min-w-full divide-y divide-gray-200 text-sm">
					<thead class="bg-gray-50 text-left text-xs font-semibold uppercase tracking-wide text-gray-600">
						<tr><th class="px-4 py-3">Faculty</th><th class="px-4 py-3">College / Department</th><th class="px-4 py-3">Appointment</th><th class="px-4 py-3">Period</th><th class="px-4 py-3">Status</th><th class="px-4 py-3">Order No.</th></tr>
					</thead>
					<tbody class="divide-y divide-gray-100">
						{#each data.appointments as appointment (appointment.id)}
							{@const faculty = data.options.faculty.find((person) => person.facultyProfileId === appointment.faculty_profile_id) ?? data.options.faculty.find((person) => person.userId === appointment.user_id)}
							{@const college = data.options.colleges.find((item) => item.id === appointment.college_id)}
							{@const department = data.options.departments.find((item) => item.id === appointment.department_id)}
							<tr>
								<td class="px-4 py-3">
									<a class="font-semibold text-primary-700 hover:underline" href={`/admin/hod-appointments/${appointment.id}`}>
										{faculty?.fullName ?? 'Faculty record unavailable'}
									</a>
									<p class="text-xs text-gray-500">{faculty?.employeeCode ?? 'No employee code recorded'}</p>
								</td>
								<td class="px-4 py-3">{college?.college_name ?? '—'}<p class="text-xs text-gray-500">{department?.department_name ?? '—'}</p></td>
								<td class="px-4 py-3">{statusLabel(appointment.appointment_type)}{#if appointment.is_primary}<p class="text-xs text-gray-500">Primary HOD</p>{/if}</td>
								<td class="px-4 py-3">{appointment.start_date}<p class="text-xs text-gray-500">to {appointment.end_date ?? 'No end date'}</p></td>
								<td class="px-4 py-3"><span class="rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-800">{statusLabel(appointment.approval_status)}</span></td>
								<td class="px-4 py-3">{appointment.appointment_order_number ?? '—'}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{:else}
			<p class="p-8 text-center text-sm text-gray-600">No HOD appointments match this status.</p>
		{/if}
	</section>
</section>
