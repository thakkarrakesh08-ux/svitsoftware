<script lang="ts">
  import { goto } from '$app/navigation';
  import { enhance } from '$app/forms';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  type LessonPlanUnit = (typeof data.plan.units)[number];
  type LessonPlanTopic = (typeof data.plan.topics)[number];

  type TimetableEntry = {
    id: string;
    effective_from?: string | null;
    subject?: { subject_name: string } | null;
    working_day?: { day_name: string } | null;
    time_slot?: { start_time: string; end_time: string } | null;
    room?: { room_name: string } | null;
  };

  // Form state
  let activeTab = $state('details');
  let saving = false;
  let showUnitModal = false;
  let editingUnit: LessonPlanUnit | null = null;
  let showTopicModal = false;
  let editingTopic: LessonPlanTopic | null = null;
  let showSessionModal = false;
  let timetableEntries: TimetableEntry[] = [];
  let selectedEntries: Set<string> = new Set();

  // Unit form
  let unitForm = {
    unit_number: 1,
    unit_title: '',
    unit_description: '',
    planned_lectures: 0,
    planned_hours: 0,
    unit_weightage: 0,
    planned_start_date: '',
    planned_end_date: '',
    sequence_order: 0,
  };

  // Topic form
  let topicForm = {
    unit_id: '',
    topic_title: '',
    subtopic: '',
    topic_description: '',
    learning_outcomes: '',
    teaching_method_id: '',
    teaching_aids: [] as string[],
    planned_lecture_count: 1,
    planned_duration_minutes: 50,
    planned_date: '',
    sequence_order: 0,
    assessment_method: '',
    reference_material: '',
    course_outcome_mapping: [] as string[],
    programme_outcome_mapping: [] as string[],
    status: 'PLANNED',
  };

  // Session form
  let sessionForm = {
    timetable_entry_id: '',
    unit_id: '',
    topic_id: '',
    planned_date: '',
  };

  // Load timetable entries for session mapping
  async function loadTimetableEntries() {
    if (!data.plan.id) return;
    try {
      const response = await fetch(`/api/faculty/lesson-plans/${data.plan.id}/timetable-entries`);
      if (response.ok) {
        timetableEntries = await response.json();
      }
    } catch (e) {
      console.error('Failed to load timetable entries', e);
    }
  }

  function openUnitModal(unit?: LessonPlanUnit) {
    editingUnit = unit;
    if (unit) {
      unitForm = {
        unit_number: unit.unit_number,
        unit_title: unit.unit_title,
        unit_description: unit.unit_description || '',
        planned_lectures: unit.planned_lectures,
        planned_hours: unit.planned_hours,
        unit_weightage: unit.unit_weightage,
        planned_start_date: unit.planned_start_date || '',
        planned_end_date: unit.planned_end_date || '',
        sequence_order: unit.sequence_order,
      };
    } else {
      unitForm = {
        unit_number: data.plan.units.length + 1,
        unit_title: '',
        unit_description: '',
        planned_lectures: 0,
        planned_hours: 0,
        unit_weightage: 0,
        planned_start_date: '',
        planned_end_date: '',
        sequence_order: data.plan.units.length,
      };
    }
    showUnitModal = true;
  }

  function closeUnitModal() {
    showUnitModal = false;
    editingUnit = null;
  }

  function openTopicModal(topic?: LessonPlanTopic) {
    editingTopic = topic;
    if (topic) {
      topicForm = {
        unit_id: topic.unit_id,
        topic_title: topic.topic_title,
        subtopic: topic.subtopic || '',
        topic_description: topic.topic_description || '',
        learning_outcomes: topic.learning_outcomes || '',
        teaching_method_id: topic.teaching_method_id || '',
        teaching_aids: topic.teaching_aids || [],
        planned_lecture_count: topic.planned_lecture_count,
        planned_duration_minutes: topic.planned_duration_minutes,
        planned_date: topic.planned_date || '',
        sequence_order: topic.sequence_order,
        assessment_method: topic.assessment_method || '',
        reference_material: topic.reference_material || '',
        course_outcome_mapping: topic.course_outcome_mapping || [],
        programme_outcome_mapping: topic.programme_outcome_mapping || [],
        status: topic.status,
      };
    } else {
      topicForm = {
        unit_id: data.plan.units[0]?.id || '',
        topic_title: '',
        subtopic: '',
        topic_description: '',
        learning_outcomes: '',
        teaching_method_id: '',
        teaching_aids: [],
        planned_lecture_count: 1,
        planned_duration_minutes: 50,
        planned_date: '',
        sequence_order: data.plan.topics.filter(t => t.unit_id === topicForm.unit_id).length,
        assessment_method: '',
        reference_material: '',
        course_outcome_mapping: [],
        programme_outcome_mapping: [],
        status: 'PLANNED',
      };
    }
    showTopicModal = true;
  }

  function closeTopicModal() {
    showTopicModal = false;
    editingTopic = null;
  }

  function openSessionModal() {
    showSessionModal = true;
    loadTimetableEntries();
  }

  function closeSessionModal() {
    showSessionModal = false;
    selectedEntries.clear();
  }

  async function submitUnit(form: HTMLFormElement) {
    saving = true;
    const fd = new FormData(form);
    fd.append('lesson_plan_id', data.plan.id);
    if (editingUnit) fd.append('id', editingUnit.id);

    const action = editingUnit ? 'updateUnit' : 'addUnit';
    const response = await fetch(`/faculty/lesson-plans/${data.plan.id}/edit?/${action}`, {
      method: 'POST',
      body: fd,
    });

    const result = await response.json();
    if (result.success) {
      closeUnitModal();
      goto(`/faculty/lesson-plans/${data.plan.id}/edit?updated=1`);
    } else {
      alert(result.error || 'Failed to save unit');
    }
    saving = false;
  }

  async function deleteUnit(id: string) {
    if (!confirm('Delete this unit? All topics in this unit will also be deleted.')) return;
    const fd = new FormData();
    fd.append('id', id);
    fd.append('lesson_plan_id', data.plan.id);
    const response = await fetch(`/faculty/lesson-plans/${data.plan.id}/edit?/deleteUnit`, {
      method: 'POST',
      body: fd,
    });
    const result = await response.json();
    if (result.success) {
      goto(`/faculty/lesson-plans/${data.plan.id}/edit?updated=1`);
    } else {
      alert(result.error || 'Failed to delete unit');
    }
  }

  async function submitTopic(form: HTMLFormElement) {
    saving = true;
    const fd = new FormData(form);
    fd.append('lesson_plan_id', data.plan.id);
    if (editingTopic) fd.append('id', editingTopic.id);

    const response = await fetch(`/faculty/lesson-plans/${data.plan.id}/edit?/${editingTopic ? 'updateTopic' : 'addTopic'}`, {
      method: 'POST',
      body: fd,
    });

    const result = await response.json();
    if (result.success) {
      closeTopicModal();
      goto(`/faculty/lesson-plans/${data.plan.id}/edit?updated=1`);
    } else {
      alert(result.error || 'Failed to save topic');
    }
    saving = false;
  }

  async function deleteTopic(id: string) {
    if (!confirm('Delete this topic?')) return;
    const fd = new FormData();
    fd.append('id', id);
    fd.append('lesson_plan_id', data.plan.id);
    const response = await fetch(`/faculty/lesson-plans/${data.plan.id}/edit?/deleteTopic`, {
      method: 'POST',
      body: fd,
    });
    const result = await response.json();
    if (result.success) {
      goto(`/faculty/lesson-plans/${data.plan.id}/edit?updated=1`);
    } else {
      alert(result.error || 'Failed to delete topic');
    }
  }

  async function createSession(form: HTMLFormElement) {
    saving = true;
    const fd = new FormData(form);
    fd.append('lesson_plan_id', data.plan.id);
    const response = await fetch(`/faculty/lesson-plans/${data.plan.id}/edit?/createSession`, {
      method: 'POST',
      body: fd,
    });
    const result = await response.json();
    if (result.success) {
      closeSessionModal();
      goto(`/faculty/lesson-plans/${data.plan.id}/edit?updated=1`);
    } else {
      alert(result.error || 'Failed to create session');
    }
    saving = false;
  }

  async function bulkCreateSessions() {
    if (selectedEntries.size === 0) {
      alert('Select at least one timetable entry');
      return;
    }
    saving = true;
    const mappings = Array.from(selectedEntries).map(entryId => {
      const entry = timetableEntries.find(e => e.id === entryId);
      return {
        timetable_entry_id: entryId,
        planned_date: entry?.effective_from || new Date().toISOString().split('T')[0],
        unit_id: topicForm.unit_id || null,
        topic_id: null,
      };
    });
    const fd = new FormData();
    fd.append('lesson_plan_id', data.plan.id);
    fd.append('mappings', JSON.stringify(mappings));
    const response = await fetch(`/faculty/lesson-plans/${data.plan.id}/edit?/bulkCreateSessions`, {
      method: 'POST',
      body: fd,
    });
    const result = await response.json();
    if (result.success) {
      closeSessionModal();
      goto(`/faculty/lesson-plans/${data.plan.id}/edit?updated=1`);
    } else {
      alert(result.error || 'Failed to create sessions');
    }
    saving = false;
  }

  function formatDateOnly(dateStr: string | null): string {
    if (!dateStr) return '';
    return dateStr.split('T')[0];
  }
