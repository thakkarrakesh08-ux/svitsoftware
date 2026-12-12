import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	loadEditHodAppointmentPage,
	updateHodAppointmentAction
} from '#lib/server/hod-appointments';

export const load: PageServerLoad = async (event) => {
	if (!/^[0-9a-f-]{36}$/i.test(event.params.id)) error(404, 'HOD appointment not found.');
	return loadEditHodAppointmentPage(event, event.params.id);
};

export const actions: Actions = {
	update: updateHodAppointmentAction
};
