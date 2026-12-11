<script lang="ts">
	import { Pencil, Send } from '@lucide/svelte';
	import AssignmentDetail from '../../../../../lib/components/assignments/AssignmentDetail.svelte';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
</script>

{#if data.assignment.status === 'draft'}
	<section class="panel form-section" style="margin-bottom:16px">
		<div class="inline-form">
			<strong>This is a draft — recipients have not been assigned yet.</strong>
			<a class="secondary-button" href="/principal/assignments/{data.assignment.id}/edit"><Pencil size={14} /> Edit draft</a>
			<form method="POST" action="?/publish" onsubmit={(e) => { if (!window.confirm('Publish this assignment to its recipients now?')) e.preventDefault(); }}>
				<button class="primary-button" type="submit"><Send size={14} /> Publish now</button>
			</form>
		</div>
	</section>
{/if}

<AssignmentDetail {data} {form} backHref="/principal/assignments" backLabel="Back to college assignments" managerActions={data.assignment.status === 'published'} />