</script>

<div class="space-y-6">
  <!-- Header -->
  <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
    <div>
      <h1 class="text-2xl font-bold text-gray-900">Edit Lesson Plan</h1>
      <p class="text-gray-600">{data.plan.lesson_plan_number} · {data.plan.title}</p>
    </div>
    <div class="flex gap-2">
      <a href="/faculty/lesson-plans/{data.plan.id}" class="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200">View</a>
      {#if data.plan.status === 'DRAFT' || data.plan.status === 'REJECTED' || data.plan.status === 'RETURNED_FOR_REVISION'}
        <button class="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700">Submit for Approval</button>
      {/if}
    </div>
  </div>

  <!-- Tab Navigation -->
  <div class="bg-white rounded-xl shadow-sm border border-gray-200">
    <nav class="border-b border-gray-200" aria-label="Edit sections">
      <ul class="flex flex-wrap -mb-px">
        <li>
          <button
            class={`
              px-4 py-3 text-sm font-medium border-b-2 transition-colors
              ${activeTab === 'details' ? 'border-primary-600 text-primary-600' : 'border-transparent text-gray-500 hover:text-gray-700'}
            `}
            onclick={() => activeTab = 'details'}
          >
            Basic Details
          </button>
        </li>
        <li>
          <button
            class={`
              px-4 py-3 text-sm font-medium border-b-2 transition-colors
              ${activeTab === 'units' ? 'border-primary-600 text-primary-600' : 'border-transparent text-gray-500 hover:text-gray-700'}
            `}
            onclick={() => activeTab = 'units'}
          >
            Units ({data.plan.units.length})
          </button>
        </li>
        <li>
          <button
            class={`
              px-4 py-3 text-sm font-medium border-b-2 transition-colors
              ${activeTab === 'topics' ? 'border-primary-600 text-primary-600' : 'border-transparent text-gray-500 hover:text-gray-700'}
            `}
            onclick={() => activeTab = 'topics'}
          >
            Topics ({data.plan.topics.length})
          </button>
        </li>
        <li>
          <button
            class={`
              px-4 py-3 text-sm font-medium border-b-2 transition-colors
              ${activeTab === 'sessions' ? 'border-primary-600 text-primary-600' : 'border-transparent text-gray-500 hover:text-gray-700'}
            `}
            onclick={() => activeTab = 'sessions'}
          >
            Timetable Sessions ({data.plan.sessions.length})
          </button>
        </li>
      </ul>
    </nav>

    <div class="p-6">
      <!-- Basic Details Tab -->
      {#if activeTab === 'details'}
        <form method="POST" action="?/update" use:enhance class="space-y-6 max-w-3xl">
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-1">Lesson Plan Number</label>
              <input name="lesson_plan_number" value={data.plan.lesson_plan_number} class="w-full px-4 py-2 border border-gray-300 rounded-lg" required />
            </div>
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-1">Template</label>
              <select name="lesson_plan_template_id" class="w-full px-4 py-2 border border-gray-300 rounded-lg">
                <option value="">Default</option>
                {#each data.options.templates as tpl}
                  <option value={tpl.id} selected={tpl.id === data.plan.lesson_plan_template_id}>{tpl.template_name}</option>
                {/each}
              </select>
            </div>
          </div>
          <div>
            <label class="block text-sm font-medium text-gray-700 mb-1">Title</label>
            <input name="title" value={data.plan.title} class="w-full px-4 py-2 border border-gray-300 rounded-lg" required />
          </div>
          <div>
            <label class="block text-sm font-medium text-gray-700 mb-1">Subject Objectives</label>
            <textarea name="subject_objectives" rows={4} class="w-full px-4 py-2 border border-gray-300 rounded-lg" required>{data.plan.subject_objectives || ''}</textarea>
          </div>
          <div class="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div><label class="block text-sm font-medium text-gray-700 mb-1">Total Units</label><input name="total_units" type="number" value={data.plan.total_units} class="w-full px-4 py-2 border border-gray-300 rounded-lg" /></div>
            <div><label class="block text-sm font-medium text-gray-700 mb-1">Total Topics</label><input name="total_topics" type="number" value={data.plan.total_topics} class="w-full px-4 py-2 border border-gray-300 rounded-lg" /></div>
            <div><label class="block text-sm font-medium text-gray-700 mb-1">Planned Lectures</label><input name="planned_lectures" type="number" value={data.plan.planned_lectures} class="w-full px-4 py-2 border border-gray-300 rounded-lg" /></div>
            <div><label class="block text-sm font-medium text-gray-700 mb-1">Planned Hours</label><input name="planned_hours" type="number" step="0.5" value={data.plan.planned_hours} class="w-full px-4 py-2 border border-gray-300 rounded-lg" /></div>
          </div>
          <div class="flex justify-end gap-3 pt-4 border-t">
            <button type="submit" class="px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700" disabled={saving}>
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>

      {:else if activeTab === 'units'}
        <div class="space-y-4">
          <div class="flex justify-between items-center">
            <h3 class="text-lg font-semibold">Units</h3>
            <button onclick={() => openUnitModal()} class="px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700">Add Unit</button>
          </div>
          {#if data.plan.units.length === 0}
            <div class="text-center py-12 text-gray-500">No units yet. Click "Add Unit" to create one.</div>
          {:else}
            <div class="overflow-x-auto">
              <table class="min-w-full divide-y divide-gray-200">
                <thead class="bg-gray-50">
                  <tr>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">#</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Title</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Description</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Lectures</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Hours</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Weightage</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Period</th>
                    <th class="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Actions</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-gray-200">
                  {#each data.plan.units as unit}
                    <tr>
                      <td class="px-4 py-3 text-sm font-medium">{unit.unit_number}</td>
                      <td class="px-4 py-3 text-sm">{unit.unit_title}</td>
                      <td class="px-4 py-3 text-sm text-gray-500 max-w-xs truncate">{unit.unit_description || '—'}</td>
                      <td class="px-4 py-3 text-sm">{unit.planned_lectures}</td>
                      <td class="px-4 py-3 text-sm">{unit.planned_hours}</td>
                      <td class="px-4 py-3 text-sm">{unit.unit_weightage}%</td>
                      <td class="px-4 py-3 text-sm text-gray-500">{formatDateOnly(unit.planned_start_date)} - {formatDateOnly(unit.planned_end_date)}</td>
                      <td class="px-4 py-3 text-right">
                        <button onclick={() => openUnitModal(unit)} class="text-primary-600 hover:text-primary-800 text-sm mr-2">Edit</button>
                        <button onclick={() => deleteUnit(unit.id)} class="text-red-600 hover:text-red-800 text-sm">Delete</button>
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
          <div class="flex justify-between items-center">
            <h3 class="text-lg font-semibold">Topics</h3>
            <button onclick={() => openTopicModal()} class="px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700">Add Topic</button>
          </div>
          {#if data.plan.topics.length === 0}
            <div class="text-center py-12 text-gray-500">No topics yet. Click "Add Topic" to create one.</div>
          {:else}
            <div class="overflow-x-auto">
              <table class="min-w-full divide-y divide-gray-200">
                <thead class="bg-gray-50">
                  <tr>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Unit</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Topic / Subtopic</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Lectures</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Duration</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Date</th>
                    <th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
                    <th class="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Actions</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-gray-200">
                  {#each data.plan.topics as topic}
                    <tr>
                      <td class="px-4 py-3 text-sm">{data.plan.units.find(u => u.id === topic.unit_id)?.unit_number || '—'}</td>
                      <td class="px-4 py-3 text-sm">{topic.topic_title} {#if topic.subtopic}<span class="text-gray-500 ml-1">→ {topic.subtopic}</span>{/if}</td>
                      <td class="px-4 py-3 text-sm">{topic.planned_lecture_count}</td>
                      <td class="px-4 py-3 text-sm">{topic.planned_duration_minutes} min</td>
                      <td class="px-4 py-3 text-sm text-gray-500">{formatDateOnly(topic.planned_date)}</td>
                      <td class="px-4 py-3">
                        <span class="inline-flex px-2 py-1 text-xs font-semibold rounded-full bg-gray-100 text-gray-800">{topic.status}</span>
                      </td>
                      <td class="px-4 py-3 text-right">
                        <button onclick={() => openTopicModal(topic)} class="text-primary-600 hover:text-primary-800 text-sm mr-2">Edit</button>
                        <button onclick={() => deleteTopic(topic.id)} class="text-red-600 hover:text-red-800 text-sm">Delete</button>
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
          <div class="flex justify-between items-center">
            <h3 class="text-lg font-semibold">Timetable Sessions</h3>
            <button onclick={openSessionModal} class="px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700">Map Sessions</button>
          </div>
          {#if data.plan.sessions.length === 0}
            <div class="text-center py-12 text-gray-500">No sessions mapped yet.</div>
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
                      <td class="px-4 py-3 text-sm">{formatDateOnly(session.planned_date)}</td>
                      <td class="px-4 py-3 text-sm">{session.timetable_entry?.working_day?.day_name || '—'}</td>
                      <td class="px-4 py-3 text-sm">{session.planned_start_time} - {session.planned_end_time}</td>
                      <td class="px-4 py-3 text-sm">{session.unit ? `U${session.unit.unit_number}: ${session.unit.unit_title}` : '—'} {#if session.topic}<br><span class="text-gray-500">{session.topic.topic_title}</span>{/if}</td>
                      <td class="px-4 py-3 text-sm text-gray-500">{session.timetable_entry?.room?.room_name || '—'}</td>
                      <td class="px-4 py-3">
                        <span class="inline-flex px-2 py-1 text-xs font-semibold rounded-full bg-blue-100 text-blue-800">{session.session_status}</span>
                      </td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {/if}
        </div>
      {/if}
    </div>
  </div>

  <!-- Unit Modal -->
  {#if showUnitModal}
    <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div class="bg-white rounded-xl shadow-xl max-w-2xl w-full mx-4 max-h-[90vh] overflow-y-auto">
        <div class="p-6 border-b">
          <h3 class="text-lg font-semibold">{editingUnit ? 'Edit Unit' : 'Add Unit'}</h3>
        </div>
        <form onsubmit={(event) => { event.preventDefault(); submitUnit(event.currentTarget); }} class="p-6 space-y-4">
          <input type="hidden" name="lesson_plan_id" value={data.plan.id} />
          {#if editingUnit}<input type="hidden" name="id" value={editingUnit.id} />{/if}
          <div class="grid grid-cols-2 gap-4">
            <div><label class="block text-sm font-medium mb-1">Unit Number</label><input name="unit_number" type="number" bind:value={unitForm.unit_number} class="w-full px-4 py-2 border border-gray-300 rounded-lg" required /></div>
            <div><label class="block text-sm font-medium mb-1">Sequence Order</label><input name="sequence_order" type="number" bind:value={unitForm.sequence_order} class="w-full px-4 py-2 border border-gray-300 rounded-lg" /></div>
          </div>
          <div><label class="block text-sm font-medium mb-1">Unit Title *</label><input name="unit_title" bind:value={unitForm.unit_title} class="w-full px-4 py-2 border border-gray-300 rounded-lg" required /></div>
          <div><label class="block text-sm font-medium mb-1">Description</label><textarea name="unit_description" bind:value={unitForm.unit_description} rows={3} class="w-full px-4 py-2 border border-gray-300 rounded-lg"></textarea></div>
          <div class="grid grid-cols-2 gap-4">
            <div><label class="block text-sm font-medium mb-1">Planned Lectures</label><input name="planned_lectures" type="number" bind:value={unitForm.planned_lectures} class="w-full px-4 py-2 border border-gray-300 rounded-lg" /></div>
            <div><label class="block text-sm font-medium mb-1">Planned Hours</label><input name="planned_hours" type="number" step="0.5" bind:value={unitForm.planned_hours} class="w-full px-4 py-2 border border-gray-300 rounded-lg" /></div>
          </div>
          <div><label class="block text-sm font-medium mb-1">Weightage %</label><input name="unit_weightage" type="number" step="0.1" bind:value={unitForm.unit_weightage} class="w-full px-4 py-2 border border-gray-300 rounded-lg" /></div>
          <div class="grid grid-cols-2 gap-4">
            <div><label class="block text-sm font-medium mb-1">Start Date</label><input name="planned_start_date" type="date" bind:value={unitForm.planned_start_date} class="w-full px-4 py-2 border border-gray-300 rounded-lg" /></div>
            <div><label class="block text-sm font-medium mb-1">End Date</label><input name="planned_end_date" type="date" bind:value={unitForm.planned_end_date} class="w-full px-4 py-2 border border-gray-300 rounded-lg" /></div>
          </div>
          <div class="flex justify-end gap-3 pt-4 border-t">
            <button type="button" onclick={closeUnitModal} class="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg">Cancel</button>
            <button type="submit" class="px-4 py-2 bg-primary-600 text-white rounded-lg" disabled={saving}>{saving ? 'Saving...' : (editingUnit ? 'Update' : 'Add')}</button>
          </div>
        </form>
      </div>
    </div>
  {/if}

  <!-- Topic Modal -->
  {#if showTopicModal}
    <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div class="bg-white rounded-xl shadow-xl max-w-3xl w-full mx-4 max-h-[90vh] overflow-y-auto">
        <div class="p-6 border-b">
          <h3 class="text-lg font-semibold">{editingTopic ? 'Edit Topic' : 'Add Topic'}</h3>
        </div>
        <form onsubmit={(event) => { event.preventDefault(); submitTopic(event.currentTarget); }} class="p-6 space-y-4">
          <input type="hidden" name="lesson_plan_id" value={data.plan.id} />
          {#if editingTopic}<input type="hidden" name="id" value={editingTopic.id} />{/if}
          <div><label class="block text-sm font-medium mb-1">Unit *</label><select name="unit_id" bind:value={topicForm.unit_id} class="w-full px-4 py-2 border border-gray-300 rounded-lg" required>{#each data.plan.units as u}<option value={u.id}>U{u.unit_number}: {u.unit_title}</option>{/each}</select></div>
          <div><label class="block text-sm font-medium mb-1">Topic Title *</label><input name="topic_title" bind:value={topicForm.topic_title} class="w-full px-4 py-2 border border-gray-300 rounded-lg" required /></div>
          <div><label class="block text-sm font-medium mb-1">Subtopic</label><input name="subtopic" bind:value={topicForm.subtopic} class="w-full px-4 py-2 border border-gray-300 rounded-lg" /></div>
          <div><label class="block text-sm font-medium mb-1">Description</label><textarea name="topic_description" bind:value={topicForm.topic_description} rows={2} class="w-full px-4 py-2 border border-gray-300 rounded-lg"></textarea></div>
          <div><label class="block text-sm font-medium mb-1">Learning Outcomes</label><textarea name="learning_outcomes" bind:value={topicForm.learning_outcomes} rows={2} class="w-full px-4 py-2 border border-gray-300 rounded-lg"></textarea></div>
          <div class="grid grid-cols-2 gap-4">
            <div><label class="block text-sm font-medium mb-1">Teaching Method</label><select name="teaching_method_id" bind:value={topicForm.teaching_method_id} class="w-full px-4 py-2 border border-gray-300 rounded-lg"><option value="">Select...</option>{#each data.teachingMethods as m}<option value={m.id}>{m.method_name}</option>{/each}</select></div>
            <div><label class="block text-sm font-medium mb-1">Planned Lectures</label><input name="planned_lecture_count" type="number" bind:value={topicForm.planned_lecture_count} class="w-full px-4 py-2 border border-gray-300 rounded-lg" /></div>
          </div>
          <div class="grid grid-cols-2 gap-4">
            <div><label class="block text-sm font-medium mb-1">Duration (min)</label><input name="planned_duration_minutes" type="number" bind:value={topicForm.planned_duration_minutes} class="w-full px-4 py-2 border border-gray-300 rounded-lg" /></div>
            <div><label class="block text-sm font-medium mb-1">Planned Date</label><input name="planned_date" type="date" bind:value={topicForm.planned_date} class="w-full px-4 py-2 border border-gray-300 rounded-lg" /></div>
          </div>
          <div><label class="block text-sm font-medium mb-1">Teaching Aids</label><select name="teaching_aids" multiple bind:value={topicForm.teaching_aids} class="w-full px-4 py-2 border border-gray-300 rounded-lg h-24">{#each data.teachingAids as a}<option value={a.id}>{a.aid_name}</option>{/each}</select></div>
          <div class="grid grid-cols-2 gap-4">
            <div><label class="block text-sm font-medium mb-1">Assessment Method</label><input name="assessment_method" bind:value={topicForm.assessment_method} class="w-full px-4 py-2 border border-gray-300 rounded-lg" /></div>
            <div><label class="block text-sm font-medium mb-1">Reference Material</label><input name="reference_material" bind:value={topicForm.reference_material} class="w-full px-4 py-2 border border-gray-300 rounded-lg" /></div>
          </div>
          <div class="grid grid-cols-2 gap-4">
            <div><label class="block text-sm font-medium mb-1">CO Mapping</label><select name="course_outcome_mapping" multiple bind:value={topicForm.course_outcome_mapping} class="w-full px-4 py-2 border border-gray-300 rounded-lg h-24">{#each data.courseOutcomes as co}<option value={co.id}>{co.outcome_code}: {co.outcome_description}</option>{/each}</select></div>
            <div><label class="block text-sm font-medium mb-1">PO Mapping</label><select name="programme_outcome_mapping" multiple bind:value={topicForm.programme_outcome_mapping} class="w-full px-4 py-2 border border-gray-300 rounded-lg h-24">{#each data.courseOutcomes as po}<option value={po.id}>{po.outcome_code}: {po.outcome_description}</option>{/each}</select></div>
          </div>
          <div class="flex justify-end gap-3 pt-4 border-t">
            <button type="button" onclick={closeTopicModal} class="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg">Cancel</button>
            <button type="submit" class="px-4 py-2 bg-primary-600 text-white rounded-lg" disabled={saving}>{saving ? 'Saving...' : (editingTopic ? 'Update' : 'Add')}</button>
          </div>
        </form>
      </div>
    </div>
  {/if}

  <!-- Session Modal -->
  {#if showSessionModal}
    <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div class="bg-white rounded-xl shadow-xl max-w-3xl w-full mx-4 max-h-[90vh] overflow-y-auto">
        <div class="p-6 border-b flex justify-between items-center">
          <h3 class="text-lg font-semibold">Map Timetable Sessions</h3>
          <button onclick={closeSessionModal} class="text-gray-500 hover:text-gray-700 text-xl">&times;</button>
        </div>
        <div class="p-6 space-y-4">
          <p class="text-sm text-gray-600">Select timetable entries to map to this lesson plan. Sessions will be created for the selected entries.</p>
          <div class="max-h-64 overflow-y-auto border border-gray-200 rounded-lg">
            {#if timetableEntries.length === 0}
              <div class="p-4 text-center text-gray-500">No timetable entries available for mapping.</div>
            {:else}
              {#each timetableEntries as entry}
                <label class="flex items-center p-3 hover:bg-gray-50 border-b border-gray-100 last:border-0 cursor-pointer">
                  <input type="checkbox" value={entry.id} checked={selectedEntries.has(entry.id)} onchange={(e) => e.currentTarget.checked ? selectedEntries.add(entry.id) : selectedEntries.delete(entry.id)} class="w-4 h-4 text-primary-600 border-gray-300 rounded" />
                  <div class="ml-3">
                    <p class="font-medium text-sm">{entry.subject?.subject_name || 'Subject'} - {entry.working_day?.day_name} {entry.time_slot?.start_time}-{entry.time_slot?.end_time}</p>
                    <p class="text-xs text-gray-500">Room: {entry.room?.room_name || 'TBA'} | Date: {entry.effective_from || 'TBA'}</p>
                  </div>
                </label>
              {/each}
            {/if}
          </div>
          <div class="flex justify-end gap-3 pt-4 border-t">
            <button onclick={closeSessionModal} class="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg">Cancel</button>
            <button onclick={bulkCreateSessions} class="px-4 py-2 bg-primary-600 text-white rounded-lg" disabled={saving || selectedEntries.size === 0}>{saving ? 'Creating...' : `Create ${selectedEntries.size} Session(s)`}</button>
          </div>
        </div>
      </div>
    </div>
  {/if}
</div>