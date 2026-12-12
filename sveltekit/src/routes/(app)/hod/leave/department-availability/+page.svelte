<script lang="ts">
	import { Users } from '@lucide/svelte';
	import { isAbsentOn, isTentativeOn } from '../../../../../lib/shared/leave-utils';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
	const byFaculty = $derived.by(() => {
		const map = new Map<string, any[]>();
		for (const a of data.applications) {
			const list = map.get(a.faculty_id) ?? [];
			list.push(a);
			map.set(a.faculty_id, list);
		}
		return map;
	});
	function dayLabel(iso: string): string {
		return iso.slice(8);
	}
</script>

<svelte:head><title>Department availability | SVIT CAMPUS360</title><meta name="description" content="Who is on leave in your department for a chosen date range." /></svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">HOD · AVAILABILITY</p>
		<h1>Department availability</h1>
		<p><Users size={14} /> {data.peopleCount} faculty member(s) in your department. ● = officially absent (approved), ? = tentative (pending). Staffing cover is planned in the proxy phase.</p>
	</div>
</section>

<section class="panel college-directory" style="margin-bottom:16px">
	<form class="filter-toolbar" method="GET" action="/hod/leave/department-availability" style="border:0">
		<label class="filter-field"><span>From</span> <input type="date" name="from" value={data.from} /></label>
		<label class="filter-field"><span>To</span> <input type="date" name="to" value={data.to} /></label>
		<button class="secondary-button filter-submit" type="submit">Apply</button>
	</form>
</section>

<section class="panel">
	<header class="panel-header"><div><h2>{data.from} to {data.to}</h2><p>Approved leave is official absence; pending leave is tentative only.</p></div></header>
	{#if data.people.length}
		<div class="table-wrap"><table class="manager-table"><thead><tr><th>Faculty</th>{#each data.days as day (day)}<th style="text-align:center">{dayLabel(day)}</th>{/each}</tr></thead><tbody>
			{#each data.people as person (person.id)}
				{@const apps = byFaculty.get(person.id) ?? []}
				<tr>
					<td style="white-space:nowrap">{person.full_name}<small class="cell-subtitle">{person.employee_code ?? ''}</small></td>
					{#each data.days as day (day)}
						<td style="text-align:center">
							{#if apps.some((a: any) => isAbsentOn(a, day))}<span style="color:#b3261e;font-weight:800" title="On approved leave">●</span>
							{:else if apps.some((a: any) => isTentativeOn(a, day))}<span style="color:#9a6b00;font-weight:800" title="Pending leave (tentative)">?</span>
							{:else}<span style="color:#b9c2d0">—</span>{/if}
						</td>
					{/each}
				</tr>
			{/each}
		</tbody></table></div>
	{:else}
		<div class="empty-state"><strong>No faculty in scope</strong>No faculty profiles are linked to your department yet.</div>
	{/if}
</section>
