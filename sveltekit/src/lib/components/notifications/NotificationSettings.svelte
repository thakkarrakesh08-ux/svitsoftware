<script lang="ts">
	let { data, form }: { data: any; form?: { error?: string; success?: string } | null } = $props();
	let pushMessage = $state('');
	let pushBusy = $state(false);

	const defaultRow = data.rows.find((r: any) => !r.category_id) ?? null;

	function prefValue(categoryId: string | null, key: string, fallback: boolean): boolean {
		const row = data.rows.find((r: any) => r.category_id === categoryId);
		if (row) return Boolean(row[key]);
		if (categoryId === null) {
			const d = data.defaults ?? {};
			const map: Record<string, string> = {
				in_app_enabled: 'in_app',
				email_enabled: 'email',
				sms_enabled: 'sms',
				push_enabled: 'push'
			};
			return Boolean(d[map[key]] ?? fallback);
		}
		return prefValue(null, key, fallback);
	}

	function urlBase64ToUint8Array(base64: string): Uint8Array {
		const padding = '='.repeat((4 - (base64.length % 4)) % 4);
		const b64 = (base64 + padding).replaceAll('-', '+').replaceAll('_', '/');
		const raw = window.atob(b64);
		const out = new Uint8Array(raw.length);
		for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
		return out;
	}

	async function subscribePush() {
		pushBusy = true;
		pushMessage = '';
		try {
			if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
				pushMessage = 'This browser does not support Web Push.';
				return;
			}
			const permission = await Notification.requestPermission();
			if (permission !== 'granted') {
				pushMessage = 'Push permission was not granted.';
				return;
			}
			const keyRes = await fetch('/api/notifications/push/vapid-public-key');
			const keyData = await keyRes.json().catch(() => ({}));
			if (!keyData.publicKey) {
				pushMessage = 'Push is not configured on the server (VAPID_PUBLIC_KEY is not set).';
				return;
			}
			const registration = await navigator.serviceWorker.register('/sw.js');
			const sub = await registration.pushManager.subscribe({
				userVisibleOnly: true,
				applicationServerKey: urlBase64ToUint8Array(keyData.publicKey) as BufferSource
			});
			const res = await fetch('/api/notifications/push/subscribe', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(sub.toJSON())
			});
			pushMessage = res.ok ? 'Push notifications enabled for this device.' : 'Failed to register push subscription.';
		} catch (e) {
			pushMessage = e instanceof Error ? e.message : 'Push subscription failed';
		} finally {
			pushBusy = false;
		}
	}

	async function revokePush(endpoint: string) {
		pushBusy = true;
		try {
			await fetch('/api/notifications/push/revoke', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ endpoint })
			});
			pushMessage = 'Push subscription revoked.';
			location.reload();
		} finally {
			pushBusy = false;
		}
	}
</script>

