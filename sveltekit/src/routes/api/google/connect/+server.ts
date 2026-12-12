// Google Classroom OAuth Connect Route
// Initiates Google OAuth 2.0 authorization flow with PKCE

import { error as kitError, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createSupabaseServerClient } from '#lib/server/supabase';
import { gcConnectSchema } from '#lib/shared/google-classroom';
import { generateAuthUrl, generatePKCE } from '#lib/server/gc-client';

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

    const parsed = gcConnectSchema.safeParse(body);
    if (!parsed.success) {
        return kitError(400, parsed.error.issues[0]?.message ?? 'Invalid request');
    }

    const { connection_scope, college_id } = parsed.data;

    // Validate scope permissions
    const { data: roles } = await supabase
        .from('user_roles')
        .select('role, university_id, college_id')
        .eq('user_id', user.id)
        .eq('is_active', true);

    if (!roles?.length) {
        return kitError(403, 'No active role assignments');
    }

    const role = roles[0];
    const universityId = role.university_id;

    // Check permissions based on scope
    if (connection_scope === 'university' && role.role !== 'university_admin') {
        return kitError(403, 'Only University Admin can create university-level integration');
    }
    if (connection_scope === 'college' && !['university_admin', 'principal'].includes(role.role)) {
        return kitError(403, 'Only University Admin or Principal can create college-level integration');
    }
    if (connection_scope === 'faculty' && role.role !== 'faculty') {
        return kitError(403, 'Only Faculty can create faculty-level integration');
    }

    // Validate college access
    let targetCollegeId: string | null = college_id ?? null;
    if (connection_scope === 'college') {
        if (!targetCollegeId) {
            return kitError(400, 'College ID required for college-level integration');
        }
        if (targetCollegeId !== role.college_id && role.role !== 'university_admin') {
            return kitError(403, 'Cannot create integration for another college');
        }
    } else if (connection_scope === 'faculty') {
        targetCollegeId = role.college_id;
    } else {
        targetCollegeId = null;
    }

    // Generate PKCE parameters for secure OAuth flow
    const { codeVerifier, codeChallenge } = generatePKCE();

    // Generate secure state parameter
    const state = crypto.randomUUID();

    // Store PKCE and state in session/cookies for callback verification
    // Using httpOnly cookies for security
    const oauthState = {
        state,
        codeVerifier,
        connectionScope: connection_scope,
        collegeId: targetCollegeId,
        universityId,
        userId: user.id,
        redirectUri: `${url.origin}/api/google/callback`,
        createdAt: Date.now()
    };

    cookies.set('gc_oauth_state', JSON.stringify(oauthState), {
        path: '/',
        httpOnly: true,
        secure: url.protocol === 'https:',
        sameSite: 'lax',
        maxAge: 600 // 10 minutes
    });

    // Build Google OAuth authorization URL
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId) {
        return kitError(500, 'Google OAuth not configured (missing GOOGLE_CLIENT_ID)');
    }

    const scopes = [
        'https://www.googleapis.com/auth/classroom.courses.readonly',
        'https://www.googleapis.com/auth/classroom.rosters.readonly',
        'https://www.googleapis.com/auth/classroom.coursework.students.readonly',
        'https://www.googleapis.com/auth/classroom.coursework.me.readonly',
        'https://www.googleapis.com/auth/classroom.announcements.readonly',
        'https://www.googleapis.com/auth/classroom.courseworkmaterials.readonly'
    ];

    const authUrl = generateAuthUrl(
        oauthState.redirectUri,
        scopes,
        state,
        codeChallenge
    );

    return new Response(JSON.stringify({ authUrl }), {
        headers: { 'Content-Type': 'application/json' }
    });
};
