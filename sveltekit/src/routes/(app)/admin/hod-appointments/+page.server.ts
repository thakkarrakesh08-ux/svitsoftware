import type { Actions, PageServerLoad } from './$types';
import {
	loadHodAppointmentsPage,
	setHodAppointmentPolicyAction
} from '#lib/server/hod-appointments';

export const load: PageServerLoad = loadHodAppointmentsPage;

export const actions: Actions = {
	setPolicy: setHodAppointmentPolicyAction
};
