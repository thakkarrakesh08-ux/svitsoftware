<script lang="ts">
	import { ShieldAlert } from '@lucide/svelte';
</script>

<svelte:head><title>Access unavailable | SVIT CAMPUS360</title></svelte:head>

<main class="auth-page">
	<section class="auth-card">
		<div class="brand-mark warning-mark"><ShieldAlert size={25} /></div>
		<p class="eyebrow">ACCESS CONTROL</p>
		<h1>Access unavailable</h1>
		<p class="muted">
			This account does not have an active Super Admin assignment for an active university.
			Contact your trusted system administrator if you believe this is incorrect.
		</p>
		<a class="primary-button link-button" href="/login">Return to sign in</a>
	</section>
</main>
