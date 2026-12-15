<script lang="ts">
	import { untrack } from 'svelte';
	import { Building2, ImagePlus, Save, ShieldCheck } from '@lucide/svelte';

	type PrincipalOption = { id: string; full_name: string; email: string | null };
	type CollegeFormRecord = {
		id?: string;
		college_name?: string;
		college_code?: string;
		short_name?: string | null;
		college_type?: string | null;
		affiliation_name?: string | null;
		address_line_1?: string | null;
		address_line_2?: string | null;
		city?: string | null;
		district?: string | null;
		state?: string | null;
		country?: string | null;
		pin_code?: string | null;
		official_email?: string | null;
		contact_number?: string | null;
		alternate_contact_number?: string | null;
		website?: string | null;
		primary_theme_color?: string;
		secondary_theme_color?: string;
		principal_user_id?: string | null;
		establishment_date?: string | null;
		is_active?: boolean;
	};

	let {
		mode,
		college,
		logoUrl,
		principals,
		errorMessage
	}: {
		mode: 'create' | 'edit';
		college: CollegeFormRecord;
		logoUrl: string | null;
		principals: PrincipalOption[];
		errorMessage?: string;
	} = $props();

	function normalizeHexColor(value: string | null | undefined, fallback: string) {
		return /^#[0-9A-Fa-f]{6}$/.test(value ?? '') ? (value as string).toUpperCase() : fallback;
	}

	let previewUrl = $state(untrack(() => logoUrl));
	let fileError = $state('');
	let primaryColor = $state(untrack(() => normalizeHexColor(college.primary_theme_color, '#142B4A')));
	let secondaryColor = $state(untrack(() => normalizeHexColor(college.secondary_theme_color, '#3D6F9F')));
	let previewName = $state(untrack(() => college.college_name ?? ''));
	let previewCode = $state(untrack(() => college.college_code ?? ''));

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
</script>

