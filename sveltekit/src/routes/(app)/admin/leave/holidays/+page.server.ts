import type { Actions, PageServerLoad, RequestEvent } from './$types';
import {
	handleLeaveAction,
	leaveContext,
	loadLeaveMasters
} from '../../../../../lib/server/leave';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await leaveContext(event, ['university_admin']);
	const masters = await loadLeaveMasters(ctx);
	const editId = event.url.searchParams.get('edit') ?? '';
	return {
		holidays: masters.holidays,
		weeklyOffRules: masters.weeklyOffRules,
		colleges: masters.colleges,
		departments: masters.departments,
		employmentTypes: masters.employmentTypes,
		editingHoliday: masters.holidays.find((h: any) => h.id === editId) ?? null,
		isAdmin: true,
		ownCollegeId: null
	};
};

async function act(event: RequestEvent, name: string) {
	const ctx = await leaveContext(event, ['university_admin']);
	return handleLeaveAction(ctx, name, await event.request.formData());
}

export const actions: Actions = {
	holiday: (event) => act(event, 'holiday'),
	importHolidays: (event) => act(event, 'importHolidays'),
	weeklyOff: (event) => act(event, 'weeklyOff')
};