{#if form?.error}<div class="alert">{form.error}</div>{/if}
{#if form?.success}<div class="alert success">{form.success}</div>{/if}

<header class="page-heading">
	<div>
		<p class="eyebrow">Communication</p>
		<h1>Notification settings</h1>
		<p>Channel and category preferences. Mandatory security and critical institutional notifications follow university policy and cannot be disabled here.</p>
	</div>
	<a class="secondary-button" href="/notifications">Back to notifications</a>
</header>

<div class="settings-grid">
	<section class="panel form-panel">
		<h2>Default preferences</h2>
		<p>Applies to all categories unless overridden below.</p>
		<form method="POST" action="?/savePreference" class="form-stack">
			<input type="hidden" name="category_id" value="" />
			<label><span><input type="checkbox" name="in_app" checked={prefValue(null, 'in_app_enabled', true)} /> In-app notifications</span></label>
			<label><span><input type="checkbox" name="email" checked={prefValue(null, 'email_enabled', true)} /> Email notifications</span></label>
			<label><span><input type="checkbox" name="sms" checked={prefValue(null, 'sms_enabled', false)} /> SMS notifications</span></label>
			<label><span><input type="checkbox" name="push" checked={prefValue(null, 'push_enabled', true)} /> Push notifications</span></label>
			<label><span><input type="checkbox" name="quiet_enabled" checked={Boolean(defaultRow?.quiet_hours_enabled)} /> Quiet hours</span></label>
			<label>Quiet from<input type="time" name="quiet_start" value={defaultRow?.quiet_hours_start ?? ''} /></label>
			<label>Quiet until<input type="time" name="quiet_end" value={defaultRow?.quiet_hours_end ?? ''} /></label>
			<label>
				Timezone
				<select name="timezone">
					{#each ['Asia/Kolkata', 'UTC', 'Asia/Karachi', 'Asia/Dhaka', 'Asia/Dubai', 'Europe/London', 'America/New_York'] as tz (tz)}
						<option value={tz} selected={(defaultRow?.timezone ?? 'Asia/Kolkata') === tz}>{tz}</option>
					{/each}
				</select>
			</label>
			<label>
				Language
				<select name="language">
					<option value="en" selected={(defaultRow?.language ?? 'en') === 'en'}>English</option>
					<option value="gu" selected={defaultRow?.language === 'gu'}>ગુજરાતી (Gujarati)</option>
				</select>
			</label>
			<button class="primary-button" type="submit">Save default preferences</button>
		</form>
	</section>

	<section class="panel">
		<div class="panel-header">
			<div><h2>Category preferences</h2><p>Overrides for individual categories.</p></div>
		</div>
		<div class="panel-body cat-list">
			{#each data.categories as c (c.id)}
				{@const row = data.rows.find((r: any) => r.category_id === c.id)}
				<details class="cat-row">
					<summary>
						<span class="swatch" style="--c: {c.color_code}"></span>
						<strong>{c.category_name}</strong>
						<span class="cat-code">{c.category_code}</span>
						{#if row}<span class="status-pill active">Customised</span>{:else}<span class="status-pill">Default</span>{/if}
					</summary>
					<form method="POST" action="?/savePreference" class="form-stack inline-form">
						<input type="hidden" name="category_id" value={c.id} />
						<label><span><input type="checkbox" name="in_app" checked={prefValue(c.id, 'in_app_enabled', true)} /> In-app</span></label>
						<label><span><input type="checkbox" name="email" checked={prefValue(c.id, 'email_enabled', true)} /> Email</span></label>
						<label><span><input type="checkbox" name="sms" checked={prefValue(c.id, 'sms_enabled', false)} /> SMS</span></label>
						<label><span><input type="checkbox" name="push" checked={prefValue(c.id, 'push_enabled', true)} /> Push</span></label>
						<label><span><input type="checkbox" name="quiet_enabled" checked={Boolean(row?.quiet_hours_enabled)} /> Quiet hours</span></label>
						<label>Quiet from<input type="time" name="quiet_start" value={row?.quiet_hours_start ?? ''} /></label>
						<label>Quiet until<input type="time" name="quiet_end" value={row?.quiet_hours_end ?? ''} /></label>
						<label>Language
							<select name="language">
								<option value="en" selected={(row?.language ?? 'en') === 'en'}>English</option>
								<option value="gu" selected={row?.language === 'gu'}>ગુજરાતી</option>
							</select>
						</label>
						<input type="hidden" name="timezone" value={row?.timezone ?? 'Asia/Kolkata'} />
						<button class="primary-button small" type="submit">Save</button>
					</form>
				</details>
			{:else}
				<p class="empty-note">No categories configured yet.</p>
			{/each}
		</div>
	</section>

	<section class="panel">
		<div class="panel-header">
			<div><h2>Push devices</h2><p>Web Push subscriptions for this account.</p></div>
			<button class="primary-button small" type="button" onclick={subscribePush} disabled={pushBusy}>
				Enable push on this device
			</button>
		</div>
		<div class="panel-body">
			{#if pushMessage}<div class="alert" role="status">{pushMessage}</div>{/if}
			{#if data.pushSubs.length === 0}
				<p class="empty-note">No push subscriptions registered.</p>
			{:else}
				<ul class="device-list">
					{#each data.pushSubs as s (s.id)}
						<li>
							<span class="device-main">
								<strong>{s.is_active ? 'Active' : 'Revoked'}</strong>
								<small>{s.endpoint.slice(0, 64)}… · {new Date(s.created_at).toLocaleDateString()}</small>
							</span>
							{#if s.is_active}
								<button class="secondary-button small" type="button" onclick={() => revokePush(s.endpoint)} disabled={pushBusy}>Revoke</button>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
			<p class="profile-note">Push delivery requires the server-side VAPID configuration described in the Phase 16 report. Revoked or expired subscriptions are deactivated automatically when the push service rejects them.</p>
		</div>
	</section>
</div>

<style>
	.settings-grid {
		display: grid;
		grid-template-columns: minmax(280px, 0.9fr) minmax(0, 1.4fr);
		gap: 16px;
		align-items: start;
	}
	@media (max-width: 900px) {
		.settings-grid {
			grid-template-columns: 1fr;
		}
	}
	.small {
		padding: 6px 11px;
		font-size: 11px;
	}
	.cat-list {
		display: grid;
		gap: 8px;
	}
	.cat-row {
		border: 1px solid #edf0f5;
		border-radius: 10px;
		padding: 10px 12px;
	}
	.cat-row summary {
		display: flex;
		align-items: center;
		gap: 9px;
		cursor: pointer;
		list-style: none;
	}
	.cat-row summary::-webkit-details-marker {
		display: none;
	}
	.swatch {
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--c, #2563eb);
		flex: none;
	}
	.cat-code {
		font-family: monospace;
		font-size: 9px;
		color: #9aa4b2;
	}
	.inline-form {
		margin-top: 12px;
		padding-top: 12px;
		border-top: 1px solid #f1f4f8;
	}
	.device-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 8px;
	}
	.device-list li {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 12px;
		border: 1px solid #edf0f5;
		border-radius: 9px;
		padding: 9px 12px;
	}
	.device-main strong,
	.device-main small {
		display: block;
	}
	.device-main small {
		color: #8490a2;
		font-size: 9px;
		overflow-wrap: anywhere;
	}
	.empty-note {
		color: #7d899a;
		font-size: 11px;
	}
</style>
