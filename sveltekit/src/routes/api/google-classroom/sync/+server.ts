// Google Classroom Sync Trigger Route
// Triggers synchronization jobs for Google Classroom data

import { error as kitError, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createSupabaseServerClient } from '#lib/server/supabase';
import { gcSyncJobSchema } from '#lib/shared/google-classroom';
import { runSync } from '#lib/server/gc-sync';

export const POST: RequestHandler = async ({ request, cookies, url }) => {
    const supabase = createSupabaseServerClient(cookies, url.protocol === 'https:');

    // Verify authentication
    const { data: { user }, error: authErr } = await supabase.auth.getUser();
    if (authErr || !user) {
        return kitError(401, 'Authentication required');
    }

    // Parse and validate request body
    let body: unknown;
    try {
        body = await request.json();
    } catch {
        return kitError(400, 'Invalid JSON body');
    }

    const parsed = gcSyncJobSchema.safeParse(body);
    if (!parsed.success) {
        return kitError(400, parsed.error.issues[0]?.message ?? 'Invalid request');
    }

    const { integration_id, sync_type, source_module } = parsed.data;

    // Verify integration access
    const { data: integration, error: integrationError } = await supabase
        .from('google_integrations')
        .select('id, university_id, college_id, connected_by, connection_status')
        .eq('id', integration_id)
        .maybeSingle();

    if (integrationError || !integration) {
        return kitError(404, 'Integration not found');
    }

    if (integration.connection_status !== 'connected') {
        return kitError(400, 'Integration is not connected');
    }

    // Check permissions
    const { data: roles } = await supabase
        .from('user_roles')
        .select('role, university_id, college_id')
        .eq('user_id', user.id)
        .eq('is_active', true);

    if (!roles?.length) {
        return kitError(403, 'No active role assignments');
    }

    const role = roles[0];
    const isAdmin = role.role === 'university_admin';
    const isOwner = integration.connected_by === user.id;
    const isManager = ['principal', 'hod'].includes(role.role) && integration.college_id === role.college_id;

    if (!isAdmin && !isOwner && !isManager) {
        return kitError(403, 'Not authorized to trigger sync for this integration');
    }

    try {
        const result = await runSync(
            { request, cookies, url, locals: { supabase } } as any,
            integration_id,
            sync_type,
            source_module
        );

        return json({
            success: result.failed === 0,
            message: `Sync ${result.failed === 0 ? 'completed' : 'completed with errors'}`,
            stats: {
                total: result.total,
                success: result.success,
                failed: result.failed
            },
            errors: result.errors.slice(0, 10)
        });
    } catch (err) {
        console.error('Sync error:', err);
        return kitError(500, `Sync failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }
};
