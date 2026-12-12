<script lang="ts">
  import { page } from '$app/stores';
  import { goto } from '$app/navigation';
  import { enhance } from '$app/forms';

  let { data }: {
    data: {
      deliveries: Array<{
        timetableEntry: {
          id: string;
          subject: { subject_name: string; subject_code: string } | null;
          division: { division_name: string; division_code: string } | null;
          working_day: { day_name: string; day_code: string } | null;
          time_slot: { slot_name: string; start_time: string; end_time: string } | null;
          room: { room_name: string; room_code: string } | null;
        };
        session: {
          id: string;
          unit: { unit_number: number; unit_title: string } | null;
          topic: { topic_title: string; subtopic: string } | null;
          lesson_plan: { id: string; title: string; status: string } | null;
        } | null;
        delivery: {
          id: string;
          delivery_status: string;
          verified_at: string | null;
        } | null;
        canRecord: boolean;
        canEdit: boolean;
      }>;
      teachingMethods: Array<{ id: string; method_name: string }>;
      teachingAids: Array<{ id: string; aid_name: string }>;
      today: string;
      facultyId: string;
    };
  } = $props();

  // State for delivery modals
  let activeDeliveryModal: string | null = null;
  let deliveryForm = {
    lesson_plan_id: '',
    unit_id: '',
    topic_id: '',
    lesson_plan_session_id: '',
    timetable_entry_id: '',
    lecture_date: '',
    actual_start_time: '',
    actual_end_time: '',
    actual_duration_minutes: '',
    delivery_status: 'NOT_DELIVERED',
    topics_covered: [] as string[],
    topics_not_covered: [] as string[],
    reason_for_deviation: '',
    teaching_method_used: '',
    teaching_aids_used: [] as string[],
    student_engagement_notes: '',
    assessment_conducted: '',
    assignment_id: '',
    faculty_remarks: '',
    proxy_allocation_id: '',
  };
  let submitting = false;

  function openDeliveryModal(entry: typeof data.deliveries[0]) {
    if (!entry.canRecord && !entry.canEdit) return;

    activeDeliveryModal = entry.timetableEntry.id;
    const session = entry.session;
    const delivery = entry.delivery;

    deliveryForm = {
      lesson_plan_id: session?.lesson_plan?.id || '',
      unit_id: session?.unit?.id || '',
      topic_id: session?.topic?.id || '',
      lesson_plan_session_id: session?.id || '',
      timetable_entry_id: entry.timetableEntry.id,
      lecture_date: data.today,
      actual_start_time: entry.timetableEntry.time_slot?.start_time || '',
      actual_end_time: entry.timetableEntry.time_slot?.end_time || '',
      actual_duration_minutes: '',
      delivery_status: delivery?.delivery_status || 'NOT_DELIVERED',
      topics_covered: delivery?.topics_covered ? [delivery.topics_covered.join(', ')] : [session?.topic?.topic_title || ''],
      topics_not_covered: [],
      reason_for_deviation: delivery?.reason_for_deviation || '',
      teaching_method_used: delivery?.teaching_method_used || '',
      teaching_aids_used: delivery?.teaching_aids_used || [],
      student_engagement_notes: delivery?.student_engagement_notes || '',
      assessment_conducted: delivery?.assessment_conducted || '',
      assignment_id: '',
      faculty_remarks: delivery?.faculty_remarks || '',
      proxy_allocation_id: '',
    };

    if (entry.canEdit) {
      // Pre-fill with existing delivery data
      if (delivery) {
        deliveryForm.actual_start_time = delivery.actual_start_time || '';
        deliveryForm.actual_end_time = delivery.actual_end_time || '';
        deliveryForm.actual_duration_minutes = String(delivery.actual_duration_minutes || '');
        deliveryForm.delivery_status = delivery.delivery_status;
        deliveryForm.topics_covered = delivery.topics_covered || [];
        deliveryForm.topics_not_covered = delivery.topics_not_covered || [];
        deliveryForm.reason_for_deviation = delivery.reason_for_deviation || '';
        deliveryForm.teaching_method_used = delivery.teaching_method_used || '';
        deliveryForm.teaching_aids_used = delivery.teaching_aids_used || [];
        deliveryForm.student_engagement_notes = delivery.student_engagement_notes || '';
        deliveryForm.assessment_conducted = delivery.assessment_conducted || '';
        deliveryForm.faculty_remarks = delivery.faculty_remarks || '';
      }
    }
  }

  function closeDeliveryModal() {
    activeDeliveryModal = null;
  }

  async function submitDelivery(form: HTMLFormElement) {
    submitting = true;
    const fd = new FormData(form);
    // Convert arrays to JSON
    fd.set('topics_covered', JSON.stringify(deliveryForm.topics_covered));
    fd.set('topics_not_covered', JSON.stringify(deliveryForm.topics_not_covered));
    fd.set('teaching_aids_used', JSON.stringify(deliveryForm.teaching_aids_used));

    const response = await fetch(`/faculty/lesson-plans/${deliveryForm.lesson_plan_id}/delivery`, {
      method: 'POST',
      body: fd,
    });

    const result = await response.json();
    if (result.success) {
      closeDeliveryModal();
      goto(`/faculty/lesson-plans/${deliveryForm.lesson_plan_id}/delivery?saved=1`);
    } else {
      alert(result.error || 'Failed to save delivery record');
    }
    submitting = false;
  }

  function formatTime(timeStr: string | null): string {
    if (!timeStr) return '—';
    return timeStr.substring(0, 5);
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

  function getSessionStatusBadge(status: string): { label: string; class: string } {
    const badges: Record<string, { label: string; class: string }> = {
      SCHEDULED: { label: 'Scheduled', class: 'bg-blue-100 text-blue-800' },
      DELIVERED: { label: 'Delivered', class: 'bg-green-100 text-green-800' },
      POSTPONED: { label: 'Postponed', class: 'bg-orange-100 text-orange-800' },
      CANCELLED: { label: 'Cancelled', class: 'bg-red-100 text-red-800' },
      PROXY_ASSIGNED: { label: 'Proxy', class: 'bg-purple-100 text-purple-800' },
    };
    return badges[status] || { label: status, class: 'bg-gray-100 text-gray-800' };
  }
</script>

<div class="space-y-6">
  <!-- Header -->
  <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
    <div>
      <h1 class="text-2xl font-bold text-gray-900">Lecture Delivery - {data.today}</h1>
      <p class="text-gray-600">Record actual lecture deliveries for today's scheduled sessions</p>
    </div>
    <a href="/faculty/lesson-plans" class="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200">Back to Lesson Plans</a>
  </div>

  <!-- Today's Schedule -->
  <div class="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
    {#if data.deliveries.length === 0}
      <div class="p-12 text-center">
        <svg class="mx-auto h-12 w-12 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
        </svg>
        <h3 class="mt-2 text-lg font-medium text-gray-900">No scheduled lectures today</h3>
        <p class="mt-1 text-gray-500">You have no timetable sessions scheduled for today.</p>
      </div>
    {:else}
      <div class="overflow-x-auto">
        <table class="min-w-full divide-y divide-gray-200">
          <thead class="bg-gray-50">
            <tr>
              <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Time</th>
              <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Subject</th>
              <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Division</th>
              <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Room</th>
              <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Planned Topic</th>
              <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Status</th>
              <th class="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Action</th>
            </tr>
          </thead>
          <tbody class="bg-white divide-y divide-gray-200">
            {#each data.deliveries as entry}
              <tr class="hover:bg-gray-50">
                <td class="px-4 py-4 whitespace-nowrap text-sm text-gray-900">
                  {formatTime(entry.timetableEntry.time_slot?.start_time)} - {formatTime(entry.timetableEntry.time_slot?.end_time)}
                  <br><span class="text-xs text-gray-500">{entry.timetableEntry.time_slot?.slot_name}</span>
                </td>
                <td class="px-4 py-4 text-sm">
                  <div class="font-medium text-gray-900">{entry.timetableEntry.subject?.subject_name}</div>
                  <div class="text-xs text-gray-500">{entry.timetableEntry.subject?.subject_code}</div>
                </td>
                <td class="px-4 py-4 text-sm text-gray-900">{entry.timetableEntry.division?.division_name}</td>
                <td class="px-4 py-4 text-sm text-gray-500">{entry.timetableEntry.room?.room_name || 'TBA'}</td>
                <td class="px-4 py-4 text-sm">
                  {#if entry.session?.topic}
                    <div class="font-medium text-gray-900">{entry.session.topic.topic_title}</div>
                    {#if entry.session.topic.subtopic}
                      <div class="text-xs text-gray-500">{entry.session.topic.subtopic}</div>
                    {/if}
                    {#if entry.session?.unit}
                      <div class="text-xs text-gray-400">Unit {entry.session.unit.unit_number}: {entry.session.unit.unit_title}</div>
                    {/if}
                  {:else if entry.session?.unit}
                    <div class="text-gray-500">Unit {entry.session.unit.unit_number}: {entry.session.unit.unit_title}</div>
                  {:else}
                    <div class="text-gray-400">No topic mapped</div>
                  {/if}
                </td>
                <td class="px-4 py-4">
                  {#if entry.delivery}
                    {@const badge = getDeliveryStatusBadge(entry.delivery.delivery_status)}
                    <span class="inline-flex px-2 py-1 text-xs font-semibold rounded-full {badge.class}">{badge.label}</span>
                    {#if entry.delivery.verified_at}
                      <span class="ml-2 inline-flex items-center text-green-600 text-xs">
                        <svg class="w-3 h-3 mr-1" fill="currentColor" viewBox="0 0 20 20"><path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd"/></svg>
                        Verified
                      </span>
                    {/if}
                  {:else if entry.session}
                    {@const badge = getSessionStatusBadge(entry.session.lesson_plan?.status || 'SCHEDULED')}
                    <span class="inline-flex px-2 py-1 text-xs font-semibold rounded-full {badge.class}">{badge.label}</span>
                  {:else}
                    <span class="inline-flex px-2 py-1 text-xs font-semibold rounded-full bg-gray-100 text-gray-600">No Session</span>
                  {/if}
                </td>
                <td class="px-4 py-4 text-right">
                  {#if entry.canRecord}
                    <button
                      on:click={() => openDeliveryModal(entry)}
                      class="px-3 py-1.5 bg-green-600 text-white text-sm rounded-lg hover:bg-green-700 transition-colors"
                    >
                      Record Delivery
                    </button>
                  {:else if entry.canEdit}
                    <button
                      on:click={() => openDeliveryModal(entry)}
                      class="px-3 py-1.5 bg-primary-600 text-white text-sm rounded-lg hover:bg-primary-700 transition-colors"
                    >
                      Edit Delivery
                    </button>
                  {:else if entry.delivery}
                    <span class="px-3 py-1.5 bg-gray-100 text-gray-500 text-sm rounded-lg">Recorded</span>
                  {:else}
                    <span class="px-3 py-1.5 bg-gray-100 text-gray-400 text-sm rounded-lg">Not Available</span>
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  </div>

  <!-- Quick Stats -->
  <div class="grid grid-cols-2 md:grid-cols-4 gap-4">
    <div class="bg-white rounded-xl shadow-sm border border-gray-200 p-4">
      <p class="text-xs font-medium text-gray-500 uppercase">Total Sessions</p>
      <p class="text-2xl font-bold text-gray-900 mt-1">{data.deliveries.length}</p>
    </div>
    <div class="bg-white rounded-xl shadow-sm border border-gray-200 p-4">
      <p class="text-xs font-medium text-gray-500 uppercase">Recorded</p>
      <p class="text-2xl font-bold text-green-600 mt-1">
        {data.deliveries.filter(d => d.delivery).length}
      </p>
    </div>
    <div class="bg-white rounded-xl shadow-sm border border-gray-200 p-4">
      <p class="text-xs font-medium text-gray-500 uppercase">Pending</p>
      <p class="text-2xl font-bold text-yellow-600 mt-1">
        {data.deliveries.filter(d => d.canRecord).length}
      </p>
    </div>
    <div class="bg-white rounded-xl shadow-sm border border-gray-200 p-4">
      <p class="text-xs font-medium text-gray-500 uppercase">Verified</p>
      <p class="text-2xl font-bold text-blue-600 mt-1">
        {data.deliveries.filter(d => d.delivery?.verified_at).length}
      </p>
    </div>
  </div>
</div>

<!-- Delivery Modal -->
{#if activeDeliveryModal}
  <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
    <div class="bg-white rounded-xl shadow-xl max-w-3xl w-full max-h-[90vh] overflow-y-auto">
      <div class="p-6 border-b flex justify-between items-center sticky top-0 bg-white z-10">
        <h3 class="text-lg font-semibold">Record Lecture Delivery</h3>
        <button on:click={closeDeliveryModal} class="text-gray-500 hover:text-gray-700 text-xl">&times;</button>
      </div>
      <form on:submit|preventDefault={submitDelivery} class="p-6 space-y-6">
        <input type="hidden" name="lesson_plan_id" value={deliveryForm.lesson_plan_id} />
        <input type="hidden" name="unit_id" value={deliveryForm.unit_id} />
        <input type="hidden" name="topic_id" value={deliveryForm.topic_id} />
        <input type="hidden" name="lesson_plan_session_id" value={deliveryForm.lesson_plan_session_id} />
        <input type="hidden" name="timetable_entry_id" value={deliveryForm.timetable_entry_id} />
        <input type="hidden" name="lecture_date" value={deliveryForm.lecture_date} />

        <!-- Session Info -->
        <div class="bg-gray-50 rounded-lg p-4">
          <h4 class="font-medium text-gray-900 mb-2">Session Details</h4>
          <div class="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
            <div><span class="text-gray-500">Subject:</span> <span class="font-medium"></span></div>
            <div><span class="text-gray-500">Time:</span> <span class="font-medium">{deliveryForm.actual_start_time} - {deliveryForm.actual_end_time}</span></div>
            <div><span class="text-gray-500">Date:</span> <span class="font-medium">{deliveryForm.lecture_date}</span></div>
            <div><span class="text-gray-500">Planned Topic:</span> <span class="font-medium"></span></div>
          </div>
        </div>

        <!-- Delivery Status -->
        <div>
          <label class="block text-sm font-medium text-gray-700 mb-1">Delivery Status <span class="text-red-500">*</span></label>
          <select name="delivery_status" bind:value={deliveryForm.delivery_status} class="w-full md:w-1/2 px-4 py-2 border border-gray-300 rounded-lg" required>
            <option value="COMPLETED">Completed</option>
            <option value="PARTIALLY_COMPLETED">Partially Completed</option>
            <option value="POSTPONED">Postponed</option>
            <option value="CANCELLED">Cancelled</option>
            <option value="NOT_DELIVERED">Not Delivered</option>
          </select>
        </div>

        <!-- Actual Time -->
        <div class="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div>
            <label class="block text-sm font-medium text-gray-700 mb-1">Actual Start Time</label>
            <input name="actual_start_time" type="time" bind:value={deliveryForm.actual_start_time} class="w-full px-4 py-2 border border-gray-300 rounded-lg" />
          </div>
          <div>
            <label class="block text-sm font-medium text-gray-700 mb-1">Actual End Time</label>
            <input name="actual_end_time" type="time" bind:value={deliveryForm.actual_end_time} class="w-full px-4 py-2 border border-gray-300 rounded-lg" />
          </div>
          <div>
            <label class="block text-sm font-medium text-gray-700 mb-1">Duration (min)</label>
            <input name="actual_duration_minutes" type="number" bind:value={deliveryForm.actual_duration_minutes} class="w-full px-4 py-2 border border-gray-300 rounded-lg" />
          </div>
        </div>

        <!-- Topics Covered -->
        <div>
          <label class="block text-sm font-medium text-gray-700 mb-1">Topics Covered</label>
          <textarea name="topics_covered" bind:value={deliveryForm.topics_covered[0]} rows={2} class="w-full px-4 py-2 border border-gray-300 rounded-lg" placeholder="Comma-separated list of topics covered"></textarea>
          <p class="mt-1 text-xs text-gray-500">Enter topics as comma-separated values</p>
        </div>

        <!-- Topics Not Covered -->
        <div>
          <label class="block text-sm font-medium text-gray-700 mb-1">Topics Not Covered</label>
          <textarea name="topics_not_covered" bind:value={deliveryForm.topics_not_covered[0]} rows={2} class="w-full px-4 py-2 border border-gray-300 rounded-lg" placeholder="Comma-separated list of topics not covered"></textarea>
        </div>

        <!-- Reason for Deviation (Required for Postponed/Cancelled) -->
        <div>
          <label class="block text-sm font-medium text-gray-700 mb-1">Reason for Deviation {#if ['POSTPONED', 'CANCELLED'].includes(deliveryForm.delivery_status)}<span class="text-red-500">*</span>{/if}</label>
          <textarea name="reason_for_deviation" bind:value={deliveryForm.reason_for_deviation} rows={2} class="w-full px-4 py-2 border border-gray-300 rounded-lg" placeholder="Required if postponed or cancelled"></textarea>
        </div>

        <!-- Teaching Method & Aids -->
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label class="block text-sm font-medium text-gray-700 mb-1">Teaching Method Used</label>
            <select name="teaching_method_used" bind:value={deliveryForm.teaching_method_used} class="w-full px-4 py-2 border border-gray-300 rounded-lg">
              <option value="">Select...</option>
              {#each data.teachingMethods as m}
                <option value={m.id}>{m.method_name}</option>
              {/each}
            </select>
          </div>
          <div>
            <label class="block text-sm font-medium text-gray-700 mb-1">Teaching Aids Used</label>
            <select name="teaching_aids_used" multiple bind:value={deliveryForm.teaching_aids_used} class="w-full px-4 py-2 border border-gray-300 rounded-lg h-24">
              {#each data.teachingAids as a}
                <option value={a.id}>{a.aid_name}</option>
              {/each}
            </select>
          </div>
        </div>

        <!-- Student Engagement -->
        <div>
          <label class="block text-sm font-medium text-gray-700 mb-1">Student Engagement Notes</label>
          <textarea name="student_engagement_notes" bind:value={deliveryForm.student_engagement_notes} rows={2} class="w-full px-4 py-2 border border-gray-300 rounded-lg" placeholder="Observations on student participation, questions, understanding"></textarea>
        </div>

        <!-- Assessment Conducted -->
        <div>
          <label class="block text-sm font-medium text-gray-700 mb-1">Assessment Conducted</label>
          <textarea name="assessment_conducted" bind:value={deliveryForm.assessment_conducted} rows={2} class="w-full px-4 py-2 border border-gray-300 rounded-lg" placeholder="Quiz, assignment, discussion, etc."></textarea>
        </div>

        <!-- Faculty Remarks -->
        <div>
          <label class="block text-sm font-medium text-gray-700 mb-1">Faculty Remarks</label>
          <textarea name="faculty_remarks" bind:value={deliveryForm.faculty_remarks} rows={2} class="w-full px-4 py-2 border border-gray-300 rounded-lg"></textarea>
        </div>

        <div class="flex justify-end gap-3 pt-4 border-t">
          <button type="button" on:click={closeDeliveryModal} class="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg">Cancel</button>
          <button type="submit" class="px-4 py-2 bg-green-600 text-white rounded-lg" disabled={submitting}>
            {submitting ? 'Saving...' : 'Save Delivery Record'}
          </button>
        </div>
      </form>
    </div>
  </div>
{/if}