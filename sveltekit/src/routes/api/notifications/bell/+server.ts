import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { notifContext, loadBellData } from '#lib/server/notifications';

export const GET: RequestHandler = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await notifContext(event);
	return json(await loadBellData(ctx));
};
