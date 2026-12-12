import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { notifContext } from '#lib/server/notifications';

export const POST: RequestHandler = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await notifContext(event);
	const body = (await event.request.json().catch(() => ({}))) as { action?: string; id?: string };
	const id = body.id ?? '';
	if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
		return json({ error: 'Invalid notification id' }, { status: 400 });
	}
	const rpcByAction: Record<string, string> = {
		markRead: 'notif_mark_read',
		acknowledge: 'notif_acknowledge',
		archive: 'notif_archive_notification'
	};
	const rpc = rpcByAction[String(body.action ?? '')];
	if (!rpc) return json({ error: 'Unknown action' }, { status: 400 });
	const { data, error } = await ctx.supabase.rpc(rpc, { p_notification_id: id });
	if (error) return json({ error: error.message }, { status: 400 });
	return json({ ok: true, result: data });
};
