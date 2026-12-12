<script lang="ts">
	import { ArrowLeft, Mail } from '@lucide/svelte';
	import type { ActionData } from './$types';

	let { form }: { form: ActionData } = $props();
</script>

<svelte:head><title>Reset password | SVIT CAMPUS360</title></svelte:head>

<main class="auth-page">
	<section class="auth-card">
		<a class="back-link" href="/login"><ArrowLeft size={16} /> Back to sign in</a>
		<div class="brand-mark"><Mail size={24} /></div>
		<p class="eyebrow">ACCOUNT RECOVERY</p>
		<h1>Reset your password</h1>
		<p class="muted">We will email a secure reset link to the address on your account.</p>

		{#if form?.error}
			<div class="alert" role="alert">{form.error}</div>
		{:else if form?.sent}
			<div class="success" role="status">If the account exists, a password reset link has been sent.</div>
		{/if}

		<form method="POST" class="form-stack">
			<label>
				<span>Email address</span>
				<input name="email" type="email" autocomplete="email" required />
			</label>
			<button class="primary-button" type="submit">Send reset link</button>
		</form>
	</section>
</main>
