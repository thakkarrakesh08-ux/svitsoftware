<script lang="ts">
	import { page } from '$app/state';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	function statusLabel(value: string) {
		return value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
	}
</script>

<svelte:head>
	<title>HOD Appointment Recommendations | SVIT CAMPUS360</title>
</svelte:head>

<section class="mx-auto max-w-6xl space-y-6 p-6">
	<header>
		<p class="text-sm font-semibold uppercase tracking-wide text-primary-700">Principal Review</p>
		<h1 class="mt-1 text-2xl font-bold text-gray-900">HOD Appointment Recommendations</h1>
		<p class="mt-1 text-sm text-gray-600">Review pending HOD appointments for your college. A recommendation does not activate the HOD role.</p>
	</header>

	{#if form?.error}
		<div class="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert">{form.error}</div>
	{:else if page.url.searchParams.get('success') === 'recommended'}
		<div class="rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-800" role="status">Recommendation recorded for University Admin approval.</div>
	{/if}

	{#if data.appointments.length}
		<div class="space-y-4">
			{#each data.appointments as appointment (appointment.id)}
				{@const faculty = data.options.faculty.find((person) => person.facultyProfileId === appointment.faculty_profile_id) ?? data.options.faculty.find((person) => person.userId === appointment.user_id)}
				{@const department = data.options.departments.find((item) => item.id === appointment.department_id)}
				<article class="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
					<div class="flex flex-wrap justify-between gap-3">
						<div>
							<h2 class="font-semibold text-gray-900">{faculty?.fullName ?? 'Faculty record unavailable'}</h2>
							<p class="text-sm text-gray-600">{faculty?.employeeCode ?? 'No employee code'} · {department?.department_name ?? 'Department unavailable'}</p>
							<p class="mt-2 text-sm text-gray-700">{statusLabel(appointment.appointment_type)} · {appointment.start_date} to {appointment.end_date ?? 'No end date'}</p>
							{#if appointment.cross_department_requested}
								<p class="mt-1 text-sm font-medium text-amber-800">Cross-department approval requested</p>
								{#if appointment.cross_department_reason}<p class="mt-1 text-sm text-gray-600">{appointment.cross_department_reason}</p>{/if}
							{/if}
						</div>
						<span class="h-fit rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-900">{statusLabel(appointment.approval_status)}</span>
					</div>
					<form method="POST" action="?/recommend" class="mt-4 border-t border-gray-100 pt-4">
						<input type="hidden" name="id" value={appointment.id} />
						<label class="block text-sm font-medium text-gray-700">Principal Recommendation / Approval
							<textarea name="recommendation_note" required rows={3} maxlength="2000" class="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2" placeholder="Record the recommendation and relevant approval details."></textarea>
						</label>
						<button type="submit" class="mt-3 rounded-lg bg-primary-600 px-4 py-2 text-sm font-semibold text-white hover:bg-primary-700">Recommend to University Admin</button>
					</form>
				</article>
			{/each}
		</div>
	{:else}
		<div class="rounded-xl border border-gray-200 bg-white p-8 text-center text-sm text-gray-600">There are no pending appointments requiring your recommendation.</div>
	{/if}
</section>
