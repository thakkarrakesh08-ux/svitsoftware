import { error } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import type { AcademicEntity } from '#lib/academic';
import { requireSuperAdmin } from './admin';
import {
	academicListQuerySchema,
	type AcademicListFilters
} from './academic-schemas';
import {
	getAcademicRecord,
	listAcademicRecords,
	loadFormOptions
} from './academic-management';
import { recordToValues } from '#lib/academic-fields';

export async function loadAcademicList(event: RequestEvent, entity: AcademicEntity) {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const context = await requireSuperAdmin(event);
	const filters: AcademicListFilters = academicListQuerySchema.parse(
		Object.fromEntries(event.url.searchParams)
	);
	const data = await listAcademicRecords(context.supabase, context.university.id, entity, filters);
	return {
		...data,
		university: context.university,
		success: event.url.searchParams.get('success')
	};
}

export async function loadAcademicForm(
	event: RequestEvent,
	entity: AcademicEntity,
	id?: string
) {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const context = await requireSuperAdmin(event);
	let record: Record<string, unknown> | null = null;
	if (id) {
		if (!/^[0-9a-f-]{36}$/i.test(id)) error(404, 'Record not found.');
		record = await getAcademicRecord(context.supabase, context.university.id, entity, id);
	}
	const options = await loadFormOptions(context.supabase, context.university.id, record);
	return {
		entity,
		mode: (id ? 'edit' : 'create') as 'edit' | 'create',
		record: record ?? {},
		values: recordToValues(entity, record),
		options,
		university: context.university,
		success: event.url.searchParams.get('success')
	};
}
