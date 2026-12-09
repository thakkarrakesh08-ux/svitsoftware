import type { Actions, PageServerLoad } from './$types';
import { loadAcademicForm } from '../../../../../../lib/server/academic-load';
import {
	updateAcademicAction,
	toggleAcademicAction
} from '../../../../../../lib/server/academic-actions';

export const load: PageServerLoad = async (event) =>
	loadAcademicForm(event, 'departments', event.params.id);

export const actions: Actions = {
	update: updateAcademicAction('departments'),
	toggle: toggleAcademicAction('departments')
};
