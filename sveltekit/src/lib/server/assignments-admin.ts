import { fail, redirect } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { actionFail, formContext, textField, uuidOrNull } from './module-utils';

type Client = Awaited<ReturnType<typeof formContext>>['supabase'];

export async function loadAssignmentOptions(supabase: Client, universityId: string) {
	const [departmentsResult, classesResult, subjectsResult, facultyResult] = await Promise.all([
		supabase
			.from('departments')
			.select('id, department_name, college_id')
			.eq('university_id', universityId)
			.order('department_name'),
		supabase.from('classes').select('id, name, semester, division, department_id, is_active').order('name'),
		supabase
			.from('subjects')
			.select('id, code, name, subject_code, subject_name, department_id, is_active')
			.eq('university_id', universityId)
			.order('name'),
		supabase.from('faculty').select('profile_id, employee_number')
	]);
	for (const r of [departmentsResult, classesResult, subjectsResult, facultyResult]) {
		if (r.error) throw r.error;
	}
	const departmentIds = new Set((departmentsResult.data ?? []).map((d) => d.id));
	const departmentNames = new Map((departmentsResult.data ?? []).map((d) => [d.id, d.department_name]));
	const classes = (classesResult.data ?? []).filter((c) => departmentIds.has(c.department_id));
	const profilesResult = (facultyResult.data ?? []).length
		? await supabase
				.from('profiles')
				.select('id, full_name')
				.in('id', (facultyResult.data ?? []).map((f) => f.profile_id))
		: { data: [], error: null };
	if (profilesResult.error) throw profilesResult.error;
	const profileNames = new Map((profilesResult.data ?? []).map((p) => [p.id, p.full_name]));
	const faculty = (facultyResult.data ?? []).map((f) => ({
		profile_id: f.profile_id,
		employee_number: f.employee_number,
		full_name: profileNames.get(f.profile_id) ?? f.profile_id
	}));
	return {
		departments: departmentsResult.data ?? [],
		departmentNames,
		classes,
		subjects: subjectsResult.data ?? [],
		faculty
	};
}

export async function loadAssignments(
	supabase: Client,
	universityId: string,
	filters: { q: string; class_id: string }
) {
	const options = await loadAssignmentOptions(supabase, universityId);
	let query = supabase.from('assignments').select('*', { count: 'exact' });
	if (filters.class_id) query = query.eq('class_id', filters.class_id);
	const search = filters.q.replace(/[(),]/g, ' ').trim();
	if (search) query = query.ilike('title', `%${search}%`);
	const result = await query.order('due_at', { ascending: true }).limit(200);
	if (result.error) throw new Error(`Unable to load assignments: ${result.error.message}`);

	const classNames = new Map(
		options.classes.map((c) => [c.id, `${c.name} · Sem ${c.semester} · Div ${c.division}`])
	);
	const subjectNames = new Map(
		options.subjects.map((s) => [s.id, `${s.subject_code ?? s.code} · ${s.subject_name ?? s.name}`])
	);
	const facultyNames = new Map(options.faculty.map((f) => [f.profile_id, f.full_name]));
	const rows = (result.data ?? []).map((row) => ({
		...row,
		class_label: classNames.get(row.class_id) ?? 'Unknown class',
		subject_label: subjectNames.get(row.subject_id) ?? 'Unknown subject',
		faculty_name: facultyNames.get(row.faculty_id) ?? 'Unknown faculty'
	}));
	return { rows, total: result.count ?? rows.length, options };
}

const assignmentSchema = z.object({
	class_id: z.string().uuid('Select a class.'),
	subject_id: z.string().uuid('Select a subject.'),
	faculty_id: z.string().uuid('Select a faculty member.'),
	title: z.string().trim().min(1, 'Title is required.').max(200),
	description: z.string().trim().max(5000).optional().default(''),
	due_at: z.string().min(1, 'Due date/time is required.')
});

function parseAssignment(formData: FormData) {
	return assignmentSchema.safeParse({
		class_id: textField(formData, 'class_id'),
		subject_id: textField(formData, 'subject_id'),
		faculty_id: textField(formData, 'faculty_id'),
		title: textField(formData, 'title'),
		description: textField(formData, 'description'),
		due_at: textField(formData, 'due_at')
	});
}

function toIso(dueAt: string) {
	const date = new Date(dueAt);
	return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export async function createAssignmentAction(event: RequestEvent) {
	const context = await formContext(event);
	const formData = await event.request.formData();
	const parsed = parseAssignment(formData);
	if (!parsed.success) return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check the assignment details.' });
	const dueAt = toIso(parsed.data.due_at);
	if (!dueAt) return fail(400, { error: 'Enter a valid due date and time.' });
	const result = await context.supabase
		.from('assignments')
		.insert({
			class_id: parsed.data.class_id,
			subject_id: parsed.data.subject_id,
			faculty_id: parsed.data.faculty_id,
			title: parsed.data.title,
			description: parsed.data.description,
			due_at: dueAt
		})
		.select('id')
		.maybeSingle();
	if (result.error) return actionFail(result.error);
	redirect(303, '/admin/assignments?success=created');
}

export async function updateAssignmentAction(event: RequestEvent) {
	const context = await formContext(event);
	const formData = await event.request.formData();
	const id = uuidOrNull(formData.get('id'));
	if (!id) return fail(400, { error: 'Invalid assignment.' });
	const parsed = parseAssignment(formData);
	if (!parsed.success) return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check the assignment details.' });
	const dueAt = toIso(parsed.data.due_at);
	if (!dueAt) return fail(400, { error: 'Enter a valid due date and time.' });
	const result = await context.supabase
		.from('assignments')
		.update({
			class_id: parsed.data.class_id,
			subject_id: parsed.data.subject_id,
			faculty_id: parsed.data.faculty_id,
			title: parsed.data.title,
			description: parsed.data.description,
			due_at: dueAt
		})
		.eq('id', id)
		.select('id')
		.maybeSingle();
	if (result.error) return actionFail(result.error);
	if (!result.data) return fail(404, { error: 'Assignment not found.' });
	redirect(303, '/admin/assignments?success=updated');
}

export async function deleteAssignmentAction(event: RequestEvent) {
	const context = await formContext(event);
	const formData = await event.request.formData();
	const id = uuidOrNull(formData.get('id'));
	if (!id) return fail(400, { error: 'Invalid assignment.' });
	const result = await context.supabase
		.from('assignments')
		.delete()
		.eq('id', id)
		.select('id')
		.maybeSingle();
	if (result.error) return actionFail(result.error);
	if (!result.data) return fail(404, { error: 'Assignment not found.' });
	redirect(303, '/admin/assignments?success=deleted');
}
