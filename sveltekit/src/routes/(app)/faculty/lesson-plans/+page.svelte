<script lang="ts">
  import { page } from '$app/stores';
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { createEventDispatcher } from 'svelte';

  let { data }: {
    data: {
      plans: {
        rows: Array<{
          id: string;
          lesson_plan_number: string;
          title: string;
          subject_name_snapshot: string;
          subject_code_snapshot: string;
          branch: { branch_name: string; branch_code: string } | null;
          semester: { semester_name: string; semester_number: number } | null;
          division: { division_name: string; division_code: string } | null;
          academic_year: { year_name: string } | null;
          faculty: { full_name: string; employee_code: string } | null;
          status: string;
          total_units: number;
          total_topics: number;
          planned_lectures: number;
          created_at: string;
          submitted_at: string | null;
        }>;
        filters: {
          page: number;
          pageSize: number;
          q: string;
        };
        totalRows: number;
        page: number;
        pageSize: number;
        totalPages: number;
      };
      options: {
        colleges: Array<{ id: string; college_name: string; college_code: string; is_active: boolean }>;
        departments: Array<{ id: string; department_name: string; department_code: string }>;
        programmes: Array<{ id: string; programme_name: string; programme_code: string }>;
        branches: Array<{ id: string; branch_name: string; branch_code: string }>;
        semesters: Array<{ id: string; semester_name: string; semester_number: number }>;
        academicYears: Array<{ id: string; year_name: string; is_current: boolean }>;
        subjects: Array<{ id: string; subject_name: string; subject_code: string }>;
        faculty: Array<{ id: string; full_name: string; employee_code: string }>;
        allocations: Array<any>;
        templates: Array<any>;
      };
      userRole: string;
    };
  } = $props();

  const dispatch = createEventDispatcher();

  let searchQuery = $derived(data.plans.filters.q);
  let statusFilter = $derived(data.plans.filters.status);
  let currentPage = $derived(data.plans.page);

  function updateFilters() {
    const params = new URLSearchParams();
    if (searchQuery) params.set('q', searchQuery);
    if (statusFilter && statusFilter !== 'all') params.set('status', statusFilter);
    if (currentPage > 1) params.set('page', String(currentPage));
    goto(`/faculty/lesson-plans?${params.toString()}`);
  }

  function handleSearch() {
    currentPage = 1;
    updateFilters();
  }

  function handlePageChange(page: number) {
    currentPage = page;
    updateFilters();
  }

  function formatDate(dateStr: string | null): string {
    if (!dateStr) return '—';
    return new Date(dateStr).toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }

  function getStatusBadge(status: string): { label: string; class: string } {
    const badges: Record<string, { label: string; class: string }> = {
      DRAFT: { label: 'Draft', class: 'bg-gray-100 text-gray-800' },
      SUBMITTED: { label: 'Submitted', class: 'bg-blue-100 text-blue-800' },
      UNDER_REVIEW: { label: 'Under Review', class: 'bg-yellow-100 text-yellow-800' },
      APPROVED: { label: 'Approved', class: 'bg-green-100 text-green-800' },
      RETURNED_FOR_REVISION: { label: 'Returned', class: 'bg-orange-100 text-orange-800' },
      RESUBMITTED: { label: 'Resubmitted', class: 'bg-purple-100 text-purple-800' },
      REJECTED: { label: 'Rejected', class: 'bg-red-100 text-red-800' },
      ARCHIVED: { label: 'Archived', class: 'bg-gray-100 text-gray-600' },
    };
    return badges[status] || { label: status, class: 'bg-gray-100 text-gray-800' };
  }

  function getStatusActions(row: typeof data.plans.rows[0]): Array<{ label: string; href: string; variant: string }> {
    const actions = [];
    const { status, id } = row;

    if (status === 'DRAFT' || status === 'REJECTED' || status === 'RETURNED_FOR_REVISION') {
      actions.push({ label: 'Edit', href: `/faculty/lesson-plans/${id}/edit`, variant: 'primary' });
      actions.push({ label: 'Submit', href: `/faculty/lesson-plans/${id}/submit`, variant: 'success' });
    } else if (status === 'APPROVED') {
      actions.push({ label: 'View', href: `/faculty/lesson-plans/${id}`, variant: 'primary' });
      actions.push({ label: 'Delivery', href: `/faculty/lesson-plans/${id}/delivery`, variant: 'secondary' });
      actions.push({ label: 'Map Sessions', href: `/faculty/lesson-plans/${id}/sessions`, variant: 'secondary' });
    } else if (status === 'SUBMITTED' || status === 'UNDER_REVIEW' || status === 'RESUBMITTED') {
      actions.push({ label: 'View', href: `/faculty/lesson-plans/${id}`, variant: 'primary' });
    }
    actions.push({ label: 'History', href: `/faculty/lesson-plans/${id}/history`, variant: 'ghost' });

    return actions;
  }
</script>

