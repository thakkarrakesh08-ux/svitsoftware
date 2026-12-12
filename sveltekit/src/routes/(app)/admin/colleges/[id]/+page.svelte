<script lang="ts">
	import { Activity, ArrowLeft, Building2, Clock3, Edit3, Power, ShieldCheck } from '@lucide/svelte';
	import { page } from '$app/state';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	function formatDate(value: string) {
		return new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
	}

	function describeAudit(changes: Record<string, unknown>) {
		const before = changes.before as Record<string, unknown> | null;
		const after = changes.after as Record<string, unknown> | null;
		if (!before && after) return 'College record created.';
		if (before && !after) return 'College record deleted.';
		const keys = ['college_name', 'college_code', 'is_active', 'principal_user_id', 'logo_path', 'primary_theme_color', 'secondary_theme_color'];
		const changed = keys.filter((key) => before?.[key] !== after?.[key]);
		return changed.length ? `Changed ${changed.map((key) => key.replaceAll('_', ' ')).join(', ')}.` : 'College details updated.';
	}

	let successMessage = $derived(page.url.searchParams.get('success'));
</script>

<svelte:head><title>{data.college.college_name} | SVIT CAMPUS360</title></svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">COLLEGE MANAGEMENT</p>
		<h1>{data.college.college_name}</h1>
		<p>College record, branding and administrative history.</p>
	</div>
	<div class="heading-actions">
		<a class="secondary-button" href="/admin/colleges"><ArrowLeft size={15} /> Colleges</a>
		<a class="primary-button" href={`/admin/colleges/${data.college.id}/edit`}><Edit3 size={15} /> Edit college</a>
	</div>
</section>

{#if successMessage}
	<div class="success error-banner" role="status">
		{successMessage === 'activated' ? 'College activated.' : successMessage === 'created' ? 'College created successfully.' : 'College deactivated.'}
	</div>
{/if}

<section class="college-detail-grid">
	<article class="panel college-overview" style={data.theme.style}>
		<div class="detail-branding">
			{#if data.logoUrl}<img src={data.logoUrl} alt={`${data.college.college_name} logo`} />{:else}<span class="preview-logo-empty"><Building2 size={26} /></span>{/if}
			<div><p class="eyebrow">COLLEGE PROFILE</p><h2>{data.college.college_name}</h2><span class="code-text">{data.college.college_code}</span></div>
			<span class:active={data.college.is_active} class:inactive={!data.college.is_active} class="status-pill">{data.college.is_active ? 'Active' : 'Inactive'}</span>
		</div>
		<div class="detail-theme-bar" style={`background:linear-gradient(90deg,${data.college.primary_theme_color},${data.college.secondary_theme_color})`}></div>
		<div class="detail-fields">
			<div><small>Short name</small><strong>{data.college.short_name ?? '—'}</strong></div>
			<div><small>College type</small><strong>{data.college.college_type ?? '—'}</strong></div>
			<div><small>Affiliation</small><strong>{data.college.affiliation_name ?? '—'}</strong></div>
			<div><small>Principal</small><strong>{data.principal?.full_name ?? 'Not assigned'}</strong>{#if data.principal?.email}<small>{data.principal.email}</small>{/if}</div>
			<div><small>Official email</small><strong>{data.college.official_email ?? '—'}</strong></div>
			<div><small>Contact</small><strong>{data.college.contact_number ?? '—'}</strong></div>
			<div><small>Alternate contact</small><strong>{data.college.alternate_contact_number ?? '—'}</strong></div>
			<div><small>Website</small>{#if data.college.website}<a href={data.college.website} target="_blank" rel="noreferrer">{data.college.website}</a>{:else}<strong>—</strong>{/if}</div>
			<div><small>Address</small><strong>{[data.college.address_line_1, data.college.address_line_2, data.college.city, data.college.district, data.college.state, data.college.country, data.college.pin_code].filter(Boolean).join(', ') || '—'}</strong></div>
			<div><small>Establishment date</small><strong>{data.college.establishment_date ?? '—'}</strong></div>
			<div><small>Created</small><strong>{formatDate(data.college.created_at)}</strong></div>
			<div><small>Last updated</small><strong>{formatDate(data.college.updated_at)}</strong></div>
		</div>
		<div class="detail-actions">
			<form method="POST" action="/admin/colleges?/setActive" onsubmit={(event) => {
				if (data.college.is_active && !window.confirm(`Deactivate ${data.college.college_name}? Existing academic records will be retained.`)) event.preventDefault();
			}}>
				<input type="hidden" name="id" value={data.college.id} />
				<input type="hidden" name="next_active" value={String(!data.college.is_active)} />
				<input type="hidden" name="return_to" value="detail" />
				<button class:deactivate={data.college.is_active} class="secondary-button" type="submit"><Power size={15} />{data.college.is_active ? 'Deactivate college' : 'Activate college'}</button>
			</form>
			<span class="detail-security"><ShieldCheck size={15} />University-scoped record</span>
		</div>
	</article>

	<article class="panel detail-audit">
		<header class="panel-header"><div><h2>Audit history</h2><p>Latest tracked changes to this college</p></div><Activity size={18} /></header>
		<div class="panel-body">
			{#if data.auditLogs.length}
				<div class="audit-list">
					{#each data.auditLogs as audit (audit.id)}
						<div class="audit-item">
							<span class="audit-dot"><Building2 size={13} /></span>
							<div class="audit-copy"><strong>{audit.action} · College</strong><small>{describeAudit(audit.changes)}</small><small>Actor: {audit.actor_id ?? 'System'}</small></div>
							<time><Clock3 size={12} />{formatDate(audit.created_at)}</time>
						</div>
					{/each}
				</div>
			{:else}
				<div class="empty-state"><strong>No history available</strong>College edits and status changes will be recorded here.</div>
			{/if}
		</div>
	</article>
</section>
