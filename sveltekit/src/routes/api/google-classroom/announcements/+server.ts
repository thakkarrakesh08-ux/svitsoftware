// Google Classroom Announcements API Route
// Lists and manages synced Google Classroom announcements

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
    const state = url.searchParams.get('state') ?? 'PUBLISHED';
    const page = parseInt(url.searchParams.get('page') ?? '1', 10);
    const limit = Math.min(parseInt(url.searchParams.get('limit') ?? '20', 10), 100);
    const search = url.searchParams.get('search')?.trim() ?? '';
    const offset = (page - 1) * limit;

    let query = supabase
        .from('google_classroom_announcements')
        .select(`
            *,
            google_classroom_courses!inner (course_name, course_section)
        `, { count: 'exact' })
        .eq('state', state)
        .order('synced_at', { ascending: false })
        .range(offset, offset + limit - 1);

    if (integrationId) {
        query = query.eq('integration_id', integrationId);
    }
    if (googleCourseId) {
        query = query.eq('google_course_id', googleCourseId);
    }
    if (search) {
        query = query.ilike('announcement_text', `%${search}%`);
    }

    const { data, count, error } = await query;

    if (error) {
        return kitError(500, `Failed to fetch announcements: ${error.message}`);
    }

    return json({
        announcements: data ?? [],
        pagination: { page, limit, total: count ?? 0, totalPages: Math.ceil((count ?? 0) / limit) }
    });
};
