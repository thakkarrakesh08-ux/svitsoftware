import { json } from '@sveltejs/kit';
import { createClient } from '@supabase/supabase-js';
import { PUBLIC_SUPABASE_URL } from '$app/env/public';
import type { RequestHandler } from './$types';

/**
 * Reminder worker endpoint. Intended to be called by an external scheduler
 * (system cron, GitHub Actions, cloud scheduler, or pg_cron via HTTP) with
 * the header `x-calendar-worker-secret: $CALENDAR_WORKER_SECRET`.
 * Delivery is performed by the process_due_academic_calendar_reminders RPC
 * using the service-role key (server-only env, never exposed to browsers).
 * A reminder is only marked sent after successful delivery; external
 * channels without a configured provider fail visibly and retry.
 */
export const POST: RequestHandler = async ({ request }) => {
	request.headers.get('content-type');
	const secret = process.env.CALENDAR_WORKER_SECRET;
	if (!secret) {
		return json(
			{ error: 'CALENDAR_WORKER_SECRET is not configured; reminder processing is disabled.' },
			{ status: 503 }
		);
	}
	const provided = request.headers.get('x-calendar-worker-secret') ?? '';
	if (provided.length !== secret.length || !timingSafeEqual(provided, secret)) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}
	const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
	const url = PUBLIC_SUPABASE_URL;
	if (!serviceKey || !url) {
		return json(
			{ error: 'SUPABASE_SERVICE_ROLE_KEY is not configured; worker cannot process reminders.' },
			{ status: 503 }
		);
	}
	const supabase = createClient(url, serviceKey, { auth: { persistSession: false } });
	const limit = Number(new URL(request.url).searchParams.get('limit') || 50);
	const { data, error } = await supabase.rpc('process_due_academic_calendar_reminders', {
		p_limit: Math.min(Math.max(limit, 1), 500)
	});
	if (error) return json({ error: error.message }, { status: 500 });
	return json({ ok: true, result: data });
};

function timingSafeEqual(a: string, b: string): boolean {
	let diff = 0;
	for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
	return diff === 0;
}
