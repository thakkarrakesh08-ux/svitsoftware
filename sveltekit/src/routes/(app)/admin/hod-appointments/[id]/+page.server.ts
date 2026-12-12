import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	approveHodAppointmentAction,
	cancelHodAppointmentAction,
	loadHodAppointmentDetailPage,
	rejectHodAppointmentAction
} from '#lib/server/hod-appointments';

export const load: PageServerLoad = async (event) => {
	if (!/^[0-9a-f-]{36}$/i.test(event.params.id)) error(404, 'HOD appointment not found.');
	return loadHodAppointmentDetailPage(event, event.params.id);
};

export const actions: Actions = {
	approve: approveHodAppointmentAction,
	reject: rejectHodAppointmentAction,
	cancel: cancelHodAppointmentAction
};
