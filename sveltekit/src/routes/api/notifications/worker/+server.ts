import { json } from '@sveltejs/kit';
import { createClient } from '@supabase/supabase-js';
import { PUBLIC_SUPABASE_URL } from '$app/env/public';
import type { RequestHandler } from './$types';
import { processNotificationJobs } from '#lib/server/notifications';

/**
 * Notification delivery worker. Call from an external scheduler (system cron,
 * GitHub Actions, cloud scheduler, pg_cron) with header
 * `x-notification-worker-secret: $NOTIFICATION_WORKER_SECRET`.
 * Jobs are claimed with FOR UPDATE SKIP LOCKED; a job is only marked sent
 * after a real provider (Resend / SendGrid / SMTP / SMS gateway / Web Push)
 * accepts it. Unconfigured providers retry then fail honestly.
 */
export const POST: RequestHandler = async ({ request }) => {
	const secret = process.env.NOTIFICATION_WORKER_SECRET;
	if (!secret) {
		return json(
			{ error: 'NOTIFICATION_WORKER_SECRET is not configured; notification processing is disabled.' },
			{ status: 503 }
		);
	}
	const provided = request.headers.get('x-notification-worker-secret') ?? '';
	if (provided.length !== secret.length || !timingSafeEqual(provided, secret)) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}
	const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
	if (!serviceKey || !PUBLIC_SUPABASE_URL) {
		return json(
			{ error: 'SUPABASE_SERVICE_ROLE_KEY is not configured; worker cannot process deliveries.' },
			{ status: 503 }
		);
	}
	const supabase = createClient(PUBLIC_SUPABASE_URL, serviceKey, { auth: { persistSession: false } });
	const limit = Number(new URL(request.url).searchParams.get('limit') || 50);
	try {
		const result = await processNotificationJobs(supabase, Math.min(Math.max(limit, 1), 500));
		return json({ ok: true, result });
	} catch (e) {
		return json({ error: e instanceof Error ? e.message : 'Worker failed' }, { status: 500 });
	}
};

function timingSafeEqual(a: string, b: string): boolean {
	let diff = 0;
	for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
	return diff === 0;
}
