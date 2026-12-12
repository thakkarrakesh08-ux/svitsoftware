import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { notifContext } from '#lib/server/notifications';
import { isValidPushSubscription } from '#lib/shared/notification-utils';

export const POST: RequestHandler = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await notifContext(event);
	const body = (await event.request.json().catch(() => null)) as unknown;
	if (!isValidPushSubscription(body)) {
		return json({ error: 'Invalid push subscription' }, { status: 400 });
	}
	const { data, error } = await ctx.supabase.rpc('notif_register_push_subscription', {
		p_endpoint: body.endpoint,
		p_keys: body.keys,
		p_user_agent: event.request.headers.get('user-agent') ?? null,
		p_expires_at: null
	});
	if (error) return json({ error: error.message }, { status: 400 });
	return json({ ok: true, id: data });
};
