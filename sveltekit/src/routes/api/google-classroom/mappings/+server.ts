// Google Classroom Course Mappings API Route
// Manages ERP Subject <-> Google Classroom Course mappings

import { error as kitError, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createSupabaseServerClient } from '#lib/server/supabase';
import { gcCreateMappingSchema, gcApproveMappingSchema } from '#lib/shared/google-classroom';

export const GET: RequestHandler = async ({ url, cookies }) => {
    const supabase = createSupabaseServerClient(cookies, url.protocol === 'https:');

    const { data: { user }, error: authErr } = await supabase.auth.getUser();
    if (authErr || !user) {
        return kitError(401, 'Authentication required');
    }

    const integrationId = url.searchParams.get('integration_id');
    const mappingStatus = url.searchParams.get('status');
    const page = parseInt(url.searchParams.get('page') ?? '1', 10);
    const limit = Math.min(parseInt(url.searchParams.get('limit') ?? '50', 10), 100);
    const offset = (page - 1) * limit;

    let query = supabase
        .from('google_course_mappings')
        .select(`
            *,
            google_classroom_courses!inner (course_name, course_section, course_state),
            subject:subjects!left (id, code, name),
            faculty:faculty_profiles!left (id, profile:profiles!left (full_name, employee_number)),
            department:departments!left (id, department_name),
            branch:branches!left (id, branch_name),
            semester:semesters!left (id, semester_name),
            division:divisions!left (id, division_name),
            academic_year:academic_years!left (id, year_name)
        `, { count: 'exact' })
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);

    if (integrationId) {
        query = query.eq('integration_id', integrationId);
    }
    if (mappingStatus) {
        query = query.eq('mapping_status', mappingStatus);
    }

    const { data, count, error } = await query;

    if (error) {
        return kitError(500, `Failed to fetch mappings: ${error.message}`);
    }

    return json({
        mappings: data ?? [],
        pagination: { page, limit, total: count ?? 0, totalPages: Math.ceil((count ?? 0) / limit) }
    });
};

export const POST: RequestHandler = async ({ request, cookies, url }) => {
    const supabase = createSupabaseServerClient(cookies, url.protocol === 'https:');

    const { data: { user }, error: authErr } = await supabase.auth.getUser();
    if (authErr || !user) {
        return kitError(401, 'Authentication required');
    }

    let body: unknown;
    try {
        body = await request.json();
    } catch {
        return kitError(400, 'Invalid JSON body');
    }

    const parsed = gcCreateMappingSchema.safeParse(body);
    if (!parsed.success) {
        return kitError(400, parsed.error.issues[0]?.message ?? 'Invalid request');
    }

    const { data: mappingId, error } = await supabase.rpc('gc_create_course_mapping', {
        p_google_course_id: parsed.data.google_course_id,
        p_integration_id: parsed.data.integration_id,
        p_department_id: parsed.data.department_id,
        p_branch_id: parsed.data.branch_id,
        p_academic_year_id: parsed.data.academic_year_id,
        p_semester_id: parsed.data.semester_id,
        p_division_id: parsed.data.division_id,
        p_subject_id: parsed.data.subject_id,
        p_faculty_id: parsed.data.faculty_id,
        p_mapping_status: parsed.data.mapping_status
    });

    if (error) {
        return kitError(400, error.message);
    }

    return json({ success: true, mappingId });
};

export const PATCH: RequestHandler = async ({ request, cookies, url }) => {
    const supabase = createSupabaseServerClient(cookies, url.protocol === 'https:');

    const { data: { user }, error: authErr } = await supabase.auth.getUser();
    if (authErr || !user) {
        return kitError(401, 'Authentication required');
    }

    let body: unknown;
    try {
        body = await request.json();
    } catch {
        return kitError(400, 'Invalid JSON body');
    }

    const parsed = gcApproveMappingSchema.safeParse(body);
    if (!parsed.success) {
        return kitError(400, parsed.error.issues[0]?.message ?? 'Invalid request');
    }

    const { error } = await supabase.rpc('gc_approve_course_mapping', {
        p_mapping_id: parsed.data.mapping_id,
        p_approve: parsed.data.approve
    });

    if (error) {
        return kitError(400, error.message);
    }

    return json({ success: true });
};
