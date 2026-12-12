<script lang="ts">
	import { KeyRound } from '@lucide/svelte';
	import type { ActionData } from './$types';

	let { form }: { form: ActionData } = $props();
</script>

<svelte:head><title>Choose a new password | SVIT CAMPUS360</title></svelte:head>

<main class="auth-page">
	<section class="auth-card">
		<div class="brand-mark"><KeyRound size={24} /></div>
		<p class="eyebrow">ACCOUNT RECOVERY</p>
		<h1>Choose a new password</h1>
		<p class="muted">Use at least 12 characters. You will be asked to sign in again after saving.</p>

		{#if form?.error}
			<div class="alert" role="alert">{form.error}</div>
		{/if}

		<form method="POST" class="form-stack">
			<label>
				<span>New password</span>
				<input name="password" type="password" autocomplete="new-password" minlength="12" required />
			</label>
			<label>
				<span>Confirm new password</span>
				<input name="confirmPassword" type="password" autocomplete="new-password" minlength="12" required />
			</label>
			<button class="primary-button" type="submit">Update password</button>
		</form>
	</section>
</main>
