import type { PageServerLoad } from './$types';
import {
	leaveContext,
	leaveFiltersFromUrl,
	leaveReportTitle,
	loadFacultyPeople,
	loadLeaveMasters,
	loadLeaveReportRows,
	REPORT_KEYS,
	type LeaveReportKey
} from '../../../../../lib/server/leave';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await leaveContext(event, ['principal']);
	const filters = leaveFiltersFromUrl(event.url);
	const requested = event.url.searchParams.get('report') ?? 'register';
	const report = (REPORT_KEYS as readonly string[]).includes(requested) ? (requested as LeaveReportKey) : 'register';
	const [rows, masters, people] = await Promise.all([
		loadLeaveReportRows(ctx, report, filters),
		loadLeaveMasters(ctx),
		loadFacultyPeople(ctx)
	]);
	return {
		rows: rows.slice(0, 200),
		totalPreview: rows.length,
		report,
		reportTitle: leaveReportTitle(report),
		reports: REPORT_KEYS.map((k) => ({ key: k, label: leaveReportTitle(k as LeaveReportKey) })),
		headers: rows.length ? Object.keys(rows[0]) : [],
		types: masters.types,
		departments: masters.departments,
		colleges: masters.colleges.filter((c: any) => c.id === ctx.collegeId),
		people,
		filters,
		basePath: '/principal/leave/reports'
	};
};
