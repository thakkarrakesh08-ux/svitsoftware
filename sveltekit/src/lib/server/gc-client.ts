// Google Classroom Integration - API Client
// Server-side Google Classroom API wrapper with quota management and retry logic

import type { RequestEvent } from '@sveltejs/kit';
import { GC_API_BASE, GC_TOKEN_URL, GC_QUOTA_LIMITS, GC_MAX_PAGE_SIZE, GC_DEFAULT_PAGE_SIZE, GC_MAX_RETRIES, GC_RETRY_BASE_DELAY_MS, GC_MAX_RETRY_DELAY_MS } from '../shared/google-classroom';
import { encryptToken, decryptToken } from './gc-encryption';
import { createSupabaseServerClient } from './supabase';

export interface GCQuotaStatus {
    used: number;
    limit: number;
    resetAt: Date;
    percentage: number;
}

export interface GCBatchResult<T> {
    items: T[];
    nextPageToken?: string;
    quotaUsed: number;
}

export interface GCErrorResponse {
    error: {
        code: number;
        message: string;
        status: string;
        details?: Array<{
            '@type': string;
            [key: string]: unknown;
        }>;
    };
}

class GCQuotaManager {
    private static instance: GCQuotaManager;
    private dailyUsed = 0;
    private burstUsed = 0;
    private burstResetAt = Date.now() + 100_000; // 100 seconds
    private dailyResetAt = this.getNextMidnight();

    private constructor() {}

    static getInstance(): GCQuotaManager {
        if (!GCQuotaManager.instance) {
            GCQuotaManager.instance = new GCQuotaManager();
        }
        return GCQuotaManager.instance;
    }

    private getNextMidnight(): number {
        const now = new Date();
        const midnight = new Date(now);
        midnight.setHours(24, 0, 0, 0);
        return midnight.getTime();
    }

    checkDailyQuota(requests: number = 1): boolean {
        if (Date.now() >= this.dailyResetAt) {
            this.dailyUsed = 0;
            this.dailyResetAt = this.getNextMidnight();
        }
        return this.dailyUsed + requests <= GC_QUOTA_LIMITS.requests_per_day;
    }

    checkBurstQuota(requests: number = 1): boolean {
        if (Date.now() >= this.burstResetAt) {
            this.burstUsed = 0;
            this.burstResetAt = Date.now() + 100_000;
        }
        return this.burstUsed + requests <= GC_QUOTA_LIMITS.requests_per_100_seconds;
    }

    consume(requests: number = 1): void {
        this.dailyUsed += requests;
        this.burstUsed += requests;
    }

    getStatus(): GCQuotaStatus {
        if (Date.now() >= this.dailyResetAt) {
            this.dailyUsed = 0;
            this.dailyResetAt = this.getNextMidnight();
        }
        return {
            used: this.dailyUsed,
            limit: GC_QUOTA_LIMITS.requests_per_day,
            resetAt: new Date(this.dailyResetAt),
            percentage: (this.dailyUsed / GC_QUOTA_LIMITS.requests_per_day) * 100
        };
    }

    getBurstStatus(): { used: number; limit: number; resetAt: Date } {
        if (Date.now() >= this.burstResetAt) {
            this.burstUsed = 0;
            this.burstResetAt = Date.now() + 100_000;
        }
        return {
            used: this.burstUsed,
            limit: GC_QUOTA_LIMITS.requests_per_100_seconds,
            resetAt: new Date(this.burstResetAt)
        };
    }
}

export class GCApiError extends Error {
    public readonly code: number;
    public readonly status: string;
    public readonly details?: GCErrorResponse['error']['details'];
    public readonly isRetryable: boolean;
    public readonly isQuotaExceeded: boolean;
    public readonly isUnauthorized: boolean;
    public readonly isNotFound: boolean;

    constructor(response: GCErrorResponse) {
        super(response.error.message);
        this.name = 'GCApiError';
        this.code = response.error.code;
        this.status = response.error.status;
        this.details = response.error.details;
        this.isRetryable = [429, 500, 502, 503, 504].includes(response.error.code);
        this.isQuotaExceeded = response.error.code === 429;
        this.isUnauthorized = response.error.code === 401;
        this.isNotFound = response.error.code === 404;
    }
}