<div class="space-y-6">
  <!-- Header -->
  <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
    <div>
      <h1 class="text-2xl font-bold text-gray-900">My Lesson Plans</h1>
      <p class="text-gray-600 mt-1">Manage your subject-wise lesson plans and lecture deliveries</p>
    </div>
    <a
      href="/faculty/lesson-plans/new"
      class="inline-flex items-center px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition-colors font-medium"
    >
      <svg class="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4" />
      </svg>
      New Lesson Plan
    </a>
  </div>

  <!-- Filters -->
  <div class="bg-white rounded-xl shadow-sm border border-gray-200 p-4 sm:p-6">
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      <div class="sm:col-span-2">
        <label for="search" class="sr-only">Search lesson plans</label>
        <div class="relative">
          <svg class="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
          <input
            id="search"
            type="text"
            bind:value={searchQuery}
            on:keydown={(e) => e.key === 'Enter' && handleSearch()}
            placeholder="Search by title, subject, plan number..."
            class="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
          />
        </div>
      </div>
      <div>
        <label for="status" class="block text-sm font-medium text-gray-700 mb-1">Status</label>
        <select
          id="status"
          bind:value={statusFilter}
          on:change={handleSearch}
          class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-primary-500 bg-white"
        >
          <option value="all">All Statuses</option>
          <option value="DRAFT">Draft</option>
          <option value="SUBMITTED">Submitted</option>
          <option value="UNDER_REVIEW">Under Review</option>
          <option value="APPROVED">Approved</option>
          <option value="RETURNED_FOR_REVISION">Returned for Revision</option>
          <option value="RESUBMITTED">Resubmitted</option>
          <option value="REJECTED">Rejected</option>
          <option value="ARCHIVED">Archived</option>
        </select>
      </div>
      <div class="flex items-end">
        <button
          on:click={handleSearch}
          class="w-full px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition-colors font-medium"
        >
          Apply Filters
        </button>
      </div>
    </div>
  </div>

  <!-- Lesson Plans Table -->
  <div class="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
    {#if data.plans.rows.length === 0}
      <div class="p-12 text-center">
        <svg class="mx-auto h-12 w-12 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
        </svg>
        <h3 class="mt-2 text-lg font-medium text-gray-900">No lesson plans found</h3>
        <p class="mt-1 text-gray-500">Create your first lesson plan to get started.</p>
        <a href="/faculty/lesson-plans/new" class="mt-4 inline-flex items-center px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition-colors">
          <svg class="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4" />
          </svg>
          New Lesson Plan
        </a>
      </div>
    {:else}
      <div class="overflow-x-auto">
        <table class="min-w-full divide-y divide-gray-200">
          <thead class="bg-gray-50">
            <tr>
              <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Plan Number</th>
              <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Title / Subject</th>
              <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider hidden md:table-cell">Branch / Sem / Div</th>
              <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider hidden lg:table-cell">Academic Year</th>
              <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Units / Topics</th>
              <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Planned Lectures</th>
              <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Status</th>
              <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Created</th>
              <th class="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Actions</th>
            </tr>
          </thead>
          <tbody class="bg-white divide-y divide-gray-200">
            {#each data.plans.rows as row (row.id)}
              <tr class="hover:bg-gray-50">
                <td class="px-4 py-4 text-sm font-medium text-gray-900">{row.lesson_plan_number}</td>
                <td class="px-4 py-4">
                  <div class="text-sm font-medium text-gray-900">{row.title}</div>
                  <div class="text-sm text-gray-500">{row.subject_code_snapshot} - {row.subject_name_snapshot}</div>
                </td>
                <td class="px-4 py-4 hidden md:table-cell">
                  <div class="text-sm text-gray-900">{row.branch?.branch_name} ({row.branch?.branch_code})</div>
                  <div class="text-sm text-gray-500">{row.semester?.semester_name} / {row.division?.division_name}</div>
                </td>
                <td class="px-4 py-4 hidden lg:table-cell text-sm text-gray-900">{row.academic_year?.year_name}</td>
                <td class="px-4 py-4 text-sm text-gray-900">{row.total_units} units / {row.total_topics} topics</td>
                <td class="px-4 py-4 text-sm text-gray-900">{row.planned_lectures}</td>
                <td class="px-4 py-4">
                  <span class="inline-flex px-2 py-1 text-xs font-semibold rounded-full {getStatusBadge(row.status).class}">{getStatusBadge(row.status).label}</span>
                </td>
                <td class="px-4 py-4 text-sm text-gray-500">{formatDate(row.created_at)}</td>
                <td class="px-4 py-4 text-right">
                  <div class="flex items-center justify-end gap-2">
                    {#each getStatusActions(row) as action}
                      <a
                        href={action.href}
                        class="px-3 py-1.5 text-sm font-medium rounded-lg transition-colors
                          {action.variant === 'primary' ? 'bg-primary-600 text-white hover:bg-primary-700' : ''}
                          {action.variant === 'secondary' ? 'bg-gray-100 text-gray-700 hover:bg-gray-200' : ''}
                          {action.variant === 'success' ? 'bg-green-600 text-white hover:bg-green-700' : ''}
                          {action.variant === 'ghost' ? 'text-gray-600 hover:bg-gray-100' : ''}
                        "
                      >
                        {action.label}
                      </a>
                    {/each}
                  </div>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>

      <!-- Pagination -->
      {#if data.plans.totalPages > 1}
        <div class="px-4 py-3 border-t border-gray-200 flex items-center justify-between">
          <div class="text-sm text-gray-700">
            Showing page {data.plans.page} of {data.plans.totalPages} ({data.plans.totalRows} total)
          </div>
          <div class="flex gap-2">
            <button
              on:click={() => handlePageChange(data.plans.page - 1)}
              disabled={data.plans.page === 1}
              class="px-3 py-1.5 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Previous
            </button>
            <button
              on:click={() => handlePageChange(data.plans.page + 1)}
              disabled={data.plans.page === data.plans.totalPages}
              class="px-3 py-1.5 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Next
            </button>
          </div>
        </div>
      {/if}
    {/if}
  </div>
</div>