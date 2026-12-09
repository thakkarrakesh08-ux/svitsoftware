import type { Actions, PageServerLoad } from './$types';
import { requireSuperAdmin } from '../../../../../lib/server/admin';
import { ACADEMIC_ENTITY_ORDER, ACADEMIC_ENTITY_META, isAcademicEntity } from '#lib/academic';
import { IMPORT_COLUMNS } from '../../../../../lib/server/academic-import';
import { confirmImportAction, previewImportAction } from '../../../../../lib/server/academic-import-actions';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const context = await requireSuperAdmin(event);
	const requested = event.url.searchParams.get('entity') ?? '';
	const entity = isAcademicEntity(requested) ? requested : 'departments';
	return {
		university: context.university,
		entity,
		definitions: IMPORT_COLUMNS,
		entities: ACADEMIC_ENTITY_ORDER.map((key) => ({
			value: key,
			label: ACADEMIC_ENTITY_META[key].title
		}))
	};
};

export const actions: Actions = {
	preview: previewImportAction,
	confirm: confirmImportAction
};
