<script lang="ts">
	import { page } from '$app/state';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const appointment = data.appointment;

	function statusLabel(value: string) {
		return value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
	}

	const faculty =
		data.options.faculty.find((person) => person.facultyProfileId === appointment.faculty_profile_id) ??
		data.options.faculty.find((person) => person.userId === appointment.user_id);
	const college = data.options.colleges.find((item) => item.id === appointment.college_id);
	const department = data.options.departments.find((item) => item.id === appointment.department_id);
</script>

<svelte:head>
	<title>HOD Appointment | SVIT CAMPUS360</title>
</svelte:head>

<section class="mx-auto max-w-5xl space-y-6 p-6">
	<header class="flex flex-wrap items-start justify-between gap-4">
		<div>
			<a href="/admin/hod-appointments" class="text-sm font-medium text-primary-700 hover:underline">← HOD Appointments</a>
			<h1 class="mt-2 text-2xl font-bold text-gray-900">HOD Appointment</h1>
			<p class="mt-1 text-sm text-gray-600">{faculty?.fullName ?? 'Faculty record unavailable'} · {faculty?.employeeCode ?? 'No employee code recorded'}</p>
		</div>
		<div class="flex flex-wrap gap-2">
			{#if data.canManage && ['draft', 'pending_approval'].includes(appointment.approval_status)}
				<a href={`/admin/hod-appointments/${appointment.id}/edit`} class="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50">Edit</a>
			{/if}
			{#if data.canManage && appointment.approval_status === 'active'}
				<a href={`/admin/hod-appointments/new?parent=${appointment.id}&change=renewal`} class="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50">Renew</a>
				<a href={`/admin/hod-appointments/new?parent=${appointment.id}&change=transfer`} class="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50">Transfer</a>
			{/if}
		</div>
	</header>

	{#if form?.error}
		<div class="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert">{form.error}</div>
	{:else if page.url.searchParams.get('success')}
		<div class="rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-800" role="status">
			{page.url.searchParams.get('success') === 'approved' ? 'Appointment approved and role activation recorded.' : 'Appointment updated.'}
		</div>
	{/if}

	<div class="grid gap-4 md:grid-cols-2">
		<section class="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
			<h2 class="font-semibold text-gray-900">Appointment details</h2>
			<dl class="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
				<dt class="text-gray-500">University</dt><dd class="font-medium">{data.university.name}</dd>
				<dt class="text-gray-500">College</dt><dd class="font-medium">{college?.college_name ?? '—'}</dd>
				<dt class="text-gray-500">Department</dt><dd class="font-medium">{department?.department_name ?? '—'}</dd>
				<dt class="text-gray-500">Employee Code</dt><dd class="font-medium">{faculty?.employeeCode ?? '—'}</dd>
				<dt class="text-gray-500">Appointment Type</dt><dd class="font-medium">{statusLabel(appointment.appointment_type)}</dd>
				<dt class="text-gray-500">Primary HOD</dt><dd class="font-medium">{appointment.is_primary ? 'Yes' : 'No'}</dd>
				<dt class="text-gray-500">Effective Period</dt><dd class="font-medium">{appointment.start_date} to {appointment.end_date ?? 'No end date'}</dd>
				<dt class="text-gray-500">Status</dt><dd><span class="rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium">{statusLabel(appointment.approval_status)}</span></dd>
				<dt class="text-gray-500">Order Number</dt><dd class="font-medium">{appointment.appointment_order_number ?? '—'}</dd>
				<dt class="text-gray-500">Change Type</dt><dd class="font-medium">{statusLabel(appointment.change_type)}</dd>
				<dt class="text-gray-500">Principal Approval</dt><dd class="font-medium">{data.principalApprovalRequired ? 'Required' : 'Optional'}</dd>
				<dt class="text-gray-500">Recommendation</dt><dd class="font-medium">{appointment.principal_recommended_at ?? 'Not recorded'}</dd>
			</dl>
			{#if appointment.principal_recommendation_note}
				<p class="mt-4 rounded-lg bg-gray-50 p-3 text-sm text-gray-700">{appointment.principal_recommendation_note}</p>
			{/if}
			{#if appointment.last_rejection_reason}
				<p class="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">Last rejection: {appointment.last_rejection_reason}</p>
			{/if}
			{#if data.documentUrl}
				<a href={data.documentUrl} target="_blank" rel="noreferrer" class="mt-4 inline-block text-sm font-medium text-primary-700 hover:underline">Open appointment order document</a>
			{/if}
		</section>

		{#if data.canManage && appointment.approval_status === 'pending_approval'}
			<section class="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
				<h2 class="font-semibold text-gray-900">University Admin approval</h2>
				<p class="mt-1 text-sm text-gray-600">Approval activates the HOD role within the approved department scope.</p>
				<form method="POST" action="?/approve" class="mt-4 space-y-3">
					<input type="hidden" name="id" value={appointment.id} />
					{#if appointment.cross_department_requested && !appointment.cross_department_approved}
						<label class="flex items-start gap-2 text-sm text-gray-700">
							<input type="checkbox" name="cross_department_approved" value="true" required class="mt-0.5" />
							<span>Approve cross-department appointment</span>
						</label>
						<label class="block text-sm font-medium text-gray-700">Cross-department approval reason
							<textarea name="cross_department_reason" required rows={2} maxlength="1000" class="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2"></textarea>
						</label>
					{:else}
						<input type="hidden" name="cross_department_approved" value="false" />
					{/if}
					<label class="flex items-start gap-2 text-sm text-gray-700">
						<input type="checkbox" name="multiple_departments_authorized" value="true" class="mt-0.5" />
						<span>Authorize this Faculty member to hold active HOD appointments in multiple departments</span>
					</label>
					<label class="block text-sm font-medium text-gray-700">Multi-department authorization reason
						<textarea name="multiple_departments_reason" rows={2} maxlength="1000" class="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2"></textarea>
					</label>
					<label class="flex items-start gap-2 text-sm text-gray-700">
						<input type="checkbox" name="overlap_exception_authorized" value="true" class="mt-0.5" />
						<span>Authorize an overlapping primary HOD appointment exception</span>
					</label>
					<label class="block text-sm font-medium text-gray-700">Overlap exception reason
						<textarea name="overlap_exception_reason" rows={2} maxlength="1000" class="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2"></textarea>
					</label>
					<button type="submit" class="w-full rounded-lg bg-primary-600 px-4 py-2 text-sm font-semibold text-white hover:bg-primary-700">Approve and activate</button>
				</form>
				<form method="POST" action="?/reject" class="mt-4 border-t border-gray-200 pt-4">
					<input type="hidden" name="id" value={appointment.id} />
					<label class="block text-sm font-medium text-gray-700">Rejection reason
						<textarea name="reason" required rows={2} maxlength={1000} class="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2"></textarea>
					</label>
					<button type="submit" class="mt-2 rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50">Reject appointment</button>
				</form>
			</section>
		{/if}
	</div>

	{#if data.canManage && !['completed', 'cancelled'].includes(appointment.approval_status)}
		<section class="rounded-xl border border-red-200 bg-white p-5 shadow-sm">
			<h2 class="font-semibold text-gray-900">Cancel appointment</h2>
			<form method="POST" action="?/cancel" class="mt-3 flex flex-wrap items-end gap-3">
				<input type="hidden" name="id" value={appointment.id} />
				<label class="min-w-64 flex-1 text-sm font-medium text-gray-700">Reason
					<input name="reason" required maxlength="1000" class="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2" />
				</label>
				<button type="submit" class="rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50">Cancel appointment</button>
			</form>
		</section>
	{/if}

	<section class="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
		<h2 class="font-semibold text-gray-900">Appointment history</h2>
		{#if data.events.length}
			<ol class="mt-4 space-y-3">
				{#each data.events as event (event.id)}
					<li class="border-l-2 border-gray-200 pl-4">
						<p class="text-sm font-semibold text-gray-900">{statusLabel(event.action)}</p>
						<p class="text-xs text-gray-500">{new Date(event.performed_at).toLocaleString()}</p>
						{#if Object.keys(event.details).length}
							<pre class="mt-1 overflow-x-auto whitespace-pre-wrap text-xs text-gray-600">{JSON.stringify(event.details, null, 2)}</pre>
						{/if}
					</li>
				{/each}
			</ol>
		{:else}
			<p class="mt-3 text-sm text-gray-600">No appointment events recorded.</p>
		{/if}
	</section>
</section>
