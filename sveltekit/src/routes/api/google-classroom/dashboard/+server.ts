// Google Classroom Dashboard Summary Route
// Provides dashboard statistics for Google Classroom integration

import { error as kitError, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createSupabaseServerClient } from '#lib/server/supabase';

export const GET: RequestHandler = async ({ url, cookies }) => {
    const supabase = createSupabaseServerClient(cookies, url.protocol === 'https:');

    const { data: { user }, error: authErr } = await supabase.auth.getUser();
    if (authErr || !user) {
        return kitError(401, 'Authentication required');
    }

    // Get user's role and scope
    const { data: roles } = await supabase
        .from('user_roles')
        .select('role, university_id, college_id, department_id')
        .eq('user_id', user.id)
        .eq('is_active', true);

    if (!roles?.length) {
        return kitError(403, 'No active role assignments');
    }

    const role = roles[0];
    const universityId = role.university_id;
    const collegeId = role.college_id;
    const userRole = role.role;

    // Call dashboard summary RPC
    const { data, error } = await supabase.rpc('gc_dashboard_summary', {
        p_university_id: universityId,
        p_college_id: collegeId,
        p_role: userRole
    });

    if (error) {
        return kitError(500, `Failed to get dashboard summary: ${error.message}`);
    }

    const summary = data?.[0] ?? {
        connected_accounts: 0,
        active_courses: 0,
        mapped_subjects: 0,
        total_students_synced: 0,
        total_assignments_synced: 0,
        pending_submissions: 0,
        submitted_assignments: 0,
        late_submissions: 0,
        failed_syncs: 0,
        last_successful_sync: null
    };

    // Get recent sync jobs for activity feed
    const { data: recentJobs } = await supabase
        .from('google_sync_jobs')
        .select(`
            id, sync_type, status, started_at, completed_at,
            total_records, success_records, failed_records,
            google_integrations!inner (google_account_email)
        `)
        .eq('google_integrations.university_id', universityId)
        .order('started_at', { ascending: false })
        .limit(10);

    // Get integrations for this scope
    const { data: integrations } = await supabase
        .from('google_integrations')
        .select('id, google_account_email, connection_scope, connection_status, connected_at, last_sync_at')
        .eq('university_id', universityId)
        .order('connected_at', { ascending: false });

    return json({
        summary,
        recentActivity: recentJobs ?? [],
        integrations: integrations ?? []
    });
};
