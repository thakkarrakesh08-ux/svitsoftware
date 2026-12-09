<script lang="ts">
	import AcademicFormView from '../../../../../../lib/AcademicFormView.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<AcademicFormView {data} {form} />
