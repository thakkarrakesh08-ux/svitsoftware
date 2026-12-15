<script lang="ts">
	import { Building2, LockKeyhole } from '@lucide/svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head>
	<title>Sign in | SVIT CAMPUS360</title>
	<meta name="description" content="Secure university administrator sign-in." />
</svelte:head>

<main class="auth-page">
	<section class="auth-card">
		<div class="brand-mark"><Building2 size={24} strokeWidth={2.2} /></div>
		<p class="eyebrow">UNIVERSITY MANAGEMENT</p>
		<h1>Welcome back</h1>
		<p class="muted">Sign in with your provisioned Super Admin account.</p>

		{#if data.notice}
			<div class="success" role="status">{data.notice}</div>
		{/if}
		{#if form?.error}
			<div class="alert" role="alert">{form.error}</div>
		{/if}

		<form method="POST" class="form-stack">
			<input type="hidden" name="redirectTo" value={form?.redirectTo ?? data.redirectTo} />
			<label>
				<span>Email address</span>
				<input name="email" type="email" autocomplete="username" required />
			</label>
			<label>
				<span>Password</span>
				<input name="password" type="password" autocomplete="current-password" required />
			</label>
			<button class="primary-button" type="submit">
				<LockKeyhole size={17} /> Sign in
			</button>
		</form>
		<a class="text-link" href="/forgot-password">Forgot your password?</a>
		<p class="auth-footnote">Access is provisioned by your university administrator. Public registration is disabled.</p>
	</section>
</main>
