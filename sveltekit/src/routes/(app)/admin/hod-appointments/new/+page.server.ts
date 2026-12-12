import type { Actions, PageServerLoad } from './$types';
import {
	createHodAppointmentAction,
	loadNewHodAppointmentPage
} from '#lib/server/hod-appointments';

export const load: PageServerLoad = loadNewHodAppointmentPage;

export const actions: Actions = {
	create: createHodAppointmentAction
};
