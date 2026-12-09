import type { Actions, PageServerLoad } from './$types';
import { loadAcademicForm } from '../../../../../../lib/server/academic-load';
import {
	updateAcademicAction,
	toggleAcademicAction
} from '../../../../../../lib/server/academic-actions';

export const load: PageServerLoad = async (event) =>
	loadAcademicForm(event, 'branches', event.params.id);

export const actions: Actions = {
	update: updateAcademicAction('branches'),
	toggle: toggleAcademicAction('branches')
};