/**
 * Sleep utility for retry delays
 */
function sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Calculate exponential backoff delay with jitter
 */
function calculateBackoff(attempt: number, baseDelay: number, maxDelay: number): number {
    const delay = Math.min(baseDelay * Math.pow(2, attempt), maxDelay);
    const jitter = Math.random() * delay * 0.3; // 0-30% jitter
    return Math.floor(delay + jitter);
}

/**
 * Google Classroom API Client
 */
export class GCClient {
    private accessToken: string;
    private quotaManager: GCQuotaManager;

    constructor(accessToken: string) {
        this.accessToken = accessToken;
        this.quotaManager = GCQuotaManager.getInstance();
    }

    /**
     * Make an authenticated request to Google Classroom API
     */
    private async request<T>(
        method: string,
        path: string,
        params?: URLSearchParams,
        body?: unknown,
        attempt: number = 0
    ): Promise<T> {
        // Check quota before making request
        if (!this.quotaManager.checkDailyQuota() || !this.quotaManager.checkBurstQuota()) {
            const status = this.quotaManager.getStatus();
            throw new GCApiError({
                error: {
                    code: 429,
                    message: `Quota exceeded: ${status.percentage.toFixed(1)}% of daily limit used`,
                    status: 'RESOURCE_EXHAUSTED'
                }
            });
        }

        const url = new URL(`${GC_API_BASE}${path}`);
        if (params) {
            url.search = params.toString();
        }

        const headers: Record<string, string> = {
            'Authorization': `Bearer ${this.accessToken}`,
            'Content-Type': 'application/json',
            'Accept': 'application/json'
        };

        const options: RequestInit = {
            method,
            headers,
            body: body ? JSON.stringify(body) : undefined
        };

        try {
            const response = await fetch(url.toString(), options);
            this.quotaManager.consume(1);

            if (!response.ok) {
                let errorData: GCErrorResponse;
                try {
                    errorData = await response.json();
                } catch {
                    throw new GCApiError({
                        error: {
                            code: response.status,
                            message: response.statusText,
                            status: 'ERROR'
                        }
                    });
                }

                const apiError = new GCApiError(errorData);

                // Retry on retryable errors
                if (apiError.isRetryable && attempt < GC_MAX_RETRIES) {
                    const delay = calculateBackoff(attempt, GC_RETRY_BASE_DELAY_MS, GC_MAX_RETRY_DELAY_MS);
                    await sleep(delay);
                    return this.request<T>(method, path, params, body, attempt + 1);
                }

                throw apiError;
            }

            if (response.status === 204) {
                return undefined as T;
            }

            return await response.json();
        } catch (error) {
            if (error instanceof GCApiError) {
                throw error;
            }
            // Network or other errors - retry
            if (attempt < GC_MAX_RETRIES) {
                const delay = calculateBackoff(attempt, GC_RETRY_BASE_DELAY_MS, GC_MAX_RETRY_DELAY_MS);
                await sleep(delay);
                return this.request<T>(method, path, params, body, attempt + 1);
            }
            throw new GCApiError({
                error: {
                    code: 0,
                    message: error instanceof Error ? error.message : 'Unknown error',
                    status: 'NETWORK_ERROR'
                }
            });
        }
    }

    // ========================================================================
    // User Profile
    // ========================================================================

    async getUserProfile(userId: string = 'me'): Promise<import('../shared/google-classroom').GCUserProfile> {
        return this.request('GET', `/userProfiles/${userId}`);
    }

    // ========================================================================
    // Courses
    // ========================================================================

    async listCourses(options: {
        pageSize?: number;
        pageToken?: string;
        courseStates?: string[];
        studentId?: string;
        teacherId?: string;
    } = {}): Promise<GCBatchResult<import('../shared/google-classroom').GCCourse>> {
        const params = new URLSearchParams();
        params.set('pageSize', String(Math.min(options.pageSize ?? GC_DEFAULT_PAGE_SIZE, GC_MAX_PAGE_SIZE)));
        if (options.pageToken) params.set('pageToken', options.pageToken);
        if (options.courseStates?.length) params.set('courseStates', options.courseStates.join(','));
        if (options.studentId) params.set('studentId', options.studentId);
        if (options.teacherId) params.set('teacherId', options.teacherId);

        const response = await this.request<import('../shared/google-classroom').GCListCoursesResponse>('GET', '/courses', params);
        return {
            items: response.courses ?? [],
            nextPageToken: response.nextPageToken,
            quotaUsed: 1
        };
    }

