import type { PageServerLoad } from './$types';
import {
	leaveContext,
	loadAvailability,
	loadLeaveMasters
} from '../../../../../lib/server/leave';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await leaveContext(event, ['faculty', 'hod', 'principal']);
	const now = new Date();
	const raw = event.url.searchParams.get('month') ?? '';
	const match = /^(\d{4})-(\d{2})$/.exec(raw);
	const year = match ? Number(match[1]) : now.getFullYear();
	const month = match ? Math.min(12, Math.max(1, Number(match[2]))) : now.getMonth() + 1;
	const from = `${year}-${String(month).padStart(2, '0')}-01`;
	const to = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
	const [avail, masters] = await Promise.all([
		loadAvailability(ctx, {
			from,
			to,
			departmentId: event.url.searchParams.get('department') || undefined,
			collegeId: event.url.searchParams.get('college') || undefined
		}),
		loadLeaveMasters(ctx)
	]);
	const names = new Map(avail.people.map((p) => [p.id, p.full_name]));
	const holidaysByDate: Record<string, string> = {};
	for (const h of masters.holidays) {
		if (h.is_active && h.holiday_date >= from && h.holiday_date <= to) holidaysByDate[h.holiday_date] = h.holiday_name;
	}
	return {
		applications: avail.applications.map((a: any) => ({ ...a, faculty_name: names.get(a.faculty_id) ?? 'Faculty' })),
		holidaysByDate,
		year,
		month,
		monthLabel: new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
		departments: masters.departments,
		colleges: masters.colleges,
		role: ctx.role,
		filters: {
			department: event.url.searchParams.get('department') ?? '',
			college: event.url.searchParams.get('college') ?? ''
		}
	};
};
