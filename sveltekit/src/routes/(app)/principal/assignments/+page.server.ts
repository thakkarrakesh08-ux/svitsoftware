import type { PageServerLoad } from './$types';
import {
	assignmentContext,
	assignmentFiltersFromUrl,
	loadMasters,
	loadMonitorRows,
	rollupBy
} from '../../../../lib/server/assignments';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await assignmentContext(event, ['principal']);
	const filters = assignmentFiltersFromUrl(event.url);
	const [monitor, masters] = await Promise.all([loadMonitorRows(ctx, filters), loadMasters(ctx)]);
	const deptReport = rollupBy(monitor.rows, (r) => r.department_name ?? 'College-wide').sort((a, b) => a.name.localeCompare(b.name));
	const hodReport = rollupBy(monitor.rows, (r) => r.hod_name ?? 'No HOD assigned').sort((a, b) => a.name.localeCompare(b.name));
	const overdueByFaculty = rollupBy(
		monitor.rows.filter((r) => r.effective_status === 'overdue'),
		(r) => r.faculty_name
	).sort((a, b) => b.total - a.total);
	return {
		rows: monitor.rows.slice(0, 200),
		stats: monitor.stats,
		deptReport,
		hodReport,
		overdueByFaculty,
		colleges: masters.colleges,
		departments: masters.departments,
		filters,
		role: ctx.role
	};
};
