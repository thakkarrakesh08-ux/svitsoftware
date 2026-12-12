<script lang="ts">
  import { page } from '$app/stores';
  import { goto } from '$app/navigation';

  let { data }: {
    data: {
      plan: {
        id: string;
        lesson_plan_number: string;
        title: string;
        subject_name_snapshot: string;
        subject_code_snapshot: string;
        status: string;
        total_units: number;
        total_topics: number;
        planned_lectures: number;
        planned_hours: number;
        created_at: string;
        submitted_at: string | null;
        reviewed_at: string | null;
        approved_at: string | null;
        faculty: { full_name: string; employee_code: string } | null;
        branch: { branch_name: string; branch_code: string } | null;
        semester: { semester_name: string; semester_number: number } | null;
        division: { division_name: string; division_code: string } | null;
        academic_year: { year_name: string } | null;
        template: { template_name: string; template_code: string } | null;
        allocation: { allocation_type: string } | null;
        subject: { credits: number; lecture_hours: number; tutorial_hours: number; practical_hours: number } | null;
        units: Array<{
          id: string;
          unit_number: number;
          unit_title: string;
          unit_description: string;
          planned_lectures: number;
          planned_hours: number;
          unit_weightage: number;
          planned_start_date: string | null;
          planned_end_date: string | null;
        }>;
        topics: Array<{
          id: string;
          unit_id: string;
          topic_title: string;
          subtopic: string;
          topic_description: string;
          learning_outcomes: string;
          teaching_method_id: string;
          teaching_aids: string[];
          planned_lecture_count: number;
          planned_duration_minutes: number;
          planned_date: string | null;
          sequence_order: number;
          assessment_method: string;
          reference_material: string;
          course_outcome_mapping: string[];
          programme_outcome_mapping: string[];
          status: string;
        }>;
        sessions: Array<{
          id: string;
          unit_id: string | null;
          topic_id: string | null;
          timetable_entry_id: string;
          planned_date: string;
          planned_start_time: string;
          planned_end_time: string;
          planned_duration_minutes: number;
          original_faculty_id: string;
          assigned_faculty_id: string | null;
          session_status: string;
          unit: { unit_number: number; unit_title: string } | null;
          topic: { topic_title: string; subtopic: string } | null;
          timetable_entry: {
            working_day: { day_name: string; day_code: string } | null;
            time_slot: { slot_name: string; start_time: string; end_time: string } | null;
            room: { room_name: string; room_code: string } | null;
          } | null;
        }>;
        deliveries: Array<{
          id: string;
          lecture_date: string;
          actual_start_time: string | null;
          actual_end_time: string | null;
          actual_duration_minutes: number | null;
          original_faculty_id: string;
          actual_delivering_faculty_id: string;
          proxy_allocation_id: string | null;
          delivery_status: string;
          topics_covered: string[];
          topics_not_covered: string[];
          reason_for_deviation: string;
          teaching_method_used: string | null;
          teaching_aids_used: string[];
          student_engagement_notes: string;
          assessment_conducted: string;
          verified_at: string | null;
          proxy: { allocation_number: string; allocation_status: string } | null;
        }>;
        reviews: Array<{
          id: string;
          reviewer_role: string;
          review_status: string;
          remarks: string | null;
          revision_required: boolean;
          reviewed_at: string;
          reviewer: { full_name: string; email: string } | null;
        }>;
        events: Array<{
          id: string;
          event_type: string;
          old_value: any;
          new_value: any;
          remarks: string | null;
          performed_at: string;
          performed_by_user: { full_name: string; email: string } | null;
        }>;
      };
      userRole: string;
      facultyId: string;
    };
  } = $props();

  function formatDate(dateStr: string | null): string {
    if (!dateStr) return '—';
    return new Date(dateStr).toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function formatDateOnly(dateStr: string | null): string {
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
      COMPLETED: { label: 'Completed', class: 'bg-green-100 text-green-800' },
      PARTIALLY_COMPLETED: { label: 'Partial', class: 'bg-yellow-100 text-yellow-800' },
      POSTPONED: { label: 'Postponed', class: 'bg-orange-100 text-orange-800' },
      CANCELLED: { label: 'Cancelled', class: 'bg-red-100 text-red-800' },
      NOT_DELIVERED: { label: 'Not Delivered', class: 'bg-gray-100 text-gray-600' },
      SCHEDULED: { label: 'Scheduled', class: 'bg-blue-100 text-blue-800' },
      DELIVERED: { label: 'Delivered', class: 'bg-green-100 text-green-800' },
      PROXY_ASSIGNED: { label: 'Proxy', class: 'bg-purple-100 text-purple-800' },
    };
    return badges[status] || { label: status, class: 'bg-gray-100 text-gray-800' };
  }

  function getDeliveryStatusBadge(status: string): { label: string; class: string } {
    const badges: Record<string, { label: string; class: string }> = {
      COMPLETED: { label: 'Completed', class: 'bg-green-100 text-green-800' },
      PARTIALLY_COMPLETED: { label: 'Partial', class: 'bg-yellow-100 text-yellow-800' },
      POSTPONED: { label: 'Postponed', class: 'bg-orange-100 text-orange-800' },
      CANCELLED: { label: 'Cancelled', class: 'bg-red-100 text-red-800' },
      NOT_DELIVERED: { label: 'Not Delivered', class: 'bg-gray-100 text-gray-600' },
    };
    return badges[status] || { label: status, class: 'bg-gray-100 text-gray-800' };
  }

  let activeTab = $state('overview');
