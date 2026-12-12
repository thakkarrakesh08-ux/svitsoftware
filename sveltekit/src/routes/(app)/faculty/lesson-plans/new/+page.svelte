<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/stores';

  let { data }: {
    data: {
      options: {
        colleges: Array<{ id: string; college_name: string; college_code: string; is_active: boolean }>;
        departments: Array<{ id: string; department_name: string; department_code: string }>;
        programmes: Array<{ id: string; programme_name: string; programme_code: string }>;
        branches: Array<{ id: string; branch_name: string; branch_code: string; department_id: string; programme_id: string }>;
        semesters: Array<{ id: string; semester_name: string; semester_number: number; branch_id: string }>;
        academicYears: Array<{ id: string; year_name: string; is_current: boolean }>;
        subjects: Array<{ id: string; subject_name: string; subject_code: string; department_id: string }>;
        faculty: Array<{ id: string; full_name: string; employee_code: string }>;
        allocations: Array<{
          id: string;
          academic_year_id: string;
          department_id: string;
          branch_id: string;
          semester_id: string;
          division_id: string | null;
          subject_id: string;
          allocation_type: string;
        }>;
        templates: Array<any>;
      };
      facultyId: string;
    };
  } = $props();

  // Form state
  let currentStep = 1;
  const totalSteps = 5;

  let formData = {
    // Step 1: Academic Details
    college_id: '',
    department_id: '',
    programme_id: '',
    branch_id: '',
    academic_year_id: '',
    semester_id: '',
    division_id: '',
    subject_id: '',
    faculty_subject_allocation_id: '',
    lesson_plan_template_id: '',

    // Step 2: Subject Details
    lesson_plan_number: '',
    title: '',
    subject_objectives: '',
    course_outcomes: '',
    programme_outcomes: '',
    total_units: 0,
    total_topics: 0,
    planned_lectures: 0,
    planned_hours: 0,

    // Will be populated from allocation
    subject_name_snapshot: '',
    subject_code_snapshot: '',
  };

  let errors: Record<string, string> = {};
  let isSubmitting = false;
  let showPreview = false;

  // Derived filtered options
  let filteredBranches = $derived(
    data.options.branches.filter(b =>
      (!formData.department_id || b.department_id === formData.department_id) &&
      (!formData.programme_id || b.programme_id === formData.programme_id)
    )
  );

  let filteredSemesters = $derived(
    data.options.semesters.filter(s => !formData.branch_id || s.branch_id === formData.branch_id)
  );

  let filteredSubjects = $derived(
    data.options.subjects.filter(s =>
      (!formData.department_id || s.department_id === formData.department_id) &&
      (!formData.branch_id || data.options.branches.find(b => b.id === formData.branch_id)?.department_id === s.department_id)
    )
  );

  let filteredAllocations = $derived(
    data.options.allocations.filter(a =>
      (!formData.academic_year_id || a.academic_year_id === formData.academic_year_id) &&
      (!formData.department_id || a.department_id === formData.department_id) &&
      (!formData.branch_id || a.branch_id === formData.branch_id) &&
      (!formData.semester_id || a.semester_id === formData.semester_id) &&
      (!formData.division_id || a.division_id === formData.division_id) &&
      (!formData.subject_id || a.subject_id === formData.subject_id)
    )
  );

  let selectedAllocation = $derived(
    data.options.allocations.find(a => a.id === formData.faculty_subject_allocation_id)
  );

  let selectedSubject = $derived(
    data.options.subjects.find(s => s.id === formData.subject_id)
  );

  // Auto-populate from allocation selection
  $effect(() => {
    if (formData.faculty_subject_allocation_id && selectedAllocation) {
      formData.academic_year_id = selectedAllocation.academic_year_id;
      formData.department_id = selectedAllocation.department_id;
      formData.branch_id = selectedAllocation.branch_id;
      formData.semester_id = selectedAllocation.semester_id;
      formData.division_id = selectedAllocation.division_id || '';
      formData.subject_id = selectedAllocation.subject_id;
      formData.college_id = data.options.branches.find(b => b.id === selectedAllocation.branch_id)?.college_id || '';
      formData.programme_id = data.options.branches.find(b => b.id === selectedAllocation.branch_id)?.programme_id || '';
    }
  });

  // Auto-populate from subject selection
  $effect(() => {
    if (formData.subject_id && selectedSubject) {
      formData.subject_name_snapshot = selectedSubject.subject_name;
      formData.subject_code_snapshot = selectedSubject.subject_code;
    }
  });

  function validateStep(step: number): boolean {
    errors = {};

    if (step === 1) {
      if (!formData.faculty_subject_allocation_id) errors.faculty_subject_allocation_id = 'Please select a subject allocation';
    } else if (step === 2) {
      if (!formData.lesson_plan_number.trim()) errors.lesson_plan_number = 'Lesson plan number is required';
      if (!formData.title.trim()) errors.title = 'Title is required';
      if (!formData.subject_objectives.trim()) errors.subject_objectives = 'Subject objectives are required';
    } else if (step === 3) {
      if (formData.total_units <= 0) errors.total_units = 'At least one unit is required';
    } else if (step === 4) {
      // Session mapping is optional at creation
    }

    return Object.keys(errors).length === 0;
  }

  function nextStep() {
    if (validateStep(currentStep)) {
      currentStep++;
    }
  }

  function prevStep() {
    if (currentStep > 1) currentStep--;
  }

  async function handleSubmit(action: 'draft' | 'submit' | 'preview') {
    if (!validateStep(currentStep) && action !== 'preview') return;

    isSubmitting = true;

    if (action === 'preview') {
      showPreview = true;
      isSubmitting = false;
      return;
    }

    try {
      const fd = new FormData();
      Object.entries(formData).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') {
          fd.append(key, String(value));
        }
      });
      fd.append('status', action === 'submit' ? 'SUBMITTED' : 'DRAFT');

      const response = await fetch('/faculty/lesson-plans/new', {
        method: 'POST',
        body: fd,
      });

      const result = await response.json();

      if (result.success) {
        if (action === 'submit') {
          goto(`/faculty/lesson-plans/${result.id}?success=submitted`);
        } else {
          goto(`/faculty/lesson-plans/${result.id}/edit?success=draft`);
        }
      } else {
        errors.form = result.error || 'Failed to create lesson plan';
      }
    } catch (e) {
      errors.form = 'An unexpected error occurred';
    } finally {
      isSubmitting = false;
    }
  }

  function formatDateForInput(dateStr: string): string {
    if (!dateStr) return '';
    return dateStr.split('T')[0];
  }
