// Google Classroom Assignments (CourseWork) API Route
// Lists and manages synced Google Classroom assignments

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
        .from('google_coursework')
        .select(`
            *,
            google_course_mappings!left (
                id,
                subject_id,
                subject:subjects!left (id, code, name)
            )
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
        query = query.ilike('title', `%${search}%`);
    }

    const { data, count, error } = await query;

    if (error) {
        return kitError(500, `Failed to fetch assignments: ${error.message}`);
    }

    // Get submission counts for each assignment
    const courseworkIds = data?.map(c => c.google_coursework_id) ?? [];
    let submissionCounts = new Map<string, { total: number; turnedIn: number; pending: number; late: number }>();

    if (courseworkIds.length > 0) {
        const { data: submissions } = await supabase
            .from('google_coursework_submissions')
            .select('google_coursework_id, state, late')
            .in('google_coursework_id', courseworkIds);

        for (const s of submissions ?? []) {
            const counts = submissionCounts.get(s.google_coursework_id) ?? { total: 0, turnedIn: 0, pending: 0, late: 0 };
            counts.total++;
            if (s.state === 'TURNED_IN') counts.turnedIn++;
            if (s.state === 'NEW' || s.state === 'CREATED') counts.pending++;
            if (s.late) counts.late++;
            submissionCounts.set(s.google_coursework_id, counts);
        }
    }

    const enhanced = data?.map(work => ({
        ...work,
        submissionStats: submissionCounts.get(work.google_coursework_id) ?? { total: 0, turnedIn: 0, pending: 0, late: 0 },
        mapping: work.google_course_mappings?.[0] ?? null
    })) ?? [];

    return json({
        assignments: enhanced,
        pagination: { page, limit, total: count ?? 0, totalPages: Math.ceil((count ?? 0) / limit) }
    });
};
