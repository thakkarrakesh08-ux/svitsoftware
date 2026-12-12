import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { notifContext, searchPeople } from '#lib/server/notifications';

export const GET: RequestHandler = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await notifContext(event);
	const q = event.url.searchParams.get('q') ?? '';
	const people = await searchPeople(ctx, q);
	return json({ people });
};