    async getCourse(courseId: string): Promise<import('../shared/google-classroom').GCCourse> {
        return this.request('GET', `/courses/${courseId}`);
    }

    async listCourseStudents(courseId: string, options: {
        pageSize?: number;
        pageToken?: string;
    } = {}): Promise<GCBatchResult<import('../shared/google-classroom').GCListStudentsResponse['students'][0]>> {
        const params = new URLSearchParams();
        params.set('pageSize', String(Math.min(options.pageSize ?? GC_DEFAULT_PAGE_SIZE, GC_MAX_PAGE_SIZE)));
        if (options.pageToken) params.set('pageToken', options.pageToken);

        const response = await this.request<import('../shared/google-classroom').GCListStudentsResponse>('GET', `/courses/${courseId}/students`, params);
        return {
            items: response.students ?? [],
            nextPageToken: response.nextPageToken,
            quotaUsed: 1
        };
    }

    async listCourseTeachers(courseId: string, options: {
        pageSize?: number;
        pageToken?: string;
    } = {}): Promise<GCBatchResult<import('../shared/google-classroom').GCListTeachersResponse['teachers'][0]>> {
        const params = new URLSearchParams();
        params.set('pageSize', String(Math.min(options.pageSize ?? GC_DEFAULT_PAGE_SIZE, GC_MAX_PAGE_SIZE)));
        if (options.pageToken) params.set('pageToken', options.pageToken);

        const response = await this.request<import('../shared/google-classroom').GCListTeachersResponse>('GET', `/courses/${courseId}/teachers`, params);
        return {
            items: response.teachers ?? [],
            nextPageToken: response.nextPageToken,
            quotaUsed: 1
        };
    }

    // ========================================================================
    // CourseWork (Assignments)
    // ========================================================================

    async listCourseWork(courseId: string, options: {
        pageSize?: number;
        pageToken?: string;
        courseWorkStates?: string[];
    } = {}): Promise<GCBatchResult<import('../shared/google-classroom').GCCourseWork>> {
        const params = new URLSearchParams();
        params.set('pageSize', String(Math.min(options.pageSize ?? GC_DEFAULT_PAGE_SIZE, GC_MAX_PAGE_SIZE)));
        if (options.pageToken) params.set('pageToken', options.pageToken);
        if (options.courseWorkStates?.length) params.set('courseWorkStates', options.courseWorkStates.join(','));

        const response = await this.request<import('../shared/google-classroom').GCListCourseWorkResponse>('GET', `/courses/${courseId}/courseWork`, params);
        return {
            items: response.courseWork ?? [],
            nextPageToken: response.nextPageToken,
            quotaUsed: 1
        };
    }

    async getCourseWork(courseId: string, courseWorkId: string): Promise<import('../shared/google-classroom').GCCourseWork> {
        return this.request('GET', `/courses/${courseId}/courseWork/${courseWorkId}`);
    }

    async createCourseWork(courseId: string, courseWork: Partial<import('../shared/google-classroom').GCCourseWork>): Promise<import('../shared/google-classroom').GCCourseWork> {
        return this.request('POST', `/courses/${courseId}/courseWork`, undefined, courseWork);
    }

    async updateCourseWork(courseId: string, courseWorkId: string, courseWork: Partial<import('../shared/google-classroom').GCCourseWork>, updateMask?: string): Promise<import('../shared/google-classroom').GCCourseWork> {
        const params = new URLSearchParams();
        if (updateMask) params.set('updateMask', updateMask);
        return this.request('PATCH', `/courses/${courseId}/courseWork/${courseWorkId}`, params, courseWork);
    }

    // ========================================================================
    // Student Submissions
    // ========================================================================