</script>

<div class="space-y-6">
  <!-- Header -->
  <div class="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
    <div class="flex-1">
      <div class="flex items-center gap-3">
        <h1 class="text-2xl font-bold text-gray-900">{data.plan.title}</h1>
        <span class="inline-flex px-3 py-1 text-sm font-semibold rounded-full {getStatusBadge(data.plan.status).class}">{getStatusBadge(data.plan.status).label}</span>
      </div>
      <p class="text-gray-600 mt-1">{data.plan.lesson_plan_number} · {data.plan.subject_code_snapshot} - {data.plan.subject_name_snapshot}</p>
    </div>
    <div class="flex flex-wrap gap-2">
      {#if data.plan.status === 'DRAFT' || data.plan.status === 'REJECTED' || data.plan.status === 'RETURNED_FOR_REVISION'}
        <a href="/faculty/lesson-plans/{data.plan.id}/edit" class="px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition-colors">Edit</a>
      {/if}
      {#if data.plan.status === 'DRAFT' || data.plan.status === 'REJECTED' || data.plan.status === 'RETURNED_FOR_REVISION'}
        <button class="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors">Submit</button>
      {/if}
      {#if data.plan.status === 'APPROVED'}
        <a href="/faculty/lesson-plans/{data.plan.id}/delivery" class="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors">Record Delivery</a>
        <a href="/faculty/lesson-plans/{data.plan.id}/sessions" class="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors">Map Sessions</a>
      {/if}
      <a href="/faculty/lesson-plans/{data.plan.id}/history" class="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors">History</a>
    </div>
  </div>

  <!-- Tab Navigation -->
  <div class="bg-white rounded-xl shadow-sm border border-gray-200">
    <nav class="border-b border-gray-200" aria-label="Lesson plan sections">
      <ul class="flex flex-wrap -mb-px">
        <li>
          <button
            class={`
              px-4 py-3 text-sm font-medium border-b-2 transition-colors
              ${activeTab === 'overview' ? 'border-primary-600 text-primary-600' : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'}
            `}
            on:click={() => activeTab = 'overview'}
          >
            Overview
          </button>
        </li>
        <li>
          <button
            class={`
              px-4 py-3 text-sm font-medium border-b-2 transition-colors
              ${activeTab === 'units' ? 'border-primary-600 text-primary-600' : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'}
            `}
            on:click={() => activeTab = 'units'}
          >
            Units ({data.plan.units.length})
          </button>
        </li>
        <li>
          <button
            class={`
              px-4 py-3 text-sm font-medium border-b-2 transition-colors
              ${activeTab === 'topics' ? 'border-primary-600 text-primary-600' : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'}
            `}
            on:click={() => activeTab = 'topics'}
          >
            Topics ({data.plan.topics.length})
          </button>
        </li>
        <li>
          <button
            class={`
              px-4 py-3 text-sm font-medium border-b-2 transition-colors
              ${activeTab === 'sessions' ? 'border-primary-600 text-primary-600' : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'}
            `}
            on:click={() => activeTab = 'sessions'}
          >
            Timetable Sessions ({data.plan.sessions.length})
          </button>
        </li>
        <li>
          <button
            class={`
              px-4 py-3 text-sm font-medium border-b-2 transition-colors
              ${activeTab === 'deliveries' ? 'border-primary-600 text-primary-600' : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'}
            `}
            on:click={() => activeTab = 'deliveries'}
          >
            Deliveries ({data.plan.deliveries.length})
          </button>
        </li>
        <li>
          <button
            class={`
              px-4 py-3 text-sm font-medium border-b-2 transition-colors
              ${activeTab === 'reviews' ? 'border-primary-600 text-primary-600' : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'}
            `}
            on:click={() => activeTab = 'reviews'}
          >
            Reviews ({data.plan.reviews.length})
          </button>
        </li>
        <li>
          <button
            class={`
              px-4 py-3 text-sm font-medium border-b-2 transition-colors
              ${activeTab === 'history' ? 'border-primary-600 text-primary-600' : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'}
            `}
            on:click={() => activeTab = 'history'}
          >
            History
          </button>
        </li>
      </ul>
    </nav>

    <!-- Tab Content -->
    <div class="p-6">
      {#if activeTab === 'overview'}
        <div class="space-y-6">
          <!-- Basic Info -->
          <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div class="p-4 bg-gray-50 rounded-lg">
              <p class="text-xs font-medium text-gray-500 uppercase">Plan Number</p>
              <p class="text-lg font-semibold text-gray-900">{data.plan.lesson_plan_number}</p>
            </div>
            <div class="p-4 bg-gray-50 rounded-lg">
              <p class="text-xs font-medium text-gray-500 uppercase">Status</p>
              <p class="text-lg font-semibold"><span class="inline-flex px-2 py-1 text-xs font-semibold rounded-full {getStatusBadge(data.plan.status).class}">{getStatusBadge(data.plan.status).label}</span></p>
            </div>
            <div class="p-4 bg-gray-50 rounded-lg">
              <p class="text-xs font-medium text-gray-500 uppercase">Subject</p>
              <p class="text-lg font-semibold text-gray-900">{data.plan.subject_code_snapshot}</p>
              <p class="text-sm text-gray-600">{data.plan.subject_name_snapshot}</p>
            </div>
            <div class="p-4 bg-gray-50 rounded-lg">
              <p class="text-xs font-medium text-gray-500 uppercase">Template</p>
              <p class="text-lg font-semibold text-gray-900">{data.plan.template?.template_name || 'Default'}</p>
            </div>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
            <!-- Academic Details -->
            <div class="md:col-span-2 space-y-4">
              <h3 class="text-lg font-semibold text-gray-900">Academic Details</h3>
              <dl class="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                <div><dt class="font-medium text-gray-500">College</dt><dd class="text-gray-900">{data.plan.branch?.branch_name} ({data.plan.branch?.branch_code})</dd></div>
                <div><dt class="font-medium text-gray-500">Programme</dt><dd class="text-gray-900">{data.plan.branch?.branch_name}</dd></div>
                <div><dt class="font-medium text-gray-500">Semester</dt><dd class="text-gray-900">{data.plan.semester?.semester_name}</dd></div>
                <div><dt class="font-medium text-gray-500">Division</dt><dd class="text-gray-900">{data.plan.division?.division_name}</dd></div>
                <div><dt class="font-medium text-gray-500">Academic Year</dt><dd class="text-gray-900">{data.plan.academic_year?.year_name}</dd></div>
                <div><dt class="font-medium text-gray-500">Allocation Type</dt><dd class="text-gray-900">{data.plan.allocation?.allocation_type}</dd></div>
              </dl>
            </div>

            <!-- Statistics -->
            <div class="space-y-4">
              <h3 class="text-lg font-semibold text-gray-900">Statistics</h3>
              <div class="grid grid-cols-2 gap-4">
                <div class="p-4 bg-blue-50 rounded-lg"><p class="text-2xl font-bold text-blue-600">{data.plan.total_units}</p><p class="text-xs text-blue-600">Units</p></div>
                <div class="p-4 bg-green-50 rounded-lg"><p class="text-2xl font-bold text-green-600">{data.plan.total_topics}</p><p class="text-xs text-green-600">Topics</p></div>
                <div class="p-4 bg-purple-50 rounded-lg"><p class="text-2xl font-bold text-purple-600">{data.plan.planned_lectures}</p><p class="text-xs text-purple-600">Lectures</p></div>
                <div class="p-4 bg-orange-50 rounded-lg"><p class="text-2xl font-bold text-orange-600">{data.plan.planned_hours}</p><p class="text-xs text-orange-600">Hours</p></div>
              </div>
            </div>
          </div>

          <!-- Dates -->
          <div class="grid grid-cols-1 md:grid-cols-4 gap-4 p-4 bg-gray-50 rounded-lg">
            <div><p class="text-xs font-medium text-gray-500 uppercase">Created</p><p class="text-gray-900">{formatDate(data.plan.created_at)}</p></div>
            <div><p class="text-xs font-medium text-gray-500 uppercase">Submitted</p><p class="text-gray-900">{formatDate(data.plan.submitted_at)}</p></div>
            <div><p class="text-xs font-medium text-gray-500 uppercase">Reviewed</p><p class="text-gray-900">{formatDate(data.plan.reviewed_at)}</p></div>
            <div><p class="text-xs font-medium text-gray-500 uppercase">Approved</p><p class="text-gray-900">{formatDate(data.plan.approved_at)}</p></div>
          </div>
        </div>

      {:else if activeTab === 'units'}
        <div class="space-y-4">
          {#if data.plan.units.length === 0}
            <div class="text-center py-12 text-gray-500">No units defined yet. Edit the lesson plan to add units.</div>
          {:else}
            <div class="overflow-x-auto">
              <table class="min-w-full divide-y divide-gray-200">
                <thead class="bg-gray-50">
                  <tr>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">#</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Unit Title</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Description</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Planned Lectures</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Planned Hours</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Weightage</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Period</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-gray-200">
                  {#each data.plan.units as unit}
                    <tr>
                      <td class="px-4 py-3 text-sm font-medium text-gray-900">{unit.unit_number}</td>
                      <td class="px-4 py-3 text-sm text-gray-900">{unit.unit_title}</td>
                      <td class="px-4 py-3 text-sm text-gray-500 max-w-xs truncate">{unit.unit_description || '—'}</td>
                      <td class="px-4 py-3 text-sm text-gray-900">{unit.planned_lectures}</td>
                      <td class="px-4 py-3 text-sm text-gray-900">{unit.planned_hours}</td>
                      <td class="px-4 py-3 text-sm text-gray-900">{unit.unit_weightage}%</td>
                      <td class="px-4 py-3 text-sm text-gray-500">
                        {formatDateOnly(unit.planned_start_date)} - {formatDateOnly(unit.planned_end_date)}
                      </td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {/if}
        </div>

      {:else if activeTab === 'topics'}
        <div class="space-y-4">
          {#if data.plan.topics.length === 0}
            <div class="text-center py-12 text-gray-500">No topics defined yet. Edit the lesson plan to add topics.</div>
          {:else}
            <div class="overflow-x-auto">
              <table class="min-w-full divide-y divide-gray-200">
                <thead class="bg-gray-50">
                  <tr>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Unit</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Topic / Subtopic</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Lectures</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Duration</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Planned Date</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-gray-200">
                  {#each data.plan.topics as topic}
                    <tr>
                      <td class="px-4 py-3 text-sm text-gray-900">
                        {data.plan.units.find(u => u.id === topic.unit_id)?.unit_number || '—'}
                      </td>
                      <td class="px-4 py-3 text-sm text-gray-900">
                        {topic.topic_title}
                        {#if topic.subtopic}
                          <span class="text-gray-500 ml-2">→ {topic.subtopic}</span>
                        {/if}
                      </td>
                      <td class="px-4 py-3 text-sm text-gray-900">{topic.planned_lecture_count}</td>
                      <td class="px-4 py-3 text-sm text-gray-900">{topic.planned_duration_minutes} min</td>
                      <td class="px-4 py-3 text-sm text-gray-500">{formatDateOnly(topic.planned_date)}</td>
                         <td class="px-4 py-3">
                           <span class="inline-flex px-2 py-1 text-xs font-semibold rounded-full {getStatusBadge(topic.status).class}">{getStatusBadge(topic.status).label}</span>
                         </td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {/if}
        </div>

      {:else if activeTab === 'sessions'}
        <div class="space-y-4">
          {#if data.plan.sessions.length === 0}
            <div class="text-center py-12 text-gray-500">No timetable sessions mapped yet.</div>
          {:else}
            <div class="overflow-x-auto">
              <table class="min-w-full divide-y divide-gray-200">
                <thead class="bg-gray-50">
                  <tr>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Date</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Day</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Time</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Unit / Topic</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Room</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-gray-200">
                  {#each data.plan.sessions as session}
                    <tr>
                      <td class="px-4 py-3 text-sm text-gray-900">{formatDateOnly(session.planned_date)}</td>
                      <td class="px-4 py-3 text-sm text-gray-900">{session.timetable_entry?.working_day?.day_name || '—'}</td>
                      <td class="px-4 py-3 text-sm text-gray-900">
                        {session.planned_start_time} - {session.planned_end_time}
                      </td>
                      <td class="px-4 py-3 text-sm text-gray-900">
                        {session.unit ? `U${session.unit.unit_number}: ${session.unit.unit_title}` : '—'}
                        {#if session.topic}
                          <br><span class="text-gray-500">{session.topic.topic_title}</span>
                        {/if}
                      </td>
                      <td class="px-4 py-3 text-sm text-gray-500">{session.timetable_entry?.room?.room_name || '—'}</td>
                         <td class="px-4 py-3">
                           <span class="inline-flex px-2 py-1 text-xs font-semibold rounded-full {getStatusBadge(session.session_status).class}">{getStatusBadge(session.session_status).label}</span>
                         </td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {/if}
        </div>

      {:else if activeTab === 'deliveries'}
        <div class="space-y-4">
          {#if data.plan.deliveries.length === 0}
            <div class="text-center py-12 text-gray-500">No delivery records yet.</div>
          {:else}
            <div class="overflow-x-auto">
              <table class="min-w-full divide-y divide-gray-200">
                <thead class="bg-gray-50">
                  <tr>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Date</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Time</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Delivered By</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Topics Covered</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Verified</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-gray-200">
                  {#each data.plan.deliveries as delivery}
                    <tr>
                      <td class="px-4 py-3 text-sm text-gray-900">{formatDateOnly(delivery.lecture_date)}</td>
                      <td class="px-4 py-3 text-sm text-gray-900">
                        {delivery.actual_start_time || '—'} - {delivery.actual_end_time || '—'}
                      </td>
                      <td class="px-4 py-3 text-sm text-gray-900">
                        {delivery.proxy ? 'Proxy Faculty' : 'Original Faculty'}
                        {#if delivery.proxy}
                          <br><span class="text-xs text-purple-600">{delivery.proxy.allocation_number}</span>
                        {/if}
                      </td>
                         <td class="px-4 py-3">
                           <span class="inline-flex px-2 py-1 text-xs font-semibold rounded-full {getDeliveryStatusBadge(delivery.delivery_status).class}">{getDeliveryStatusBadge(delivery.delivery_status).label}</span>
                         </td>
                      <td class="px-4 py-3 text-sm text-gray-500 max-w-xs truncate">
                        {delivery.topics_covered.join(', ') || '—'}
                      </td>
                       <td class="px-4 py-3 text-sm">
                         {#if delivery.verified_at}
                           <span class="inline-flex items-center text-green-600">
                             <svg class="w-4 h-4 mr-1" fill="currentColor" viewBox="0 0 20 20"><path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd"/></svg>
                             Verified
                           </span>
                         {:else}
                           <span class="text-gray-400">Pending</span>
                         {/if}
                       </td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {/if}
        </div>

      {:else if activeTab === 'reviews'}
        <div class="space-y-4">
          {#if data.plan.reviews.length === 0}
            <div class="text-center py-12 text-gray-500">No reviews yet.</div>
          {:else}
            <div class="space-y-4">
              {#each data.plan.reviews as review}
                <div class="border border-gray-200 rounded-lg p-4">
                  <div class="flex items-start justify-between">
                    <div>
                        <div class="flex items-center gap-2">
                          <span class="font-medium text-gray-900">{review.reviewer?.full_name || 'Unknown'}</span>
                          <span class="text-xs text-gray-500">({review.reviewer_role.toUpperCase()})</span>
                          <span class="inline-flex px-2 py-1 text-xs font-semibold rounded-full {getStatusBadge(review.review_status).class}">{getStatusBadge(review.review_status).label}</span>
                        </div>
                      <p class="text-sm text-gray-500 mt-1">{formatDate(review.reviewed_at)}</p>
                    </div>
                  </div>
                  {#if review.remarks}
                    <div class="mt-3 p-3 bg-gray-50 rounded-lg">
                      <p class="text-sm text-gray-700">{review.remarks}</p>
                    </div>
                  {/if}
                  {#if review.revision_required}
                    <p class="mt-2 text-sm text-orange-600">Revision required</p>
                  {/if}
                </div>
              {/each}
            </div>
          {/if}
        </div>

      {:else if activeTab === 'history'}
        <div class="space-y-4">
          {#if data.plan.events.length === 0}
            <div class="text-center py-12 text-gray-500">No history events.</div>
          {:else}
            <div class="space-y-2">
              {#each data.plan.events as event}
                <div class="border-l-2 border-gray-200 pl-4 py-2">
                  <div class="flex items-center gap-3">
                    <span class="text-xs font-medium text-gray-500 uppercase">{event.event_type}</span>
                    <span class="text-sm text-gray-900">{event.remarks || 'No description'}</span>
                    <span class="text-xs text-gray-400 ml-auto">{formatDate(event.performed_at)}</span>
                    <span class="text-xs text-gray-400">{event.performed_by_user?.full_name || 'System'}</span>
                  </div>
                  {#if event.old_value || event.new_value}
                    <details class="mt-2">
                      <summary class="text-xs text-gray-500 cursor-pointer">Show details</summary>
                      <pre class="mt-2 text-xs bg-gray-100 p-2 rounded overflow-auto">{JSON.stringify({ old: event.old_value, new: event.new_value }, null, 2)}</pre>
                    </details>
                  {/if}
                </div>
              {/each}
            </div>
          {/if}
        </div>
      {/if}
    </div>
  </div>
</div>