// Google Classroom Sync Logs API Route
// Provides detailed sync operation logs

import { error as kitError, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createSupabaseServerClient } from '#lib/server/supabase';

export const GET: RequestHandler = async ({ url, cookies }) => {
    const supabase = createSupabaseServerClient(cookies, url.protocol === 'https:');

    const { data: { user }, error: authErr } = await supabase.auth.getUser();
    if (authErr || !user) {
        return kitError(401, 'Authentication required');
    }

    const integrationId = url.searchParams.get('integration_id');
    const syncJobId = url.searchParams.get('sync_job_id');
    const entityType = url.searchParams.get('entity_type');
    const status = url.searchParams.get('status');
    const page = parseInt(url.searchParams.get('page') ?? '1', 10);
    const limit = Math.min(parseInt(url.searchParams.get('limit') ?? '50', 10), 200);
    const offset = (page - 1) * limit;

    let query = supabase
        .from('google_sync_logs')
        .select(`
            *,
            google_sync_jobs!inner (
                id, sync_type, status,
                google_integrations!inner (id, google_account_email, university_id)
            )
        `, { count: 'exact' })
        .order('occurred_at', { ascending: false })
        .range(offset, offset + limit - 1);

    if (syncJobId) {
        query = query.eq('sync_job_id', syncJobId);
    } else if (integrationId) {
        query = query.eq('google_sync_jobs.google_integrations.id', integrationId);
    }
    if (entityType) {
        query = query.eq('entity_type', entityType);
    }
    if (status) {
        query = query.eq('status', status);
    }

    const { data, count, error } = await query;

    if (error) {
        return kitError(500, `Failed to fetch sync logs: ${error.message}`);
    }

    return json({
        logs: data ?? [],
        pagination: { page, limit, total: count ?? 0, totalPages: Math.ceil((count ?? 0) / limit) }
    });
};
