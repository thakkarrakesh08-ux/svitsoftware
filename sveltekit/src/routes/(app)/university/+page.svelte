<script lang="ts">
	import { Activity, Building2, Clock3, Landmark, ShieldCheck, TriangleAlert, Trash2 } from '@lucide/svelte';
	import { page } from '$app/state';
	import UniversityForm from '../../../lib/UniversityForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let successMessage = $derived(page.url.searchParams.get('success'));
	let warningMessage = $derived(page.url.searchParams.get('warning'));
	let deleteName = $state('');

	function confirmDelete(event: SubmitEvent) {
		if (deleteName.trim() !== data.university.name) {
			event.preventDefault();
			return;
		}
		if (!window.confirm(`Permanently delete ${data.university.name}? This cannot be undone.`)) {
			event.preventDefault();
		}
	}

	function formatDate(value: string) {
		return new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
	}

	function summarize(changes: Record<string, unknown>) {
		const before = changes.before as Record<string, unknown> | null;
		const after = changes.after as Record<string, unknown> | null;
		if (!before && after) return 'University profile created.';
		if (before && !after) return 'University profile deleted.';
		const keys = ['name', 'code', 'is_active', 'logo_path', 'primary_theme_color', 'secondary_theme_color', 'city', 'official_email'];
		const changed = keys.filter((key) => before?.[key] !== after?.[key]);
		return changed.length ? `Changed ${changed.map((key) => key.replaceAll('_', ' ')).join(', ')}.` : 'University profile updated.';
	}
</script>

<svelte:head><title>University profile | SVIT CAMPUS360</title></svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">TENANT PROFILE</p>
		<h1>University profile</h1>
		<p>Institution identity, contact details, theme and administrative history.</p>
	</div>
</section>

{#if form?.error}
	<div class="alert error-banner" role="alert">{form.error}</div>
{:else if successMessage === 'updated'}
	<div class="success error-banner" role="status">University profile saved successfully.</div>
{/if}
{#if warningMessage === 'logo-cleanup'}
	<div class="alert error-banner" role="status">Profile saved, but an older private logo needs manual cleanup from Supabase Storage.</div>
{/if}

<section class="panel university-summary-panel">
	<header class="panel-header"><div><h2>Profile summary</h2><p>Current university workspace</p></div><ShieldCheck size={18} color="#19846c" /></header>
	<div class="panel-body university-summary-layout">
		<div class="university-identity">
			{#if data.logoUrl}<img src={data.logoUrl} alt={`${data.university.name} logo`} />{:else}<span class="college-symbol"><Landmark size={22} /></span>{/if}
			<div><strong>{data.university.name}</strong><small>{data.university.code}</small></div>
		</div>
		<div class="university-summary">
			<div class="summary-row"><span>Status</span><span class:active={data.university.is_active} class:inactive={!data.university.is_active} class="status-pill">{data.university.is_active ? 'Active' : 'Inactive'}</span></div>
			<div class="summary-row"><span>Registered colleges</span><strong>{data.collegeCount.toLocaleString()}</strong></div>
			<div class="summary-row"><span>Location</span><strong>{[data.university.city, data.university.state, data.university.country].filter(Boolean).join(', ') || 'Not provided'}</strong></div>
			<div class="summary-row"><span>Official email</span><strong>{data.university.official_email ?? 'Not provided'}</strong></div>
		</div>
	</div>
</section>

<section class="university-edit-section">
	<div class="section-heading"><span class="form-section-icon"><Building2 size={17} /></span><div><h2>Edit university profile</h2><p>Changes are restricted to this university's Super Admin.</p></div></div>
	<UniversityForm university={data.university} logoUrl={data.logoUrl} errorMessage={undefined} />
</section>

<section class="panel danger-zone-panel">
	<header class="panel-header">
		<div>
			<h2>Delete university profile</h2>
			<p>Permanently removes this university and its tenant data. This cannot be undone.</p>
		</div>
		<TriangleAlert size={18} color="#b42318" />
	</header>
	<div class="panel-body">
		<div class="danger-zone-copy">
			<p><strong>Before deleting:</strong> make sure you have exported any records you need. Deleting the university removes its colleges, memberships, and scoped records that depend on it.</p>
			<p>Type <strong>{data.university.name}</strong> to confirm.</p>
		</div>
		<form class="danger-zone-form" method="POST" action="?/delete" onsubmit={confirmDelete}>
			<label class="form-field">
				<span>University name confirmation</span>
				<input name="confirm_name" bind:value={deleteName} autocomplete="off" spellcheck="false" placeholder={data.university.name} required />
			</label>
			<button class="danger-button" type="submit" disabled={deleteName.trim() !== data.university.name}>
				<Trash2 size={15} /> Delete university profile
			</button>
		</form>
	</div>
</section>

<section class="panel university-audit-panel">
	<header class="panel-header"><div><h2>University profile audit history</h2><p>Append-only history for changes to this university profile</p></div><Activity size={18} color="#4d6e92" /></header>
	<div class="panel-body">
		{#if data.auditLogs.length}
			<div class="audit-list">
				{#each data.auditLogs as audit (audit.id)}
					<article class="audit-item">
						<span class="audit-dot"><Building2 size={14} /></span>
						<div class="audit-copy">
							<strong>{audit.action} · University profile</strong>
							<small>{summarize(audit.changes)}</small>
							<small>Actor: {audit.actor_id ?? 'System'}</small>
						</div>
						<time><Clock3 size={12} />{formatDate(audit.created_at)}</time>
					</article>
				{/each}
			</div>
		{:else}
			<div class="empty-state"><strong>No profile changes recorded</strong>University profile updates will appear here.</div>
		{/if}
	</div>
</section>
