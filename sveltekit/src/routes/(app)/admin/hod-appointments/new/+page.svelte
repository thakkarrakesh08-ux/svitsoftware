<script lang="ts">
	import { page } from '$app/state';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let selectedCollege = $state(data.parent?.college_id ?? '');
	let selectedDepartment = $state(data.parent?.department_id ?? '');
	let selectedFaculty = $state(
		data.parent?.faculty_profile_id ?? (data.parent?.user_id ? `user:${data.parent.user_id}` : '')
	);
	let crossDepartmentRequested = $state(false);
	let departmentOptions = $derived(data.options.departments.filter((department) => department.college_id === selectedCollege));
	let facultyOptions = $derived(data.options.faculty.filter((faculty) =>
		faculty.collegeId === selectedCollege &&
		(crossDepartmentRequested ||
			!selectedDepartment ||
			faculty.departmentIds.includes(selectedDepartment) ||
			(!faculty.eligible && faculty.departmentIds.length === 0))
	));
	let eligibleFacultyOptions = $derived(facultyOptions.filter((faculty) => faculty.eligible));
	let unavailableFacultyOptions = $derived(facultyOptions.filter((faculty) => !faculty.eligible));
	let isChange = $derived(data.changeType !== 'appointment');

	function employeeLabel(person: typeof data.options.faculty[number]) {
		const label = `${person.fullName}${person.employeeCode ? ` · ${person.employeeCode}` : ''}${person.facultyProfileId ? '' : ' · login account'}`;
		return person.eligible ? label : `${label} — not selectable: ${person.reason}`;
	}
</script>

<svelte:head>
	<title>New HOD Appointment | SVIT CAMPUS360</title>
</svelte:head>

