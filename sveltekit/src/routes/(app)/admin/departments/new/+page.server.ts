import type { Actions, PageServerLoad } from './$types';
import { loadAcademicForm } from '../../../../../lib/server/academic-load';
import { createAcademicAction } from '../../../../../lib/server/academic-actions';

export const load: PageServerLoad = async (event) => loadAcademicForm(event, 'departments');

export const actions: Actions = {
	create: createAcademicAction('departments')
};
