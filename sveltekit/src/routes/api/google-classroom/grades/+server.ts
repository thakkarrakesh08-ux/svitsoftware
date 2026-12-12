// Google Classroom Grade Sync Route
// Handles grade synchronization between ERP and Google Classroom

import { error as kitError, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createSupabaseServerClient } from '#lib/server/supabase';
import { gcGradeSyncSchema } from '#lib/shared/google-classroom';
import { getValidAccessToken } from '#lib/server/gc-client';
import { GCClient } from '#lib/server/gc-client';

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

    const parsed = gcGradeSyncSchema.safeParse(body);
    if (!parsed.success) {
        return kitError(400, parsed.error.issues[0]?.message ?? 'Invalid request');
    }

    const { submission_id, assigned_grade, max_points } = parsed.data;

    // Get the submission with coursework and integration info
    const { data: submission, error: subError } = await supabase
        .from('google_coursework_submissions')
        .select(`
            *,
            google_coursework!inner (
                google_course_id,
                google_coursework_id,
                max_points,
                integration_id
            )
        `)
        .eq('id', submission_id)
        .maybeSingle();

    if (subError || !submission) {
        return kitError(404, 'Submission not found');
    }

    // Verify user has permission to sync grades
    const { data: roles } = await supabase
        .from('user_roles')
        .select('role, university_id, college_id')
        .eq('user_id', user.id)
        .eq('is_active', true);

    if (!roles?.length) {
        return kitError(403, 'No active role assignments');
    }

    const role = roles[0];
    const { data: integration } = await supabase
        .from('google_integrations')
        .select('id, university_id, college_id, connected_by')
        .eq('id', submission.google_coursework.integration_id)
        .maybeSingle();

    if (!integration) {
        return kitError(404, 'Integration not found');
    }

    const isAdmin = role.role === 'university_admin';
    const isOwner = integration.connected_by === user.id;
    const isManager = ['principal', 'hod'].includes(role.role) && integration.college_id === role.college_id;

    if (!isAdmin && !isOwner && !isManager) {
        return kitError(403, 'Not authorized to sync grades for this integration');
    }

    // Check if grade sync is enabled in settings
    const { data: settings } = await supabase.rpc('gc_get_settings', {
        p_university_id: integration.university_id,
        p_college_id: integration.college_id
    });

    const gradeSyncSetting = Array.isArray(settings)
        ? settings.find((setting: { setting_key: string; setting_value: unknown }) => setting.setting_key === 'grade_sync_enabled')
        : undefined;
    const gradeSyncEnabled = gradeSyncSetting?.setting_value === true;
    if (!gradeSyncEnabled) {
        return kitError(403, 'Grade synchronization is not enabled for this integration');
    }

    // Validate grade range
    const maxPoints = max_points ?? submission.google_coursework.max_points ?? 100;
    if (assigned_grade < 0 || assigned_grade > maxPoints) {
        return kitError(400, `Grade must be between 0 and ${maxPoints}`);
    }

    try {
        // Get valid access token
        const accessToken = await getValidAccessToken(
            { request, cookies, url, locals: { supabase } } as any,
            integration.id
        );

        const client = new GCClient(accessToken);

        // Update grade in Google Classroom
        await client.patchStudentSubmission(
            submission.google_coursework.google_course_id,
            submission.google_coursework.google_coursework_id,
            submission.google_submission_id,
            { assignedGrade: assigned_grade, draftGrade: assigned_grade },
            'assignedGrade,draftGrade'
        );

        // Update local record
        const { error: updateError } = await supabase
            .from('google_coursework_submissions')
            .update({
                assigned_grade: assigned_grade,
                draft_grade: assigned_grade,
                synced_at: new Date().toISOString()
            })
            .eq('id', submission_id);

        if (updateError) {
            console.warn('Failed to update local submission record:', updateError);
        }

        return json({
            success: true,
            message: 'Grade synchronized to Google Classroom',
            grade: assigned_grade,
            maxPoints
        });

    } catch (err) {
        console.error('Grade sync error:', err);
        
        if (err instanceof Error && err.name === 'GCApiError') {
            const apiError = err as any;
            if (apiError.isUnauthorized) {
                return kitError(401, 'Google authentication expired. Please reconnect.');
            }
            if (apiError.isQuotaExceeded) {
                return kitError(429, 'Google API quota exceeded. Please try again later.');
            }
            return kitError(500, `Google API error: ${apiError.message}`);
        }
        
        return kitError(500, `Grade sync failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }
};
