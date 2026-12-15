<script lang="ts">
	import { untrack } from 'svelte';
	import { Building2, ImagePlus, Landmark, Save } from '@lucide/svelte';

	type UniversityRecord = {
		id: string;
		name: string;
		code: string;
		is_active: boolean;
		logo_path: string | null;
		address_line_1: string | null;
		address_line_2: string | null;
		city: string | null;
		state: string | null;
		country: string | null;
		pin_code: string | null;
		official_email: string | null;
		contact_number: string | null;
		website: string | null;
		establishment_date: string | null;
		description: string | null;
		primary_theme_color: string;
		secondary_theme_color: string;
	};

	let { university, logoUrl, errorMessage }: {
		university: UniversityRecord;
		logoUrl: string | null;
		errorMessage?: string;
	} = $props();

	function normalizeHexColor(value: string | null | undefined, fallback: string) {
		return /^#[0-9A-Fa-f]{6}$/.test(value ?? '') ? (value as string).toUpperCase() : fallback;
	}

	let previewUrl = $state(untrack(() => logoUrl));
	let fileError = $state('');
	let previewName = $state(untrack(() => university.name));
	let primaryColor = $state(untrack(() => normalizeHexColor(university.primary_theme_color, '#142B4A')));
	let secondaryColor = $state(untrack(() => normalizeHexColor(university.secondary_theme_color, '#3D6F9F')));

	function previewImage(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		fileError = '';
		if (!file) return;
		if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
			fileError = 'Choose a PNG, JPG, JPEG, or WebP image.';
			input.value = '';
			return;
		}
		if (file.size > 5 * 1024 * 1024) {
			fileError = 'Logo files must be 5 MB or smaller.';
			input.value = '';
			return;
		}
		if (previewUrl?.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
		previewUrl = URL.createObjectURL(file);
	}

	function updateColor(event: Event, field: 'primary' | 'secondary') {
		const value = (event.currentTarget as HTMLInputElement).value;
		if (field === 'primary') primaryColor = value;
		else secondaryColor = value;
	}

	function confirmStatusChange(event: SubmitEvent) {
		const form = event.currentTarget as HTMLFormElement;
		const status = new FormData(form).get('is_active');
		if (status === 'false' && university.is_active) {
			if (!window.confirm('Deactivate this university? This pauses sign-in for every member.')) {
				event.preventDefault();
			}
		}
	}
</script>

{#if errorMessage}<div class="alert error-banner" role="alert">{errorMessage}</div>{/if}

<form class="college-form" method="POST" action="?/save" enctype="multipart/form-data" onsubmit={confirmStatusChange}>
	<input type="hidden" name="confirm_deactivation" value="true" />
	<section class="panel form-section university-form-section">
		<header class="form-section-heading">
			<span class="form-section-icon"><Landmark size={17} /></span>
			<div><h2>University information</h2><p>Identity, contact details, and official status</p></div>
		</header>
		<div class="fields-grid">
			<label class="form-field"><span>University name <b>*</b></span><input name="name" bind:value={previewName} maxlength="200" minlength="2" required /></label>
			<label class="form-field"><span>University code <b>*</b></span><input name="code" value={university.code} maxlength="32" minlength="2" pattern="[A-Za-z0-9-]+" required autocapitalize="characters" /></label>
			<label class="form-field span-two"><span>Address line 1</span><input name="address_line_1" value={university.address_line_1 ?? ''} maxlength="200" autocomplete="address-line1" /></label>
			<label class="form-field span-two"><span>Address line 2</span><input name="address_line_2" value={university.address_line_2 ?? ''} maxlength="200" autocomplete="address-line2" /></label>
			<label class="form-field"><span>City</span><input name="city" value={university.city ?? ''} maxlength="100" /></label>
			<label class="form-field"><span>State / province</span><input name="state" value={university.state ?? ''} maxlength="100" /></label>
			<label class="form-field"><span>Country</span><input name="country" value={university.country ?? ''} maxlength="100" /></label>
			<label class="form-field"><span>PIN / postal code</span><input name="pin_code" value={university.pin_code ?? ''} maxlength="16" pattern="[A-Za-z0-9 -]+" /></label>
			<label class="form-field"><span>Official email</span><input name="official_email" value={university.official_email ?? ''} type="email" maxlength="254" /></label>
			<label class="form-field"><span>Contact number</span><input name="contact_number" value={university.contact_number ?? ''} maxlength="30" pattern="[+0-9(). -]*" /></label>
			<label class="form-field"><span>Website</span><input name="website" value={university.website ?? ''} type="url" maxlength="2048" placeholder="https://example.edu" /></label>
			<label class="form-field"><span>Establishment date</span><input name="establishment_date" type="date" value={university.establishment_date ?? ''} /></label>
			<label class="form-field span-two"><span>Description</span><textarea name="description" rows="4" maxlength="4000">{university.description ?? ''}</textarea></label>
			<label class="form-field"><span>University status</span><select name="is_active" value={String(university.is_active)}><option value="true">Active</option><option value="false">Inactive</option></select><small>Deactivation pauses access for all members in this university.</small></label>
		</div>
	</section>

	<section class="panel form-section">
		<header class="form-section-heading">
			<span class="form-section-icon"><ImagePlus size={17} /></span>
			<div><h2>Branding and theme</h2><p>Logo preview and workspace colors</p></div>
		</header>
		<div class="branding-preview" style={`--college-primary:${primaryColor};--college-secondary:${secondaryColor}`}>
			<div class="preview-brand">
				{#if previewUrl}<img src={previewUrl} alt="University logo preview" />{:else}<span class="preview-logo-empty"><Building2 size={23} /></span>{/if}
				<span><strong>{previewName || 'University name preview'}</strong><small>{university.code}</small></span>
			</div>
			<div class="preview-bar"></div>
		</div>
		<div class="fields-grid">
			<label class="form-field span-two"><span>University logo</span><input name="logo" type="file" accept="image/png,image/jpeg,image/webp" onchange={previewImage} /><small>PNG, JPG, JPEG, or WebP. Maximum 5 MB. Private university storage.</small></label>
			{#if university.logo_path}<label class="form-field checkbox-field span-two"><input type="checkbox" name="remove_logo" value="true" /><span>Remove the current logo when saving</span></label>{/if}
			{#if fileError}<p class="field-error span-two" role="alert">{fileError}</p>{/if}
			<label class="form-field"><span>Primary theme color</span><span class="color-input-row"><input type="color" name="primary_theme_color" value={primaryColor} oninput={(event) => updateColor(event, 'primary')} /><input class="color-code" value={primaryColor} aria-label="Primary color value" readonly /></span></label>
			<label class="form-field"><span>Secondary theme color</span><span class="color-input-row"><input type="color" name="secondary_theme_color" value={secondaryColor} oninput={(event) => updateColor(event, 'secondary')} /><input class="color-code" value={secondaryColor} aria-label="Secondary color value" readonly /></span></label>
		</div>
	</section>

	<footer class="form-actions">
		<a class="secondary-button" href="/university">Cancel</a>
		<button class="primary-button" type="submit"><Save size={16} /> Save University Profile</button>
	</footer>
</form>
