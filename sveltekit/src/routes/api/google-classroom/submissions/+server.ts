// Google Classroom Submissions API Route
// Lists and manages student submissions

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
    const googleCourseworkId = url.searchParams.get('google_coursework_id');
    const state = url.searchParams.get('state');
    const page = parseInt(url.searchParams.get('page') ?? '1', 10);
    const limit = Math.min(parseInt(url.searchParams.get('limit') ?? '50', 10), 100);
    const offset = (page - 1) * limit;

    let query = supabase
        .from('google_coursework_submissions')
        .select(`
            *,
            google_coursework!inner (
                google_coursework_id,
                title,
                google_course_id,
                due_date,
                due_time,
                max_points,
                work_type,
                state
            ),
            erp_student:students!left (
                id,
                roll_number,
                enrollment_number,
                full_name,
                profile:profiles!left (id, email)
            ),
            google_course_members!left (
                erp_user_id,
                profile:profiles!left (full_name, email)
            )
        `, { count: 'exact' })
        .order('synced_at', { ascending: false })
        .range(offset, offset + limit - 1);

    if (integrationId) {
        query = query.eq('integration_id', integrationId);
    }
    if (googleCourseworkId) {
        query = query.eq('google_coursework_id', googleCourseworkId);
    }
    if (state) {
        query = query.eq('state', state);
    }

    const { data, count, error } = await query;

    if (error) {
        return kitError(500, `Failed to fetch submissions: ${error.message}`);
    }

    // Enhance with student info
    const enhanced = data?.map(sub => {
        const student = sub.erp_student ?? sub.google_course_members?.profile;
        return {
            ...sub,
            studentName: student?.full_name ?? 'Unknown',
            studentEmail: student?.email ?? 'Unknown',
            rollNumber: sub.erp_student?.roll_number ?? null,
            enrollmentNumber: sub.erp_student?.enrollment_number ?? null
        };
    }) ?? [];

    return json({
        submissions: enhanced,
        pagination: { page, limit, total: count ?? 0, totalPages: Math.ceil((count ?? 0) / limit) }
    });
};
