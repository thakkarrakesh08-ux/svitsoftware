import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { notifContext, estimateRecipients } from '#lib/server/notifications';
import { targetSpecSchema } from '#lib/shared/notification-schemas';

export const POST: RequestHandler = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await notifContext(event);
	if (!ctx.canAnnounce) return json({ error: 'Your role cannot create announcements' }, { status: 403 });
	const body = (await event.request.json().catch(() => ({}))) as { target_spec?: unknown };
	const parsed = targetSpecSchema.safeParse(body.target_spec ?? {});
	if (!parsed.success) return json({ error: parsed.error.issues[0]?.message ?? 'Invalid target' }, { status: 400 });
	try {
		const count = await estimateRecipients(ctx, parsed.data);
		return json({ count });
	} catch (e) {
		return json({ error: e instanceof Error ? e.message : 'Estimate failed' }, { status: 400 });
	}
};
