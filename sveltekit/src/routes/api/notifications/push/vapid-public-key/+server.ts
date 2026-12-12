import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	await event.locals.supabase.auth.getUser();
	event.setHeaders({ 'cache-control': 'private, no-store' });
	return json({ publicKey: process.env.VAPID_PUBLIC_KEY ?? null });
};
