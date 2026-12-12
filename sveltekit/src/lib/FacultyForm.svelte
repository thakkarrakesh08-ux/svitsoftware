<script lang="ts">
	import { FACULTY_STATUSES } from '#lib/faculty';

	let {
		options,
		values = {},
		submitLabel = 'Save faculty',
		idValue = ''
	}: {
		options: {
			colleges: Array<{ id: string; college_name: string }>;
			departments: Array<{ id: string; department_name: string; college_id: string | null }>;
			designations: Array<{ id: string; designation_name: string; designation_code: string }>;
			employmentTypes: Array<{ id: string; employment_type_name: string; employment_type_code: string }>;
		};
		values?: Record<string, string>;
		submitLabel?: string;
		idValue?: string;
	} = $props();

	function val(name: string) {
		return values[name] ?? '';
	}
</script>

{#if idValue}<input type="hidden" name="id" value={idValue} />{/if}

<section class="form-section panel">
	<div class="form-section-heading"><div><h2>Personal details</h2></div></div>
	<div class="fields-grid">
		<label class="form-field"><span>First name <b>*</b></span><input name="first_name" required maxlength="80" value={val('first_name')} /></label>
		<label class="form-field"><span>Middle name</span><input name="middle_name" maxlength="80" value={val('middle_name')} /></label>
		<label class="form-field"><span>Last name</span><input name="last_name" maxlength="80" value={val('last_name')} /></label>
		<label class="form-field"><span>Gender</span>
			<select name="gender" value={val('gender')}>
				<option value="">—</option>
				<option value="male">Male</option><option value="female">Female</option><option value="other">Other</option><option value="prefer_not_to_say">Prefer not to say</option>
			</select>
		</label>
		<label class="form-field"><span>Date of birth</span><input type="date" name="date_of_birth" value={val('date_of_birth')} /></label>
		<label class="form-field"><span>Official email</span><input type="email" name="official_email" value={val('official_email')} /></label>
		<label class="form-field"><span>Personal email</span><input type="email" name="personal_email" value={val('personal_email')} /></label>
		<label class="form-field"><span>Mobile number</span><input name="mobile_number" maxlength="30" value={val('mobile_number')} /></label>
		<label class="form-field"><span>Emergency contact name</span><input name="emergency_contact_name" maxlength="120" value={val('emergency_contact_name')} /></label>
		<label class="form-field"><span>Emergency contact number</span><input name="emergency_contact_number" maxlength="30" value={val('emergency_contact_number')} /></label>
	</div>
</section>

<section class="form-section panel">
	<div class="form-section-heading"><div><h2>Employment</h2></div></div>
	<div class="fields-grid">
		<label class="form-field"><span>College <b>*</b></span>
			<select name="college_id" required value={val('college_id')}>
				<option value="">Select college…</option>
				{#each options.colleges as college (college.id)}<option value={college.id}>{college.college_name}</option>{/each}
			</select>
		</label>
		<label class="form-field"><span>Primary department</span>
			<select name="primary_department_id" value={val('primary_department_id')}>
				<option value="">—</option>
				{#each options.departments as department (department.id)}<option value={department.id}>{department.department_name}</option>{/each}
			</select>
		</label>
		<label class="form-field"><span>Employee code</span><input name="employee_code" maxlength="60" value={val('employee_code')} placeholder="Unique within college" /></label>
		<label class="form-field"><span>Status</span>
			<select name="employment_status" value={val('employment_status') || 'Active'}>
				{#each FACULTY_STATUSES as status (status)}<option value={status}>{status}</option>{/each}
			</select>
		</label>
		<label class="form-field"><span>Designation</span>
			<select name="designation_id" value={val('designation_id')}>
				<option value="">—</option>
				{#each options.designations as designation (designation.id)}<option value={designation.id}>{designation.designation_name} ({designation.designation_code})</option>{/each}
			</select>
			{#if !options.designations.length}<small>No designations yet — add one in <a href="#quick-masters">Quick masters</a>.</small>{/if}
		</label>
		<label class="form-field"><span>Employment type</span>
			<select name="employment_type_id" value={val('employment_type_id')}>
				<option value="">—</option>
				{#each options.employmentTypes as type (type.id)}<option value={type.id}>{type.employment_type_name} ({type.employment_type_code})</option>{/each}
			</select>
			{#if !options.employmentTypes.length}<small>No employment types yet — add one in <a href="#quick-masters">Quick masters</a>.</small>{/if}
		</label>
		<label class="form-field"><span>Joining date</span><input type="date" name="joining_date" value={val('joining_date')} /></label>
		<label class="form-field"><span>Confirmation date</span><input type="date" name="confirmation_date" value={val('confirmation_date')} /></label>
		<label class="form-field span-two"><span>Linked login profile UUID (optional)</span><input name="profile_id" value={val('profile_id')} placeholder="Auth user UUID — leave blank if none" /><small>Only set when this faculty member already has a Supabase Auth login profile.</small></label>
	</div>
</section>

<div class="form-actions">
	<a class="secondary-button" href="/admin/faculty">Cancel</a>
	<button class="primary-button" type="submit">{submitLabel}</button>
</div>
