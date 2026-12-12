// Google Classroom Integration Settings API Route
// Manages integration settings per university/college

import { error as kitError, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createSupabaseServerClient } from '#lib/server/supabase';
import { gcSettingsSchema } from '#lib/shared/google-classroom';

const ALLOWED_SETTINGS = [
    'enabled',
    'allowed_domains',
    'sync_frequency_minutes',
    'enabled_sync_modules',
    'default_sync_direction',
    'auto_sync_enabled',
    'grade_sync_enabled',
    'assignment_write_enabled',
    'announcement_write_enabled',
    'retry_attempts',
    'quota_alert_threshold_percent'
] as const;

export const GET: RequestHandler = async ({ url, cookies }) => {
    const supabase = createSupabaseServerClient(cookies, url.protocol === 'https:');

    const { data: { user }, error: authErr } = await supabase.auth.getUser();
    if (authErr || !user) {
        return kitError(401, 'Authentication required');
    }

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
    const collegeId = role.college_id;

    // Get settings via RPC (handles scope)
    const { data, error } = await supabase.rpc('gc_get_settings', {
        p_university_id: universityId,
        p_college_id: collegeId
    });

    if (error) {
        return kitError(500, `Failed to get settings: ${error.message}`);
    }

    // Format as key-value map
    const settingsMap = new Map<string, unknown>();
    for (const s of data ?? []) {
        settingsMap.set(s.setting_key, s.setting_value);
    }

    // Return with defaults for missing settings
    const defaults: Record<string, unknown> = {
        enabled: true,
        allowed_domains: [],
        sync_frequency_minutes: 60,
        enabled_sync_modules: ['courses', 'course_members', 'coursework', 'submissions'],
        default_sync_direction: 'google_to_erp',
        auto_sync_enabled: false,
        grade_sync_enabled: false,
        assignment_write_enabled: false,
        announcement_write_enabled: false,
        retry_attempts: 3,
        quota_alert_threshold_percent: 80
    };

    const result: Record<string, unknown> = {};
    for (const key of ALLOWED_SETTINGS) {
        result[key] = settingsMap.get(key) ?? defaults[key];
    }

    return json({ settings: result });
};

export const POST: RequestHandler = async ({ request, cookies, url }) => {
    const supabase = createSupabaseServerClient(cookies, url.protocol === 'https:');

    const { data: { user }, error: authErr } = await supabase.auth.getUser();
    if (authErr || !user) {
        return kitError(401, 'Authentication required');
    }

    const { data: roles } = await supabase
        .from('user_roles')
        .select('role, university_id, college_id')
        .eq('user_id', user.id)
        .eq('is_active', true);

    if (!roles?.length) {
        return kitError(403, 'No active role assignments');
    }

    const role = roles[0];
    if (!['university_admin', 'principal'].includes(role.role)) {
        return kitError(403, 'Only University Admin or Principal can modify integration settings');
    }

    let body: unknown;
    try {
        body = await request.json();
    } catch {
        return kitError(400, 'Invalid JSON body');
    }

    const parsed = gcSettingsSchema.safeParse(body);
    if (!parsed.success) {
        return kitError(400, parsed.error.issues[0]?.message ?? 'Invalid request');
    }

    const { setting_key, setting_value } = parsed.data;

    if (!ALLOWED_SETTINGS.includes(setting_key as typeof ALLOWED_SETTINGS[number])) {
        return kitError(400, `Invalid setting key: ${setting_key}`);
    }

    const { data: settingId, error } = await supabase.rpc('gc_upsert_setting', {
        p_university_id: role.university_id,
        p_college_id: role.college_id ?? null,
        p_setting_key: setting_key,
        p_setting_value: setting_value
    });

    if (error) {
        return kitError(500, `Failed to save setting: ${error.message}`);
    }

    return json({ success: true, settingId });
};
