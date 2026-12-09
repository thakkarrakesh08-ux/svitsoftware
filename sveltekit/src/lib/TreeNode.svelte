<script lang="ts">
	import { ChevronDown, ChevronRight, ExternalLink } from '@lucide/svelte';
	import Self from './TreeNode.svelte';
	import type { AcademicTreeNode } from '#lib/server/academic-management';

	let {
		node,
		depth = 0
	}: {
		node: AcademicTreeNode;
		depth?: number;
	} = $props();

	let open = $state(initialOpen());

	function initialOpen() {
		return depth < 2;
	}
</script>

<li class="tree-node">
	<div class="tree-row" style={`--tree-depth:${depth}`}>
		{#if node.children.length}
			<button class="tree-toggle" type="button" aria-expanded={open} onclick={() => (open = !open)}>
				{#if open}<ChevronDown size={15} />{:else}<ChevronRight size={15} />{/if}
				<span class="sr-only">{open ? 'Collapse' : 'Expand'} {node.label}</span>
			</button>
		{:else}
			<span class="tree-spacer"></span>
		{/if}
		<a class="tree-label" href={node.href}>
			<span class="tree-copy">
				<strong>{node.label}</strong>
				{#if node.sublabel}<small>{node.sublabel}</small>{/if}
			</span>
			<span class:active={node.isActive} class:inactive={!node.isActive} class="status-pill">{node.isActive ? 'Active' : 'Inactive'}</span>
			<ExternalLink size={13} class="tree-link-icon" />
		</a>
	</div>
	{#if open && node.children.length}
		<ul class="tree-children">
			{#each node.children as child (child.id)}
				<Self node={child} depth={depth + 1} />
			{/each}
		</ul>
	{/if}
</li>
