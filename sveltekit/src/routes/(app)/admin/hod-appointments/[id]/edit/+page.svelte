<script lang="ts">
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const appointment = data.appointment;
</script>

<svelte:head>
	<title>Edit HOD Appointment | SVIT CAMPUS360</title>
</svelte:head>

<section class="mx-auto max-w-3xl space-y-6 p-6">
	<header>
		<a href={`/admin/hod-appointments/${appointment.id}`} class="text-sm font-medium text-primary-700 hover:underline">← Appointment details</a>
		<h1 class="mt-2 text-2xl font-bold text-gray-900">Edit HOD Appointment</h1>
		<p class="mt-1 text-sm text-gray-600">Only draft or pending appointments may be edited. Active and historical records remain immutable.</p>
	</header>

	{#if form?.error}
		<div class="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert">{form.error}</div>
	{/if}

	<form method="POST" action="?/update" enctype="multipart/form-data" class="space-y-5 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
		<input type="hidden" name="id" value={appointment.id} />
		<input type="hidden" name="college_id" value={appointment.college_id} />
		<input type="hidden" name="department_id" value={appointment.department_id} />
		<input type="hidden" name="faculty_reference" value={appointment.faculty_profile_id ?? `user:${appointment.user_id}`} />
		<input type="hidden" name="cross_department_requested" value={String(appointment.cross_department_requested)} />
		<input type="hidden" name="cross_department_reason" value={appointment.cross_department_reason ?? ''} />
		<input type="hidden" name="parent_appointment_id" value={appointment.parent_appointment_id ?? ''} />
		<input type="hidden" name="change_type" value={appointment.change_type} />

		<div class="rounded-lg bg-gray-50 p-4 text-sm text-gray-700">
			<strong>{data.options.faculty.find((person) => person.facultyProfileId === appointment.faculty_profile_id)?.fullName ?? data.options.faculty.find((person) => person.userId === appointment.user_id)?.fullName ?? 'Faculty record unavailable'}</strong>
			<p>{data.options.colleges.find((college) => college.id === appointment.college_id)?.college_name ?? '—'} · {data.options.departments.find((department) => department.id === appointment.department_id)?.department_name ?? '—'}</p>
		</div>

		<label class="block text-sm font-medium text-gray-700">Appointment Type
			<select name="appointment_type" value={appointment.appointment_type} required class="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2">
				<option value="regular">Regular</option>
				<option value="acting">Acting</option>
				<option value="in_charge">In-charge</option>
				<option value="temporary">Temporary</option>
			</select>
		</label>
		<div class="grid gap-4 sm:grid-cols-2">
			<label class="block text-sm font-medium text-gray-700">Start Date
				<input type="date" name="start_date" value={appointment.start_date} required class="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2" />
			</label>
			<label class="block text-sm font-medium text-gray-700">End Date
				<input type="date" name="end_date" value={appointment.end_date ?? ''} class="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2" />
			</label>
		</div>
		<label class="block text-sm font-medium text-gray-700">Primary HOD
			<select name="is_primary" value={String(appointment.is_primary)} required class="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2">
				<option value="true">Yes</option>
				<option value="false">No</option>
			</select>
		</label>
		<label class="block text-sm font-medium text-gray-700">Appointment Order Number
			<input name="appointment_order_number" value={appointment.appointment_order_number ?? ''} maxlength="120" class="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2" />
		</label>
		<label class="block text-sm font-medium text-gray-700">Replace appointment order document (optional)
			<input type="file" name="appointment_document" accept="application/pdf,image/jpeg,image/png" class="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2" />
		</label>
		<label class="block text-sm font-medium text-gray-700">Status
			<select name="approval_status" value={appointment.approval_status} required class="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2">
				<option value="draft">Draft</option>
				<option value="pending_approval">Pending Approval</option>
			</select>
		</label>

		<div class="flex justify-end gap-3 border-t border-gray-200 pt-4">
			<a href={`/admin/hod-appointments/${appointment.id}`} class="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700">Cancel</a>
			<button type="submit" class="rounded-lg bg-primary-600 px-4 py-2 text-sm font-semibold text-white hover:bg-primary-700">Save changes</button>
		</div>
	</form>
</section>
