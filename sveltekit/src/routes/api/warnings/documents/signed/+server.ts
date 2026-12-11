import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import { loadPortalContext } from '../../../../../lib/server/admin';

const querySchema = z.object({
	storage_path: z.string().min(1)
});

export const GET: RequestHandler = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const context = await loadPortalContext(event);
	const parsed = querySchema.safeParse(Object.fromEntries(event.url.searchParams));
	if (!parsed.success) {
		throw error(400, 'storage_path is required.');
	}

	const { storage_path } = parsed.data;
	const { data: allowed, error: rpcError } = await context.supabase.rpc('warning_document_can_read', {
		p_object_name: storage_path
	});
	if (rpcError || !allowed) {
		throw error(403, 'You are not allowed to download this document.');
	}

	const { data: signed, error: signedError } = await context.supabase.storage.from('warning-documents').createSignedUrl(storage_path, 3600);
	if (signedError || !signed) {
		throw error(500, signedError?.message ?? 'Unable to create a signed download URL.');
	}

	return new Response(JSON.stringify({ signed_url: signed.signedUrl }), {
		headers: { 'content-type': 'application/json', 'cache-control': 'private, no-store' }
	});
};
