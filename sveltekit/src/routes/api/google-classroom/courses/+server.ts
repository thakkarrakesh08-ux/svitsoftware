// Google Classroom Courses API Route
// Lists, fetches, and manages synced Google Classroom courses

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

    // Parse query parameters
    const integrationId = url.searchParams.get('integration_id');
    const courseState = url.searchParams.get('state') ?? 'ACTIVE';
    const page = parseInt(url.searchParams.get('page') ?? '1', 10);
    const limit = Math.min(parseInt(url.searchParams.get('limit') ?? '20', 10), 100);
    const search = url.searchParams.get('search')?.trim() ?? '';
    const offset = (page - 1) * limit;

    // Build query with RLS
    let query = supabase
        .from('google_classroom_courses')
        .select(`
            *,
            google_course_mappings!left (
                id,
                subject_id,
                faculty_id,
                mapping_status,
                department_id,
                subject:subjects!left (id, code, name),
                faculty:faculty_profiles!left (id, profile:profiles!left (full_name))
            )
        `, { count: 'exact' })
        .eq('course_state', courseState)
        .order('synced_at', { ascending: false })
        .range(offset, offset + limit - 1);

    if (integrationId) {
        query = query.eq('integration_id', integrationId);
    }

    if (search) {
        query = query.ilike('course_name', `%${search}%`);
    }

    const { data, count, error } = await query;

    if (error) {
        return kitError(500, `Failed to fetch courses: ${error.message}`);
    }

    // Enhance with student/assignment counts
    const courseIds = data?.map(c => c.google_course_id) ?? [];
    let studentCounts = new Map<string, number>();
    let assignmentCounts = new Map<string, number>();

    if (courseIds.length > 0) {
        const { data: members } = await supabase
            .from('google_course_members')
            .select('google_course_id')
            .in('google_course_id', courseIds)
            .eq('user_type', 'student')
            .eq('member_status', 'active');

        for (const m of members ?? []) {
            studentCounts.set(m.google_course_id, (studentCounts.get(m.google_course_id) ?? 0) + 1);
        }

        const { data: coursework } = await supabase
            .from('google_coursework')
            .select('google_course_id')
            .in('google_course_id', courseIds)
            .eq('state', 'PUBLISHED');

        for (const cw of coursework ?? []) {
            assignmentCounts.set(cw.google_course_id, (assignmentCounts.get(cw.google_course_id) ?? 0) + 1);
        }
    }

    const enhanced = data?.map(course => ({
        ...course,
        studentCount: studentCounts.get(course.google_course_id) ?? 0,
        assignmentCount: assignmentCounts.get(course.google_course_id) ?? 0,
        mapping: course.google_course_mappings?.[0] ?? null
    })) ?? [];

    return json({
        courses: enhanced,
        pagination: {
            page,
            limit,
            total: count ?? 0,
            totalPages: Math.ceil((count ?? 0) / limit)
        }
    });
};
