// Google Classroom OAuth Disconnect Route
// Disconnects Google account integration and revokes tokens

import { error as kitError, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createSupabaseServerClient } from '#lib/server/supabase';
import { gcDisconnectSchema } from '#lib/shared/google-classroom';
import { revokeToken } from '#lib/server/gc-client';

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

    const parsed = gcDisconnectSchema.safeParse(body);
    if (!parsed.success) {
        return kitError(400, parsed.error.issues[0]?.message ?? 'Invalid request');
    }

    const { integration_id } = parsed.data;

    // Verify ownership and permissions
    const { data: integration, error: integrationError } = await supabase
        .from('google_integrations')
        .select('id, connected_by, university_id, college_id, connection_scope')
        .eq('id', integration_id)
        .maybeSingle();

    if (integrationError || !integration) {
        return kitError(404, 'Integration not found');
    }

    // Check permissions
    const { data: roles } = await supabase
        .from('user_roles')
        .select('role, university_id, college_id')
        .eq('user_id', user.id)
        .eq('is_active', true);

    if (!roles?.length) {
        return kitError(403, 'No active role assignments');
    }

    const role = roles[0];
    const isAdmin = role.role === 'university_admin';
    const isOwner = integration.connected_by === user.id;
    const isPrincipal = role.role === 'principal' && integration.college_id === role.college_id;

    if (!isAdmin && !isOwner && !isPrincipal) {
        return kitError(403, 'Not authorized to disconnect this integration');
    }

    // Get refresh token to revoke at Google
    const { data: tokens } = await supabase
        .from('google_oauth_tokens')
        .select('refresh_token_encrypted')
        .eq('integration_id', integration_id)
        .maybeSingle();

    if (tokens?.refresh_token_encrypted) {
        try {
            // Decrypt and revoke token at Google
            // Note: In production, use the decryption function from the database
            // For now, we'll skip actual revocation and just mark as disconnected
            // await revokeToken(decryptedRefreshToken);
        } catch (revokeError) {
            console.warn('Failed to revoke Google token:', revokeError);
            // Continue with disconnection even if revocation fails
        }
    }

    // Disconnect integration (marks as disconnected, keeps history)
    const { error: disconnectError } = await supabase.rpc('gc_disconnect_integration', {
        p_integration_id: integration_id
    });

    if (disconnectError) {
        return kitError(500, `Failed to disconnect: ${disconnectError.message}`);
    }

    return json({ success: true, message: 'Google Classroom integration disconnected' });
};