<section class="mx-auto max-w-4xl space-y-6 p-6">
	<header>
		<a href="/admin/hod-appointments" class="text-sm font-medium text-primary-700 hover:underline">← HOD Appointments</a>
		<h1 class="mt-2 text-2xl font-bold text-gray-900">{isChange ? (data.changeType === 'transfer' ? 'Transfer HOD Appointment' : 'Renew HOD Appointment') : 'Create HOD Appointment'}</h1>
		<p class="mt-1 text-sm text-gray-600">Role activation is performed only after the configured Principal recommendation and University Admin approval.</p>
	</header>

	{#if form?.error}
		<div class="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert">{form.error}</div>
	{/if}

	{#if isChange && data.parent}
		<div class="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
			This appointment will preserve the prior record. The existing appointment remains effective until the new appointment's start date is approved.
		</div>
	{/if}

	<form method="POST" action="?/create" enctype="multipart/form-data" class="space-y-6 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
		<input type="hidden" name="parent_appointment_id" value={data.parent?.id ?? ''} />
		<input type="hidden" name="change_type" value={data.changeType} />
		<fieldset class="space-y-4">
			<legend class="text-base font-semibold text-gray-900">Appointment scope</legend>
			<label class="block text-sm font-medium text-gray-700">
				University
				<input value={data.university.name} readonly class="mt-1 block w-full rounded-lg border border-gray-300 bg-gray-50 px-3 py-2 text-gray-700" />
			</label>

			<div class="grid gap-4 sm:grid-cols-2">
				<label class="block text-sm font-medium text-gray-700">
					College
					<select name="college_id" bind:value={selectedCollege} onchange={() => { selectedDepartment = ''; selectedFaculty = ''; }} required class="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2">
						<option value="">Select college</option>
						{#each data.options.colleges as college (college.id)}
							<option value={college.id}>{college.college_name}</option>
						{/each}
					</select>
				</label>
				<label class="block text-sm font-medium text-gray-700">
					Department
					<select name="department_id" bind:value={selectedDepartment} onchange={() => { selectedFaculty = ''; }} required class="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2">
						<option value="">Select department</option>
						{#each departmentOptions as department (department.id)}
							<option value={department.id}>{department.department_name}</option>
						{/each}
					</select>
				</label>
			</div>

			<label class="flex items-start gap-2 rounded-lg border border-gray-200 p-3 text-sm text-gray-700">
				<input type="checkbox" name="cross_department_requested" value="true" bind:checked={crossDepartmentRequested} class="mt-0.5" />
				<span>Request a cross-department appointment. University Admin approval and a written reason are required.</span>
			</label>
			{#if crossDepartmentRequested}
				<label class="block text-sm font-medium text-gray-700">
					Cross-department appointment reason
					<textarea name="cross_department_reason" required rows={2} maxlength="1000" class="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2"></textarea>
				</label>
			{:else}
				<input type="hidden" name="cross_department_requested" value="false" />
				<input type="hidden" name="cross_department_reason" value="" />
			{/if}

			<label class="block text-sm font-medium text-gray-700">
				Faculty Name / Employee Code
				<select name="faculty_reference" bind:value={selectedFaculty} required class="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2">
					<option value="">Select active Faculty</option>
					{#each eligibleFacultyOptions as faculty (faculty.id)}
						<option value={faculty.selectionValue}>{employeeLabel(faculty)}</option>
					{/each}
				</select>
				<span class="mt-1 block text-xs font-normal text-gray-500">Only active Faculty with an active login account and Faculty role can hold an HOD appointment. A linked Faculty master record is optional and supplies the employee code.</span>
			</label>
			{#if selectedCollege && selectedDepartment && !facultyOptions.length}
				<div class="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="status">
					No active Faculty accounts or Faculty records exist for this college and department. Add the faculty member in <a href="/admin/faculty/new" class="font-semibold underline">Faculty</a> and create their login in <a href="/admin/users" class="font-semibold underline">Users &amp; Roles</a>.
				</div>
			{:else if facultyOptions.length && !eligibleFacultyOptions.length}
				<div class="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="status">
					<strong>No selectable Faculty available.</strong> {unavailableFacultyOptions.length} Faculty {unavailableFacultyOptions.length === 1 ? 'record is' : 'records are'} not eligible for HOD appointment.
					Create an active Faculty login in <a href="/admin/users" class="font-semibold underline">Users &amp; Roles</a> and complete the user's password setup. Linking that login account to the Faculty record in <a href="/admin/faculty" class="font-semibold underline">Faculty</a> is optional but adds the employee code.
				</div>
			{:else if unavailableFacultyOptions.length}
				<p class="rounded-lg bg-gray-50 p-3 text-sm text-gray-700">{unavailableFacultyOptions.length} other active Faculty {unavailableFacultyOptions.length === 1 ? 'record is' : 'records are'} not selectable. The reason is shown below.</p>
			{/if}
		</fieldset>

		<fieldset class="space-y-4 border-t border-gray-200 pt-5">
			<legend class="text-base font-semibold text-gray-900">Appointment details</legend>
			<div class="grid gap-4 sm:grid-cols-2">
				<label class="block text-sm font-medium text-gray-700">
					HOD Appointment Type
					<select name="appointment_type" required class="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2">
						<option value="regular">Regular</option>
						<option value="acting">Acting</option>
						<option value="in_charge">In-charge</option>
						<option value="temporary">Temporary</option>
					</select>
				</label>
				<label class="block text-sm font-medium text-gray-700">
					Primary HOD
					<select name="is_primary" required class="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2">
						<option value="true">Yes</option>
						<option value="false">No</option>
					</select>
				</label>
				<label class="block text-sm font-medium text-gray-700">
					Appointment Start Date
					<input type="date" name="start_date" required value={data.parent?.start_date ?? ''} class="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2" />
				</label>
				<label class="block text-sm font-medium text-gray-700">
					Appointment End Date
					<input type="date" name="end_date" value={data.parent?.end_date ?? ''} class="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2" />
				</label>
				<label class="block text-sm font-medium text-gray-700 sm:col-span-2">
					Appointment Order Number
					<input name="appointment_order_number" maxlength="120" class="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2" />
				</label>
				<label class="block text-sm font-medium text-gray-700 sm:col-span-2">
					Appointment Order Document (PDF, JPEG, or PNG; max 10 MB)
					<input type="file" name="appointment_document" accept="application/pdf,image/jpeg,image/png" class="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2" />
				</label>
				<label class="block text-sm font-medium text-gray-700 sm:col-span-2">
					Initial Status
					<select name="approval_status" required class="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2">
						<option value="draft">Draft</option>
						<option value="pending_approval">Pending Approval</option>
					</select>
					<span class="mt-1 block text-xs font-normal text-gray-500">Active status is assigned only by the approval workflow.</span>
				</label>
			</div>
		</fieldset>

		{#if data.principalApprovalRequired}
			<p class="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Principal recommendation is required before University Admin approval.</p>
		{:else}
			<p class="rounded-lg bg-gray-50 p-3 text-sm text-gray-700">Principal recommendation is optional under the current university policy.</p>
		{/if}

		<div class="flex justify-end gap-3 border-t border-gray-200 pt-4">
			<a href="/admin/hod-appointments" class="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700">Cancel</a>
			<button type="submit" class="rounded-lg bg-primary-600 px-4 py-2 text-sm font-semibold text-white hover:bg-primary-700">Save appointment</button>
		</div>
	</form>
</section>
