import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { warnContext, loadWarningsList, loadCategories, loadSeverities, loadDepartments, loadColleges, isManagerRole, WARNING_STATUSES, formatWarningDate, isOverdue } from '../../../../lib/server/warnings';

export const load: PageServerLoad = async (event) => {
	const context = await warnContext(event);
	if (context.role !== 'principal' && context.role !== 'university_admin') {
		redirect(303, '/unauthorized');
	}

	const selectedAssignment = context.roleAssignments.find((a) => a.id === context.selectedRoleId);
	const collegeId = context.role === 'principal' ? selectedAssignment?.college_id ?? null : null;

	const academicYear = event.url.searchParams.get('academicYear') ?? '';
	const status = event.url.searchParams.get('status') ?? 'all';
	const q = event.url.searchParams.get('q') ?? '';
	const recipientType = event.url.searchParams.get('recipientType') ?? 'all';
	const category = event.url.searchParams.get('category') ?? '';
	const severity = event.url.searchParams.get('severity') ?? '';
	const departmentId = event.url.searchParams.get('departmentId') || undefined;
	const from = event.url.searchParams.get('from') ?? '';
	const to = event.url.searchParams.get('to') ?? '';

	let rangeFrom = from, rangeTo = to;
	if (academicYear) {
		const y = parseInt(academicYear, 10);
		if (!Number.isNaN(y)) { rangeFrom = `${y}-04-01`; rangeTo = `${y + 1}-03-31`; }
	}

	const [rows, categories, severities, departments] = await Promise.all([
		loadWarningsList(context, { status, q, recipientType, category, severity, departmentId, collegeId: collegeId ?? undefined, from: rangeFrom, to: rangeTo }),
		loadCategories(context, { collegeId, recipientType: null }),
		loadSeverities(context),
		loadDepartments(context, { collegeId })
	]);

	const warnings = rows.rows ?? [];
	const deptNames = new Map((departments as any[]).map((d) => [d.id, d.department_name]));

	const stats = {
		total: warnings.length,
		student: warnings.filter((w) => w.subject_type === 'student').length,
		faculty: warnings.filter((w) => w.subject_type === 'faculty').length,
		normal: warnings.filter((w) => ['advisory', 'low'].includes(w.severity)).length,
		serious: warnings.filter((w) => ['medium', 'high'].includes(w.severity)).length,
		final: warnings.filter((w) => w.severity === 'critical').length,
		pendingAck: warnings.filter((w) => ['issued', 'viewed'].includes(w.status)).length,
		pendingReply: warnings.filter((w) => w.status === 'replied').length,
		overdue: warnings.filter((w) => isOverdue(w.respond_by, w.status) || isOverdue(w.action_deadline, w.status)).length,
		resolved: warnings.filter((w) => w.status === 'resolved').length,
		escalated: warnings.filter((w) => w.status === 'escalated').length
	};

	const deptReport = new Map<string, { total: number; student: number; faculty: number; resolved: number }>();
	for (const w of warnings) {
		const key = w.department_id ?? 'unassigned';
		if (!deptReport.has(key)) deptReport.set(key, { total: 0, student: 0, faculty: 0, resolved: 0 });
		const d = deptReport.get(key)!;
		d.total++; if (w.subject_type === 'student') d.student++; else d.faculty++; if (w.status === 'resolved') d.resolved++;
	}

	const issuerIds = [...new Set(warnings.map((w) => w.issued_by).filter(Boolean))];
	let issuerNames = new Map<string, string>();
	if (issuerIds.length) {
		const { data: profiles } = await context.supabase.from('profiles').select('id, full_name').in('id', issuerIds);
		for (const p of profiles ?? []) issuerNames.set(p.id, p.full_name);
	}

	const hodReport = new Map<string, { name: string; total: number; resolved: number }>();
	for (const w of warnings) {
		const key = w.issued_by ?? 'system';
		if (!hodReport.has(key)) hodReport.set(key, { name: issuerNames.get(key) ?? 'Unknown', total: 0, resolved: 0 });
		const d = hodReport.get(key)!; d.total++; if (w.status === 'resolved') d.resolved++;
	}

	const [recipientsResult] = await Promise.all([
		context.supabase.from('warning_recipients').select('recipient_profile_id, recipient_name, recipient_type, warning_id')
	]);

	const recipientCounts = new Map<string, { name: string; type: string; count: number }>();
	for (const r of recipientsResult.data ?? []) {
		if (!r.recipient_profile_id) continue;
		const key = r.recipient_profile_id;
		if (!recipientCounts.has(key)) recipientCounts.set(key, { name: r.recipient_name, type: r.recipient_type, count: 0 });
		recipientCounts.get(key)!.count++;
	}
	const repeated = Array.from(recipientCounts.values()).filter((c) => c.count >= 2).sort((a, b) => b.count - a.count).slice(0, 10);

	return {
		...rows,
		categories, severities, departments,
		role: context.role,
		university: context.university,
		collegeId,
		stats,
		deptReport: Array.from(deptReport.entries()).map(([id, d]) => ({ department: deptNames.get(id) ?? 'Unassigned', ...d })),
		hodReport: Array.from(hodReport.entries()).map(([id, d]) => d),
		repeated,
		title: 'College warnings',
		filters: { academicYear, status, q, recipientType, category, severity, departmentId: departmentId ?? '', collegeId: collegeId ?? '', from: rangeFrom, to: rangeTo },
		statuses: WARNING_STATUSES,
		recipientTypes: [
			{ value: 'all', label: 'All' },
			{ value: 'student', label: 'Students' },
			{ value: 'faculty', label: 'Faculty' }
		],
		formatWarningDate
	};
};
