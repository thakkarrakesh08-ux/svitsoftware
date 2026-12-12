import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { notifContext } from '#lib/server/notifications';

export const POST: RequestHandler = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await notifContext(event);
	const body = (await event.request.json().catch(() => ({}))) as { endpoint?: string };
	if (!body.endpoint) return json({ error: 'endpoint is required' }, { status: 400 });
	const { data, error } = await ctx.supabase.rpc('notif_revoke_push_subscription', {
		p_endpoint: body.endpoint
	});
	if (error) return json({ error: error.message }, { status: 400 });
	return json({ ok: true, revoked: data });
};
