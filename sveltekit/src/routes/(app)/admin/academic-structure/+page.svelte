<script lang="ts">
	import { ArrowUpRight, Download, GitBranch, Plus, Upload } from '@lucide/svelte';
	import TreeNode from '../../../../lib/TreeNode.svelte';
	import { ACADEMIC_ENTITY_ORDER, ACADEMIC_ENTITY_META } from '#lib/academic';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head><title>Academic structure | SVIT CAMPUS360</title></svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">ACADEMIC STRUCTURE</p>
		<h1>College hierarchy</h1>
		<p>College → Department → Programme → Branch → Academic year → Semester → Division → Subjects for {data.university.name}.</p>
	</div>
	<div class="heading-actions">
		<a class="secondary-button" href="/admin/reports/academic-structure"><Download size={15} /> Reports</a>
		<a class="secondary-button" href="/admin/academic-structure/import"><Upload size={15} /> Bulk import</a>
	</div>
</section>

<section class="panel">
	<header class="panel-header">
		<div><h2>Structure explorer</h2><p>Expand nodes to inspect and edit academic records.</p></div>
		<form method="GET" action="/admin/academic-structure" class="inline-filter">
			<label class="sr-only" for="tree-college">College</label>
			<select id="tree-college" name="college_id" onchange={(event) => event.currentTarget.form?.requestSubmit()}>
				{#each data.colleges as college (college.id)}
					<option value={college.id} selected={college.id === data.selectedCollegeId}>{college.label} · {college.code}</option>
				{/each}
			</select>
		</form>
	</header>

	{#if data.tree}
		<ul class="academic-tree">
			<TreeNode node={data.tree} depth={0} />
		</ul>
	{:else}
		<div class="empty-state">
			<strong>No colleges yet</strong>
			Create a college before building departments, programmes and branches.
			<a class="text-link" href="/admin/colleges/new">Add a college</a>
		</div>
	{/if}
</section>

<section class="panel">
	<header class="panel-header">
		<div><h2>Academic masters</h2><p>Jump to any structure level to add or manage records.</p></div>
	</header>
	<div class="module-grid">
		{#each ACADEMIC_ENTITY_ORDER as entity (entity)}
			{@const meta = ACADEMIC_ENTITY_META[entity]}
			<a class="module-card" href={meta.route}>
				<span class="module-icon"><GitBranch size={18} /></span>
				<span>
					<strong>{meta.title}</strong>
					<small>{meta.description}</small>
				</span>
				<ArrowUpRight size={15} />
			</a>
		{/each}
	</div>
	<div class="module-actions">
		<a class="primary-button" href="/admin/departments/new"><Plus size={15} /> Add department</a>
		<a class="secondary-button" href="/admin/programmes/new"><Plus size={15} /> Add programme</a>
		<a class="secondary-button" href="/admin/branches/new"><Plus size={15} /> Add branch</a>
		<a class="secondary-button" href="/admin/subjects/new"><Plus size={15} /> Add subject</a>
	</div>
</section>
