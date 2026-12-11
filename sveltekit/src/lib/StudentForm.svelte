<script lang="ts">
	import { STUDENT_BLOOD_GROUPS, STUDENT_CATEGORIES, STUDENT_GENDERS, STUDENT_STATUSES } from '#lib/students';
	import type { StudentFormOptions } from '#lib/server/students';

	let {
		options,
		values = {},
		submitLabel = 'Save student',
		idValue = ''
	}: {
		options: StudentFormOptions;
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
		<label class="form-field span-two"><span>Full name <b>*</b></span><input name="full_name" required maxlength="160" value={val('full_name')} placeholder="Student full name" /></label>
		<label class="form-field"><span>Date of birth</span><input type="date" name="date_of_birth" value={val('date_of_birth')} /></label>
		<label class="form-field"><span>Gender</span>
			<select name="gender" value={val('gender')}>
				<option value="">—</option>
				{#each STUDENT_GENDERS as gender (gender.value)}<option value={gender.value}>{gender.label}</option>{/each}
			</select>
		</label>
		<label class="form-field"><span>Blood group</span>
			<select name="blood_group" value={val('blood_group')}>
				<option value="">—</option>
				{#each STUDENT_BLOOD_GROUPS as group (group)}<option value={group}>{group}</option>{/each}
			</select>
		</label>
		<label class="form-field"><span>Category</span>
			<select name="category" value={val('category')}>
				<option value="">—</option>
				{#each STUDENT_CATEGORIES as category (category)}<option value={category}>{category}</option>{/each}
			</select>
		</label>
		<label class="form-field"><span>Religion</span><input name="religion" maxlength="80" value={val('religion')} /></label>
		<label class="form-field"><span>Nationality</span><input name="nationality" maxlength="80" value={val('nationality')} placeholder="Indian" /></label>
		<label class="form-field"><span>Aadhaar number</span><input name="aadhaar_number" maxlength="20" value={val('aadhaar_number')} placeholder="Optional" /></label>
		<label class="form-field"><span>Personal email</span><input type="email" name="personal_email" value={val('personal_email')} /></label>
		<label class="form-field"><span>Mobile number</span><input name="mobile_number" maxlength="30" value={val('mobile_number')} /></label>
		<label class="form-field"><span>Alternate mobile</span><input name="alternate_mobile" maxlength="30" value={val('alternate_mobile')} /></label>
		<label class="form-field"><span>Photo (PNG/JPEG/WebP, max 5 MB)</span><input type="file" name="photo" accept="image/png,image/jpeg,image/webp" /></label>
	</div>
</section>

<section class="form-section panel">
	<div class="form-section-heading"><div><h2>Academic placement</h2></div></div>
	<div class="fields-grid">
		<label class="form-field"><span>College <b>*</b></span>
			<select name="college_id" required value={val('college_id')}>
				<option value="">Select college…</option>
				{#each options.colleges as option (option.id)}<option value={option.id}>{option.label} ({option.code})</option>{/each}
			</select>
		</label>
		<label class="form-field"><span>Department</span>
			<select name="department_id" value={val('department_id')}>
				<option value="">—</option>
				{#each options.departments as option (option.id)}<option value={option.id}>{option.label} ({option.code})</option>{/each}
			</select>
		</label>
		<label class="form-field"><span>Programme</span>
			<select name="programme_id" value={val('programme_id')}>
				<option value="">—</option>
				{#each options.programmes as option (option.id)}<option value={option.id}>{option.label} ({option.code})</option>{/each}
			</select>
		</label>
		<label class="form-field"><span>Branch <b>*</b></span>
			<select name="branch_id" required value={val('branch_id')}>
				<option value="">Select branch…</option>
				{#each options.branches as option (option.id)}<option value={option.id}>{option.label} ({option.code})</option>{/each}
			</select>
		</label>
		<label class="form-field"><span>Current semester</span>
			<select name="current_semester_id" value={val('current_semester_id')}>
				<option value="">—</option>
				{#each options.semesters as option (option.id)}<option value={option.id}>{option.label} ({option.code})</option>{/each}
			</select>
		</label>
		<label class="form-field"><span>Current division</span>
			<select name="current_division_id" value={val('current_division_id')}>
				<option value="">—</option>
				{#each options.divisions as option (option.id)}<option value={option.id}>{option.label} ({option.code})</option>{/each}
			</select>
		</label>
		<label class="form-field"><span>Academic year</span>
			<select name="academic_year_id" value={val('academic_year_id')}>
				<option value="">—</option>
				{#each options.academicYears as option (option.id)}<option value={option.id}>{option.label}</option>{/each}
			</select>
		</label>
		<label class="form-field"><span>Status</span>
			<select name="status" value={val('status') || 'active'}>
				{#each STUDENT_STATUSES as status (status.value)}<option value={status.value}>{status.label}</option>{/each}
			</select>
		</label>
	</div>
</section>

<section class="form-section panel">
	<div class="form-section-heading"><div><h2>Admission &amp; identifiers</h2></div></div>
	<div class="fields-grid">
		<label class="form-field"><span>Roll number <b>*</b></span><input name="roll_number" required maxlength="40" value={val('roll_number')} /></label>
		<label class="form-field"><span>Enrollment number</span><input name="enrollment_number" maxlength="60" value={val('enrollment_number')} /></label>
		<label class="form-field"><span>Student code</span><input name="student_code" maxlength="40" value={val('student_code')} placeholder="Auto-generated if blank" /></label>
		<label class="form-field"><span>Admission date</span><input type="date" name="admission_date" value={val('admission_date')} /></label>
		<label class="form-field"><span>Admission year</span><input type="number" name="admission_year" min="1900" max="2200" value={val('admission_year')} /></label>
		<label class="form-field span-two"><span>Remarks</span><textarea name="remarks" rows="3" maxlength="2000" value={val('remarks')}></textarea></label>
	</div>
</section>

<div class="form-actions">
	<a class="secondary-button" href="/admin/students">Cancel</a>
	<button class="primary-button" type="submit">{submitLabel}</button>
</div>
