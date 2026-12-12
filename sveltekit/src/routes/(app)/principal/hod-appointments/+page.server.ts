import type { Actions, PageServerLoad } from './$types';
import {
	loadPrincipalHodAppointmentsPage,
	recommendHodAppointmentAction
} from '#lib/server/hod-appointments';

export const load: PageServerLoad = loadPrincipalHodAppointmentsPage;

export const actions: Actions = {
	recommend: recommendHodAppointmentAction
};