</script>

<div class="max-w-6xl mx-auto space-y-6">
  <!-- Progress Steps -->
  <div class="bg-white rounded-xl shadow-sm border border-gray-200 p-4 sm:p-6">
    <div class="flex items-center">
      {#each Array(totalSteps) as _, i (i)}
        <div class="flex items-center flex-1">
          <div class="flex items-center">
            <div
              class={`
                w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium transition-all
                ${i + 1 < currentStep ? 'bg-green-600 text-white' : ''}
                ${i + 1 === currentStep ? 'bg-primary-600 text-white' : ''}
                ${i + 1 > currentStep ? 'bg-gray-200 text-gray-500' : ''}
              `}
            >
              {#if i + 1 < currentStep}
                <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" />
                </svg>
              {:else}
                {i + 1}
              {/if}
            </div>
            <span class="ml-2 text-sm font-medium text-gray-700 hidden sm:block">
              {['Academic Details', 'Subject Details', 'Units & Topics', 'Timetable Mapping', 'Preview'][i]}
            </span>
          </div>
          {#if i < totalSteps - 1}
            <div
              class="flex-1 h-0.5 mx-2 transition-colors
                ${i + 1 < currentStep ? 'bg-green-600' : 'bg-gray-200'}
              "
            />
          {/if}
        </div>
      {/each}
    </div>
  </div>

  <!-- Form Content -->
  <form class="bg-white rounded-xl shadow-sm border border-gray-200 p-6 space-y-6" on:submit|preventDefault={() => handleSubmit('draft')}>
    {#if errors.form}
      <div class="p-4 bg-red-50 border border-red-200 rounded-lg text-red-700" role="alert">
        {errors.form}
      </div>
    {/if}

    <!-- Step 1: Academic Details -->
    {#if currentStep === 1}
      <div class="space-y-6" data-step="1">
        <h2 class="text-xl font-semibold text-gray-900">Step 1: Academic Details</h2>
        <p class="text-gray-600">Select your subject allocation to auto-populate academic details.</p>

        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <div class="md:col-span-2 lg:col-span-3">
            <label class="block text-sm font-medium text-gray-700 mb-1">Subject Allocation <span class="text-red-500">*</span></label>
            <select
              bind:value={formData.faculty_subject_allocation_id}
              class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-primary-500 bg-white"
              required
            >
              <option value="">Select your subject allocation...</option>
              {#each data.options.allocations as alloc}
                <option value={alloc.id}>
                  {alloc.allocation_type} - {data.options.subjects.find(s => s.id === alloc.subject_id)?.subject_name} ({data.options.subjects.find(s => s.id === alloc.subject_id)?.subject_code})
                  - {data.options.branches.find(b => b.id === alloc.branch_id)?.branch_name}
                  - {data.options.semesters.find(s => s.id === alloc.semester_id)?.semester_name}
                  - {data.options.academicYears.find(y => y.id === alloc.academic_year_id)?.year_name}
                </option>
              {/each}
            </select>
            {#if errors.faculty_subject_allocation_id}
              <p class="mt-1 text-sm text-red-600">{errors.faculty_subject_allocation_id}</p>
            {/if}
          </div>
        </div>

        <!-- Auto-populated fields (read-only display) -->
        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 bg-gray-50 p-4 rounded-lg">
          {#if formData.college_id}
            <div>
              <label class="block text-xs font-medium text-gray-500 uppercase">College</label>
              <p class="text-sm font-medium text-gray-900">{data.options.colleges.find(c => c.id === formData.college_id)?.college_name}</p>
            </div>
          {/if}
          {#if formData.department_id}
            <div>
              <label class="block text-xs font-medium text-gray-500 uppercase">Department</label>
              <p class="text-sm font-medium text-gray-900">{data.options.departments.find(d => d.id === formData.department_id)?.department_name}</p>
            </div>
          {/if}
          {#if formData.programme_id}
            <div>
              <label class="block text-xs font-medium text-gray-500 uppercase">Programme</label>
              <p class="text-sm font-medium text-gray-900">{data.options.programmes.find(p => p.id === formData.programme_id)?.programme_name}</p>
            </div>
          {/if}
          {#if formData.branch_id}
            <div>
              <label class="block text-xs font-medium text-gray-500 uppercase">Branch</label>
              <p class="text-sm font-medium text-gray-900">{data.options.branches.find(b => b.id === formData.branch_id)?.branch_name}</p>
            </div>
          {/if}
          {#if formData.academic_year_id}
            <div>
              <label class="block text-xs font-medium text-gray-500 uppercase">Academic Year</label>
              <p class="text-sm font-medium text-gray-900">{data.options.academicYears.find(y => y.id === formData.academic_year_id)?.year_name}</p>
            </div>
          {/if}
          {#if formData.semester_id}
            <div>
              <label class="block text-xs font-medium text-gray-500 uppercase">Semester</label>
              <p class="text-sm font-medium text-gray-900">{data.options.semesters.find(s => s.id === formData.semester_id)?.semester_name}</p>
            </div>
          {/if}
          {#if formData.division_id}
            <div>
              <label class="block text-xs font-medium text-gray-500 uppercase">Division</label>
              <p class="text-sm font-medium text-gray-900">{data.options.semesters.find(s => s.id === formData.semester_id)?.semester_name}</p>
            </div>
          {/if}
          {#if formData.subject_id}
            <div>
              <label class="block text-xs font-medium text-gray-500 uppercase">Subject</label>
              <p class="text-sm font-medium text-gray-900">{selectedSubject?.subject_name} ({selectedSubject?.subject_code})</p>
            </div>
          {/if}
        </div>

        <!-- Template Selection -->
        <div>
          <label class="block text-sm font-medium text-gray-700 mb-1">Lesson Plan Template</label>
          <select
            bind:value={formData.lesson_plan_template_id}
            class="w-full md:w-1/2 px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-primary-500 bg-white"
          >
            <option value="">Use default template</option>
            {#each data.options.templates as tpl}
              {#if !tpl.subject_id || tpl.subject_id === formData.subject_id}
                <option value={tpl.id}>{tpl.template_name} ({tpl.template_code})</option>
              {/if}
            {/each}
          </select>
        </div>
      </div>
    {/if}

    <!-- Step 2: Subject Details -->
    {#if currentStep === 2}
      <div class="space-y-6" data-step="2">
        <h2 class="text-xl font-semibold text-gray-900">Step 2: Subject Details</h2>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label class="block text-sm font-medium text-gray-700 mb-1">Lesson Plan Number <span class="text-red-500">*</span></label>
            <input
              type="text"
              bind:value={formData.lesson_plan_number}
              class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
              placeholder="e.g., LP-CSE-2024-001"
              required
            />
            {#if errors.lesson_plan_number}
              <p class="mt-1 text-sm text-red-600">{errors.lesson_plan_number}</p>
            {/if}
          </div>

          <div>
            <label class="block text-sm font-medium text-gray-700 mb-1">Subject Code</label>
            <input type="text" value={formData.subject_code_snapshot} readonly class="w-full px-4 py-2 bg-gray-100 border border-gray-300 rounded-lg text-gray-600" />
          </div>
        </div>

        <div>
          <label class="block text-sm font-medium text-gray-700 mb-1">Title <span class="text-red-500">*</span></label>
          <input
            type="text"
            bind:value={formData.title}
            class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
            placeholder="e.g., Advanced Data Structures and Algorithms"
            required
          />
          {#if errors.title}
            <p class="mt-1 text-sm text-red-600">{errors.title}</p>
          {/if}
        </div>

        <div>
          <label class="block text-sm font-medium text-gray-700 mb-1">Subject Objectives <span class="text-red-500">*</span></label>
          <textarea
            bind:value={formData.subject_objectives}
            rows={4}
            class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
            placeholder="List the main objectives of this subject..."
            required
          ></textarea>
          {#if errors.subject_objectives}
            <p class="mt-1 text-sm text-red-600">{errors.subject_objectives}</p>
          {/if}
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label class="block text-sm font-medium text-gray-700 mb-1">Course Outcomes (CO)</label>
            <textarea
              bind:value={formData.course_outcomes}
              rows={4}
              class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
              placeholder="CO1: ...\nCO2: ...\nCO3: ..."
            ></textarea>
          </div>
          <div>
            <label class="block text-sm font-medium text-gray-700 mb-1">Programme Outcomes (PO)</label>
            <textarea
              bind:value={formData.programme_outcomes}
              rows={4}
              class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
              placeholder="PO1: ...\nPO2: ..."
            ></textarea>
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div>
            <label class="block text-sm font-medium text-gray-700 mb-1">Total Units</label>
            <input type="number" bind:value={formData.total_units} min="1" class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-primary-500" />
            {#if errors.total_units}
              <p class="mt-1 text-sm text-red-600">{errors.total_units}</p>
            {/if}
          </div>
          <div>
            <label class="block text-sm font-medium text-gray-700 mb-1">Total Topics</label>
            <input type="number" bind:value={formData.total_topics} min="0" class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-primary-500" />
          </div>
          <div>
            <label class="block text-sm font-medium text-gray-700 mb-1">Planned Lectures</label>
            <input type="number" bind:value={formData.planned_lectures} min="0" class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-primary-500" />
          </div>
          <div>
            <label class="block text-sm font-medium text-gray-700 mb-1">Planned Hours</label>
            <input type="number" bind:value={formData.planned_hours} min="0" step="0.5" class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-primary-500" />
          </div>
        </div>
      </div>
    {/if}

    <!-- Step 3: Units & Topics (Summary - detailed editing in edit page) -->
    {#if currentStep === 3}
      <div class="space-y-6" data-step="3">
        <h2 class="text-xl font-semibold text-gray-900">Step 3: Units & Topics Overview</h2>
        <p class="text-gray-600">Define the unit structure. You can add detailed topics after creating the lesson plan.</p>

        <div class="bg-blue-50 border border-blue-200 rounded-lg p-4">
          <h3 class="font-medium text-blue-900 mb-2">Unit Structure Preview</h3>
          <p class="text-blue-800">Total Units: {formData.total_units || 0} | Total Topics: {formData.total_topics || 0} | Planned Lectures: {formData.planned_lectures || 0}</p>
          <p class="text-sm text-blue-700 mt-2">You can add detailed units, topics, subtopics, learning outcomes, and teaching methods in the edit page after creation.</p>
        </div>

        {#if errors.total_units}
          <p class="text-sm text-red-600">{errors.total_units}</p>
        {/if}
      </div>
    {/if}

    <!-- Step 4: Timetable Mapping (Optional at creation) -->
    {#if currentStep === 4}
      <div class="space-y-6" data-step="4">
        <h2 class="text-xl font-semibold text-gray-900">Step 4: Timetable Mapping (Optional)</h2>
        <p class="text-gray-600">Map lesson plan topics to timetable sessions. This can be done after the lesson plan is created and approved.</p>

        <div class="bg-yellow-50 border border-yellow-200 rounded-lg p-4">
          <h3 class="font-medium text-yellow-900 mb-2">Optional Step</h3>
          <p class="text-yellow-800">You can map timetable sessions after the lesson plan is created. This requires an approved lesson plan and published timetable.</p>
        </div>
      </div>
    {/if}

    <!-- Step 5: Preview -->
    {#if currentStep === 5}
      <div class="space-y-6" data-step="5">
        <h2 class="text-xl font-semibold text-gray-900">Step 5: Preview & Submit</h2>

        <div class="bg-gray-50 rounded-lg p-6 space-y-4 max-h-96 overflow-y-auto">
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
            <div><span class="font-medium text-gray-500">Lesson Plan Number:</span> {formData.lesson_plan_number}</div>
            <div><span class="font-medium text-gray-500">Title:</span> {formData.title}</div>
            <div><span class="font-medium text-gray-500">Subject:</span> {formData.subject_code_snapshot} - {formData.subject_name_snapshot}</div>
            <div><span class="font-medium text-gray-500">Branch:</span> {data.options.branches.find(b => b.id === formData.branch_id)?.branch_name}</div>
            <div><span class="font-medium text-gray-500">Semester:</span> {data.options.semesters.find(s => s.id === formData.semester_id)?.semester_name}</div>
            <div><span class="font-medium text-gray-500">Division:</span> {formData.division_id ? 'Selected' : 'Not specified'}</div>
            <div><span class="font-medium text-gray-500">Academic Year:</span> {data.options.academicYears.find(y => y.id === formData.academic_year_id)?.year_name}</div>
            <div><span class="font-medium text-gray-500">Template:</span> {data.options.templates.find(t => t.id === formData.lesson_plan_template_id)?.template_name || 'Default'}</div>
            <div class="md:col-span-2"><span class="font-medium text-gray-500">Objectives:</span> {formData.subject_objectives}</div>
            <div><span class="font-medium text-gray-500">Total Units:</span> {formData.total_units}</div>
            <div><span class="font-medium text-gray-500">Total Topics:</span> {formData.total_topics}</div>
            <div><span class="font-medium text-gray-500">Planned Lectures:</span> {formData.planned_lectures}</div>
            <div><span class="font-medium text-gray-500">Planned Hours:</span> {formData.planned_hours}</div>
          </div>
        </div>

        <div class="bg-green-50 border border-green-200 rounded-lg p-4">
          <h3 class="font-medium text-green-900 mb-1">Ready to Submit?</h3>
          <p class="text-green-800 text-sm">Review the details above. After submission, the lesson plan will be sent to HOD for approval.</p>
        </div>
      </div>
    {/if}

    <!-- Navigation Buttons -->
    <div class="flex justify-between pt-4 border-t border-gray-200">
      <button
        type="button"
        on:click={prevStep}
        disabled={currentStep === 1}
        class="px-4 py-2 text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50"
      >
        Previous
      </button>

      <div class="flex gap-3">
        {#if currentStep < totalSteps}
          <button type="button" on:click={nextStep} class="px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700">
            Next
          </button>
        {:else}
          <button type="button" on:click={() => handleSubmit('draft')} disabled={isSubmitting} class="px-4 py-2 bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300 disabled:opacity-50">
            Save Draft
          </button>
          <button type="button" on:click={() => handleSubmit('submit')} disabled={isSubmitting} class="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50">
            {isSubmitting ? 'Submitting...' : 'Submit for Approval'}
          </button>
        {/if}
      </div>
    </div>
  </form>
</div>