    async listStudentSubmissions(courseId: string, courseWorkId: string, options: {
        pageSize?: number;
        pageToken?: string;
        states?: string[];
        studentId?: string;
    } = {}): Promise<GCBatchResult<import('../shared/google-classroom').GCStudentSubmission>> {
        const params = new URLSearchParams();
        params.set('pageSize', String(Math.min(options.pageSize ?? GC_DEFAULT_PAGE_SIZE, GC_MAX_PAGE_SIZE)));
        if (options.pageToken) params.set('pageToken', options.pageToken);
        if (options.states?.length) params.set('states', options.states.join(','));
        if (options.studentId) params.set('studentId', options.studentId);

        const response = await this.request<import('../shared/google-classroom').GCListStudentSubmissionsResponse>('GET', `/courses/${courseId}/courseWork/${courseWorkId}/studentSubmissions`, params);
        return {
            items: response.studentSubmissions ?? [],
            nextPageToken: response.nextPageToken,
            quotaUsed: 1
        };
    }

    async getStudentSubmission(courseId: string, courseWorkId: string, submissionId: string): Promise<import('../shared/google-classroom').GCStudentSubmission> {
        return this.request('GET', `/courses/${courseId}/courseWork/${courseWorkId}/studentSubmissions/${submissionId}`);
    }

    async patchStudentSubmission(
        courseId: string,
        courseWorkId: string,
        submissionId: string,
        submission: Partial<import('../shared/google-classroom').GCStudentSubmission>,
        updateMask: string
    ): Promise<import('../shared/google-classroom').GCStudentSubmission> {
        const params = new URLSearchParams();
        params.set('updateMask', updateMask);
        return this.request('PATCH', `/courses/${courseId}/courseWork/${courseWorkId}/studentSubmissions/${submissionId}`, params, submission);
    }

    // ========================================================================
    // Announcements
    // ========================================================================

    async listAnnouncements(courseId: string, options: {
        pageSize?: number;
        pageToken?: string;
        announcementStates?: string[];
    } = {}): Promise<GCBatchResult<import('../shared/google-classroom').GCAnnouncement>> {
        const params = new URLSearchParams();
        params.set('pageSize', String(Math.min(options.pageSize ?? GC_DEFAULT_PAGE_SIZE, GC_MAX_PAGE_SIZE)));
        if (options.pageToken) params.set('pageToken', options.pageToken);
        if (options.announcementStates?.length) params.set('announcementStates', options.announcementStates.join(','));

        const response = await this.request<import('../shared/google-classroom').GCListAnnouncementsResponse>('GET', `/courses/${courseId}/announcements`, params);
        return {
            items: response.announcements ?? [],
            nextPageToken: response.nextPageToken,
            quotaUsed: 1
        };
    }

    async getAnnouncement(courseId: string, announcementId: string): Promise<import('../shared/google-classroom').GCAnnouncement> {
        return this.request('GET', `/courses/${courseId}/announcements/${announcementId}`);
    }

    // ========================================================================
    // CourseWork Materials
    // ========================================================================

    async listCourseWorkMaterials(courseId: string, options: {
        pageSize?: number;
        pageToken?: string;
    } = {}): Promise<GCBatchResult<import('../shared/google-classroom').GCCourseWorkMaterial>> {
        const params = new URLSearchParams();
        params.set('pageSize', String(Math.min(options.pageSize ?? GC_DEFAULT_PAGE_SIZE, GC_MAX_PAGE_SIZE)));
        if (options.pageToken) params.set('pageToken', options.pageToken);

        const response = await this.request<import('../shared/google-classroom').GCListCourseWorkMaterialsResponse>('GET', `/courses/${courseId}/courseWorkMaterials`, params);
        return {
            items: response.courseWorkMaterial ?? [],
            nextPageToken: response.nextPageToken,
            quotaUsed: 1
        };
    }

    async getCourseWorkMaterial(courseId: string, materialId: string): Promise<import('../shared/google-classroom').GCCourseWorkMaterial> {
        return this.request('GET', `/courses/${courseId}/courseWorkMaterials/${materialId}`);
    }

    // ========================================================================
    // Quota Management
    // ========================================================================

