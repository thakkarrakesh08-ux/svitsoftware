// Google Classroom Integration Status Route
// Returns integration status for dashboard display

import { error as kitError, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createSupabaseServerClient } from '#lib/server/supabase';

export const GET: RequestHandler = async ({ url, cookies }) => {
    const supabase = createSupabaseServerClient(cookies, url.protocol === 'https:');

    // Verify authentication
    const { data: { user }, error: authErr } = await supabase.auth.getUser();
    if (authErr || !user) {
        return kitError(401, 'Authentication required');
    }

    // Get integration ID from query params
    const integrationId = url.searchParams.get('integration_id');
    if (!integrationId) {
        return kitError(400, 'integration_id parameter required');
    }

    // Get integration status via RPC (handles permissions)
    const { data, error } = await supabase.rpc('gc_get_integration_status', {
        p_integration_id: integrationId
    });

    if (error) {
        return kitError(500, `Failed to get integration status: ${error.message}`);
    }

    if (!data?.length) {
        return kitError(404, 'Integration not found or not authorized');
    }

    const status = data[0];

    // Also get recent sync jobs
    const { data: syncJobs } = await supabase
        .from('google_sync_jobs')
        .select('id, sync_type, status, started_at, completed_at, total_records, success_records, failed_records')
        .eq('integration_id', integrationId)
        .order('started_at', { ascending: false })
        .limit(10);

    return json({
        integration: {
            id: status.id,
            googleAccountEmail: status.google_account_email,
            googleAccountId: status.google_account_id,
            connectionScope: status.connection_scope,
            grantedScopes: status.granted_scopes,
            connectionStatus: status.connection_status,
            connectedAt: status.connected_at,
            lastSyncAt: status.last_sync_at,
            disconnectedAt: status.disconnected_at,
            tokenExpiresAt: status.token_expires_at,
            hasRefreshToken: status.has_refresh_token
        },
        recentSyncJobs: syncJobs ?? []
    });
};
