// Google Classroom OAuth Callback Route
// Handles Google OAuth 2.0 callback, exchanges code for tokens, stores integration

import { error as kitError, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createSupabaseServerClient } from '#lib/server/supabase';
import { gcCallbackSchema } from '#lib/shared/google-classroom';
import { exchangeCodeForTokens } from '#lib/server/gc-client';
import { encryptToken } from '#lib/server/gc-encryption';

export const GET: RequestHandler = async ({ request, cookies, url }) => {
    const supabase = createSupabaseServerClient(cookies, url.protocol === 'https:');

    // Get OAuth state from cookie
    const stateCookie = cookies.get('gc_oauth_state');
    if (!stateCookie) {
        return kitError(400, 'Invalid or expired OAuth state. Please try connecting again.');
    }

    let oauthState: {
        state: string;
        codeVerifier: string;
        connectionScope: string;
        collegeId: string | null;
        universityId: string;
        userId: string;
        redirectUri: string;
        createdAt: number;
    };

    try {
        oauthState = JSON.parse(stateCookie);
    } catch {
        cookies.delete('gc_oauth_state', { path: '/' });
        return kitError(400, 'Invalid OAuth state format');
    }

    // Check state expiration (10 minutes)
    if (Date.now() - oauthState.createdAt > 600_000) {
        cookies.delete('gc_oauth_state', { path: '/' });
        return kitError(400, 'OAuth state expired. Please try connecting again.');
    }

    // Parse callback parameters
    const callbackParams = new URL(request.url).searchParams;
    const parsed = gcCallbackSchema.safeParse(Object.fromEntries(callbackParams));

    if (!parsed.success) {
        cookies.delete('gc_oauth_state', { path: '/' });
        return kitError(400, 'Invalid callback parameters');
    }

    const { code, state, error: oauthError, error_description } = parsed.data;

    // Verify state parameter (CSRF protection)
    if (state !== oauthState.state) {
        cookies.delete('gc_oauth_state', { path: '/' });
        return kitError(403, 'Invalid OAuth state. Possible CSRF attack.');
    }

    // Handle OAuth errors
    if (oauthError) {
        cookies.delete('gc_oauth_state', { path: '/' });
        const errorMsg = error_description ?? oauthError;
        return kitError(400, `Google OAuth error: ${errorMsg}`);
    }

    if (!code) {
        cookies.delete('gc_oauth_state', { path: '/' });
        return kitError(400, 'Missing authorization code');
    }

    try {
        // Exchange authorization code for tokens
        const tokenResponse = await exchangeCodeForTokens(
            code,
            oauthState.redirectUri,
            oauthState.codeVerifier
        );

        // Get user profile from Google to verify account
        const profileResponse = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
            headers: { Authorization: `Bearer ${tokenResponse.access_token}` }
        });

        if (!profileResponse.ok) {
            throw new Error('Failed to fetch Google user profile');
        }

        const googleProfile = await profileResponse.json();
        const googleAccountEmail = googleProfile.email;
        const googleAccountId = googleProfile.id;

        if (!googleAccountEmail || !googleAccountId) {
            throw new Error('Invalid Google profile response');
        }

        // Verify email is from allowed domain (if configured)
        const { data: settings } = await supabase
            .from('google_integration_settings')
            .select('setting_value')
            .eq('university_id', oauthState.universityId)
            .eq('setting_key', 'allowed_domains')
            .maybeSingle();

        if (settings?.setting_value) {
            const allowedDomains = (settings.setting_value as { domains?: string[] }).domains ?? [];
            if (allowedDomains.length > 0) {
                const emailDomain = googleAccountEmail.split('@')[1]?.toLowerCase();
                if (!emailDomain || !allowedDomains.includes(emailDomain)) {
                    return kitError(403, `Email domain not allowed. Allowed domains: ${allowedDomains.join(', ')}`);
                }
            }
        }

        // Create integration record
        const { data: integrationId, error: integrationError } = await supabase.rpc('gc_create_integration', {
            p_university_id: oauthState.universityId,
            p_college_id: oauthState.collegeId,
            p_connection_scope: oauthState.connectionScope,
            p_google_account_email: googleAccountEmail,
            p_google_account_id: googleAccountId,
            p_granted_scopes: tokenResponse.scope.split(' ')
        });

        if (integrationError || !integrationId) {
            throw new Error(`Failed to create integration: ${integrationError?.message}`);
        }

        // Encrypt and store tokens
        const accessTokenEncrypted = encryptToken(tokenResponse.access_token);
        const refreshTokenEncrypted = tokenResponse.refresh_token 
            ? encryptToken(tokenResponse.refresh_token) 
            : null;

        const expiresAt = new Date(Date.now() + tokenResponse.expires_in * 1000).toISOString();

        const { error: tokenError } = await supabase.rpc('gc_store_tokens', {
            p_integration_id: integrationId,
            p_access_token: tokenResponse.access_token,
            p_refresh_token: tokenResponse.refresh_token ?? '',
            p_expires_at: expiresAt,
            p_granted_scopes: tokenResponse.scope.split(' '),
            p_key_version: 1
        });

        if (tokenError) {
            // Clean up integration if token storage fails
            await supabase.from('google_integrations').delete().eq('id', integrationId);
            throw new Error(`Failed to store tokens: ${tokenError.message}`);
        }

        // Clear OAuth state cookie
        cookies.delete('gc_oauth_state', { path: '/' });

        // Redirect to dashboard with success
        const roleBase = oauthState.connectionScope === 'university' ? '/admin' : 
                         oauthState.connectionScope === 'college' ? '/principal' : '/faculty';
        
        throw redirect(303, `${roleBase}/google-classroom?connected=true&integration=${integrationId}`);

    } catch (err) {
        cookies.delete('gc_oauth_state', { path: '/' });
        
        if (err instanceof Response) {
            // This is a redirect, re-throw
            throw err;
        }
        
        console.error('Google OAuth callback error:', err);
        return kitError(500, `OAuth callback failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }
};
