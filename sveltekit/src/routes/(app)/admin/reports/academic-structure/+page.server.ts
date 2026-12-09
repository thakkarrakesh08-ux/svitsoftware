import type { PageServerLoad } from './$types';
import { requireSuperAdmin } from '../../../../../lib/server/admin';
import { listColleges } from '../../../../../lib/server/academic-management';
import { buildAcademicReport } from '../../../../../lib/server/academic-reports';
import { REPORT_DEFINITIONS, isReportKey, type ReportKey } from '#lib/academic';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const context = await requireSuperAdmin(event);
	const requested = event.url.searchParams.get('report') ?? '';
	const key: ReportKey = isReportKey(requested) ? requested : 'college-structure';
	const collegeId = event.url.searchParams.get('college_id') ?? '';
	const [colleges, report] = await Promise.all([
		listColleges(context.supabase, context.university.id),
		buildAcademicReport(context.supabase, context.university.id, key, {
			college_id: collegeId,
			department_id: ''
		})
	]);
	return {
		university: context.university,
		colleges,
		report,
		key,
		collegeId,
		definitions: REPORT_DEFINITIONS
	};
};