    getQuotaStatus(): GCQuotaStatus {
        return this.quotaManager.getStatus();
    }

    getBurstStatus(): { used: number; limit: number; resetAt: Date } {
        return this.quotaManager.getBurstStatus();
    }
}

/**
 * OAuth 2.0 Token Management
 */
export interface GCTokenResponse {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
    token_type: string;
    scope: string;
}

export async function exchangeCodeForTokens(
    code: string,
    redirectUri: string,
    codeVerifier?: string
): Promise<GCTokenResponse> {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

    if (!clientId || !clientSecret) {
        throw new Error('Google OAuth credentials not configured (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET)');
    }

    const params = new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code'
    });

    if (codeVerifier) {
        params.set('code_verifier', codeVerifier);
    }

    const response = await fetch(GC_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString()
    });

    if (!response.ok) {
        const error = await response.json().catch(() => ({ error: 'token_exchange_failed' }));
        throw new Error(`Token exchange failed: ${error.error_description ?? error.error ?? response.statusText}`);
    }

    return response.json();
}

export async function refreshAccessToken(refreshToken: string): Promise<GCTokenResponse> {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

    if (!clientId || !clientSecret) {
        throw new Error('Google OAuth credentials not configured');
    }

    const params = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token'
    });

    const response = await fetch(GC_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString()
    });

    if (!response.ok) {
        const error = await response.json().catch(() => ({ error: 'refresh_failed' }));
        throw new Error(`Token refresh failed: ${error.error_description ?? error.error ?? response.statusText}`);
    }

    return response.json();
}

export async function revokeToken(token: string): Promise<void> {
    await fetch('https://oauth2.googleapis.com/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token }).toString()
    });
}

/**
 * Generate OAuth authorization URL with PKCE
 */
export function generateAuthUrl(
    redirectUri: string,
    scopes: string[],
    state: string,
    codeChallenge?: string,
    codeChallengeMethod: 'S256' | 'plain' = 'S256'
): string {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId) {
        throw new Error('GOOGLE_CLIENT_ID not configured');
    }

    const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: scopes.join(' '),
        state,
        access_type: 'offline',
        prompt: 'consent',
        include_granted_scopes: 'true'
    });

    if (codeChallenge) {
        params.set('code_challenge', codeChallenge);
        params.set('code_challenge_method', codeChallengeMethod);
    }

    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

/**
 * Generate PKCE code verifier and challenge
 */
export function generatePKCE(): { codeVerifier: string; codeChallenge: string } {
    const codeVerifier = randomBytes(32).toString('base64url');
    const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
    return { codeVerifier, codeChallenge };
}

function createHash(algorithm: string) {
    return {
        update(data: string) {
            return {
                digest(encoding: string) {
                    const crypto = require('crypto');
                    return crypto.createHash(algorithm).update(data).digest(encoding);
                }
            };
        }
    };
}

/**
 * Get valid access token for integration, refreshing if needed
 */
export async function getValidAccessToken(
    event: RequestEvent,
    integrationId: string
): Promise<string> {
    const supabase = createSupabaseServerClient(event.cookies, event.url.protocol === 'https:');
    
    // Call the database function to get/refresh token
    const { data, error } = await supabase.rpc('gc_get_access_token', { p_integration_id: integrationId });
    
    if (error) {
        // Check if it's a token expired error with refresh token
        if (error.message?.startsWith('TOKEN_EXPIRED|')) {
            const refreshToken = error.message.split('|')[1];
            const tokenResponse = await refreshAccessToken(refreshToken);
            
            // Store new tokens
            await supabase.rpc('gc_store_tokens', {
                p_integration_id: integrationId,
                p_access_token: tokenResponse.access_token,
                p_refresh_token: tokenResponse.refresh_token ?? refreshToken,
                p_expires_at: new Date(Date.now() + tokenResponse.expires_in * 1000).toISOString(),
                p_granted_scopes: tokenResponse.scope.split(' '),
                p_key_version: 1
            });
            
            return tokenResponse.access_token;
        }
        throw new Error(`Failed to get access token: ${error.message}`);
    }
    
    return data;
}