{#if errorMessage}
	<div class="alert error-banner" role="alert">{errorMessage}</div>
{/if}

<form
	class="college-form"
	method="POST"
	action={mode === 'create' ? '?/create' : '?/update'}
	enctype="multipart/form-data"
>
	{#if mode === 'edit'}<input type="hidden" name="id" value={college.id} />{/if}

	<div class="form-section-grid">
		<section class="panel form-section">
			<header class="form-section-heading">
				<span class="form-section-icon"><Building2 size={17} /></span>
				<div><h2>A. Basic information</h2><p>College identity and affiliation</p></div>
			</header>
			<div class="fields-grid">
				<label class="form-field span-two"><span>College name <b>*</b></span><input name="college_name" bind:value={previewName} maxlength="160" minlength="2" required autocomplete="organization" /></label>
				<label class="form-field"><span>College code <b>*</b></span><input name="college_code" bind:value={previewCode} maxlength="32" minlength="2" pattern="[A-Za-z0-9-]+" required autocapitalize="characters" /></label>
				<label class="form-field"><span>Short name</span><input name="short_name" value={college.short_name ?? ''} maxlength="40" /></label>
				<label class="form-field"><span>College type</span><input name="college_type" value={college.college_type ?? ''} maxlength="80" placeholder="Public, private, autonomous…" /></label>
				<label class="form-field"><span>Affiliation</span><input name="affiliation_name" value={college.affiliation_name ?? ''} maxlength="200" /></label>
			</div>
		</section>

		<section class="panel form-section">
			<header class="form-section-heading">
				<span class="form-section-icon"><Building2 size={17} /></span>
				<div><h2>B. Contact information</h2><p>Location and official contact details</p></div>
			</header>
			<div class="fields-grid">
				<label class="form-field span-two"><span>Address line 1</span><input name="address_line_1" value={college.address_line_1 ?? ''} maxlength="200" autocomplete="address-line1" /></label>
				<label class="form-field span-two"><span>Address line 2</span><input name="address_line_2" value={college.address_line_2 ?? ''} maxlength="200" autocomplete="address-line2" /></label>
				<label class="form-field"><span>City</span><input name="city" value={college.city ?? ''} maxlength="100" autocomplete="address-level2" /></label>
				<label class="form-field"><span>District</span><input name="district" value={college.district ?? ''} maxlength="100" /></label>
				<label class="form-field"><span>State / province</span><input name="state" value={college.state ?? ''} maxlength="100" autocomplete="address-level1" /></label>
				<label class="form-field"><span>Country</span><input name="country" value={college.country ?? ''} maxlength="100" autocomplete="country-name" /></label>
				<label class="form-field"><span>PIN / postal code</span><input name="pin_code" value={college.pin_code ?? ''} maxlength="16" pattern="[A-Za-z0-9 -]+" autocomplete="postal-code" /></label>
				<label class="form-field"><span>Official email</span><input name="official_email" value={college.official_email ?? ''} type="email" maxlength="254" autocomplete="email" /></label>
				<label class="form-field"><span>Contact number</span><input name="contact_number" value={college.contact_number ?? ''} maxlength="30" pattern="[+0-9(). -]*" autocomplete="tel" /></label>
				<label class="form-field"><span>Alternate contact</span><input name="alternate_contact_number" value={college.alternate_contact_number ?? ''} maxlength="30" pattern="[+0-9(). -]*" /></label>
				<label class="form-field span-two"><span>Website</span><input name="website" value={college.website ?? ''} type="url" maxlength="2048" placeholder="https://example.edu" /></label>
			</div>
		</section>

		<section class="panel form-section">
			<header class="form-section-heading">
				<span class="form-section-icon"><ImagePlus size={17} /></span>
				<div><h2>C. Branding</h2><p>Private logo and college-specific colors</p></div>
			</header>
			<div class="branding-preview" style={`--college-primary:${primaryColor};--college-secondary:${secondaryColor}`}>
				<div class="preview-brand">
					{#if previewUrl}<img src={previewUrl} alt="College logo preview" />{:else}<span class="preview-logo-empty"><Building2 size={23} /></span>{/if}
					<span><strong>{previewName || 'College name preview'}</strong><small>{previewCode || 'COLLEGE CODE'}</small></span>
				</div>
				<div class="preview-bar"></div>
			</div>
			<div class="fields-grid">
				<label class="form-field span-two"><span>College logo</span><input name="logo" type="file" accept="image/png,image/jpeg,image/webp" onchange={previewImage} aria-describedby="logo-help" /><small id="logo-help">PNG, JPG, JPEG, or WebP. Maximum 5 MB. Private university storage.</small></label>
				{#if mode === 'edit' && logoUrl}
					<label class="form-field checkbox-field span-two"><input type="checkbox" name="remove_logo" value="true" /><span>Remove the current logo when saving</span></label>
				{/if}
				{#if fileError}<p class="field-error span-two" role="alert">{fileError}</p>{/if}
				<label class="form-field"><span>Primary theme color</span><span class="color-input-row"><input type="color" name="primary_theme_color" value={primaryColor} oninput={(event) => updateColor(event, 'primary')} /><input class="color-code" value={primaryColor} aria-label="Primary color value" readonly /></span></label>
				<label class="form-field"><span>Secondary theme color</span><span class="color-input-row"><input type="color" name="secondary_theme_color" value={secondaryColor} oninput={(event) => updateColor(event, 'secondary')} /><input class="color-code" value={secondaryColor} aria-label="Secondary color value" readonly /></span></label>
			</div>
		</section>

		<section class="panel form-section">
			<header class="form-section-heading">
				<span class="form-section-icon"><ShieldCheck size={17} /></span>
				<div><h2>D. Administration</h2><p>Principal mapping and institution lifecycle</p></div>
			</header>
			<div class="fields-grid">
				<label class="form-field span-two">
					<span>Principal</span>
					<select name="principal_user_id" value={college.principal_user_id ?? ''}>
						<option value="">No Principal assigned</option>
						{#each principals as principal (principal.id)}
							<option value={principal.id}>{principal.full_name}{principal.email ? ` · ${principal.email}` : ''}</option>
						{/each}
					</select>
					<small>Only active Principal memberships assigned to this college are listed. No account is created here.</small>
				</label>
				<label class="form-field"><span>Establishment date</span><input name="establishment_date" type="date" value={college.establishment_date ?? ''} /></label>
				<label class="form-field"><span>College status</span><select name="is_active" value={String(college.is_active ?? true)}><option value="true">Active</option><option value="false">Inactive</option></select></label>
			</div>
		</section>
	</div>

	<footer class="form-actions">
		<a class="secondary-button" href={mode === 'create' ? '/admin/colleges' : `/admin/colleges/${college.id}`}>Cancel</a>
		<button class="primary-button" type="submit"><Save size={16} />{mode === 'create' ? 'Create College' : 'Save Changes'}</button>
	</footer>
</form>
