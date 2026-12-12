// Google Classroom Course Materials API Route
// Lists synced Google Classroom course materials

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
    const googleCourseId = url.searchParams.get('google_course_id');
    const page = parseInt(url.searchParams.get('page') ?? '1', 10);
    const limit = Math.min(parseInt(url.searchParams.get('limit') ?? '20', 10), 100);
    const offset = (page - 1) * limit;

    // Note: Materials are logged in sync_logs as entity_type='material'
    // This endpoint queries the sync logs for material sync operations
    let query = supabase
        .from('google_sync_logs')
        .select(`
            *,
            google_sync_jobs!inner (
                id, sync_type,
                google_integrations!inner (id, google_account_email)
            )
        `, { count: 'exact' })
        .eq('entity_type', 'material')
        .order('occurred_at', { ascending: false })
        .range(offset, offset + limit - 1);

    if (integrationId) {
        query = query.eq('google_sync_jobs.google_integrations.id', integrationId);
    }

    const { data, count, error } = await query;

    if (error) {
        return kitError(500, `Failed to fetch materials: ${error.message}`);
    }

    // Extract material info from metadata
    const materials = data?.map(log => ({
        id: log.external_record_id,
        title: log.metadata?.title ?? 'Untitled',
        description: log.metadata?.description ?? '',
        courseId: log.metadata?.course_id ?? googleCourseId,
        materials: log.metadata?.materials ?? [],
        alternateLink: log.metadata?.alternate_link ?? null,
        creatorUserId: log.metadata?.creator_user_id ?? '',
        createdAt: log.metadata?.creation_time ?? log.occurred_at,
        syncedAt: log.occurred_at
    })) ?? [];

    return json({
        materials,
        pagination: { page, limit, total: count ?? 0, totalPages: Math.ceil((count ?? 0) / limit) }
    });
};
