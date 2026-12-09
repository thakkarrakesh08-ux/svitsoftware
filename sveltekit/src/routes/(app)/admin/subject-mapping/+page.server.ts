import type { Actions, PageServerLoad } from './$types';
import { loadAcademicList } from '../../../../lib/server/academic-load';
import { toggleAcademicAction } from '../../../../lib/server/academic-actions';

export const load: PageServerLoad = async (event) => loadAcademicList(event, 'branch_subjects');

export const actions: Actions = {
	toggle: toggleAcademicAction('branch_subjects')
};
