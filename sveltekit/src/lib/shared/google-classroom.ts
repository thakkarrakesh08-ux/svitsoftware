// Google Classroom Integration - Types and Schemas
// Shared types used across client and server

import { z } from 'zod';

// ============================================================================
// OAuth 2.0 Types
// ============================================================================

export const GCConnectionScope = z.enum(['university', 'college', 'faculty']);
export type GCConnectionScope = z.infer<typeof GCConnectionScope>;

export const GCConnectionStatus = z.enum(['connected', 'disconnected', 'revoked', 'error']);
export type GCConnectionStatus = z.infer<typeof GCConnectionStatus>;

export const GCMemberType = z.enum(['teacher', 'student', 'owner']);
export type GCMemberType = z.infer<typeof GCMemberType>;

export const GCMappingStatus = z.enum(['pending', 'approved', 'rejected', 'archived']);
export type GCMappingStatus = z.infer<typeof GCMappingStatus>;

export const GCSyncType = z.enum([
    'courses', 'course_members', 'coursework', 'submissions',
    'grades', 'announcements', 'materials', 'full'
]);
export type GCSyncType = z.infer<typeof GCSyncType>;

export const GCSyncStatus = z.enum(['pending', 'running', 'completed', 'failed', 'partial']);
export type GCSyncStatus = z.infer<typeof GCSyncStatus>;

export const GCCourseState = z.enum(['ACTIVE', 'ARCHIVED', 'PROVISIONED', 'DECLINED']);
export type GCCourseState = z.infer<typeof GCCourseState>;

export const GCCourseWorkType = z.enum([
    'ASSIGNMENT', 'SHORT_ANSWER_QUESTION', 'MULTIPLE_CHOICE_QUESTION', 'MATERIAL'
]);
export type GCCourseWorkType = z.infer<typeof GCCourseWorkType>;

export const GCCourseWorkState = z.enum(['PUBLISHED', 'DRAFT', 'DELETED']);
export type GCCourseWorkState = z.infer<typeof GCCourseWorkState>;

export const GCSubmissionState = z.enum([
    'NEW', 'CREATED', 'TURNED_IN', 'RETURNED', 'RECLAIMED_BY_STUDENT'
]);
export type GCSubmissionState = z.infer<typeof GCSubmissionState>;

export const GCAnnouncementState = z.enum(['PUBLISHED', 'DRAFT', 'DELETED']);
export type GCAnnouncementState = z.infer<typeof GCAnnouncementState>;

// ============================================================================
// Google Classroom API Response Types
// ============================================================================

export interface GCUserProfile {
    id: string;
    name: { fullName: string; givenName?: string; familyName?: string };
    emailAddress: string;
    photoUrl?: string;
    permissions?: string[];
    verifiedTeacher?: boolean;
}

export interface GCCourse {
    id: string;
    name: string;
    section?: string;
    descriptionHeading?: string;
    description?: string;
    room?: string;
    ownerId: string;
    creationTime: string;
    updateTime: string;
    enrollmentCode?: string;
    courseState: GCCourseState;
    alternateLink?: string;
    teacherGroupEmail?: string;
    courseGroupEmail?: string;
    teacherFolder?: { id: string; title: string; alternateLink: string };
}

export interface GCCourseWorkResponse {
    courseId: string;
    id: string;
    title: string;
    description?: string;
    materials?: GCMaterial[];
    state: GCCourseWorkState;
    alternateLink?: string;
    creationTime: string;
    updateTime: string;
    dueDate?: { year: number; month: number; day: number };
    dueTime?: { hours: number; minutes: number; seconds: number; nanos: number };
    maxPoints?: number;
    workType: GCCourseWorkType;
    assigneeMode?: 'ALL_STUDENTS' | 'INDIVIDUAL_STUDENTS';
    individualStudentsOptions?: { studentIds: string[] };
    submissionModificationMode?: 'MODIFIABLE_UNTIL_TURNED_IN' | 'MODIFIABLE';
    creatorUserId: string;
    scheduledTime?: string;
    associatedWithDeveloper?: boolean;
}

export interface GCMaterial {
    driveFile?: {
        driveFile: { id: string; title: string; alternateLink: string; thumbnailUrl?: string };
        shareMode: 'VIEW' | 'EDIT' | 'STUDENT_COPY';
    };
    youtubeVideo?: { id: string; title: string; alternateLink: string; thumbnailUrl?: string };
    link?: { url: string; title: string; thumbnailUrl?: string };
    form?: { formUrl: string; title: string; thumbnailUrl?: string };
}

export interface GCStudentSubmission {
    courseId: string;
    courseWorkId: string;
    id: string;
    userId: string;
    creationTime: string;
    updateTime: string;
    state: GCSubmissionState;
    late?: boolean;
    draftGrade?: number;
    assignedGrade?: number;
    alternateLink?: string;
    courseWorkType: GCCourseWorkType;
    associatedWithDeveloper?: boolean;
    submissionHistory?: Array<{
        stateHistory: GCSubmissionState;
        gradeHistory?: number;
        timestamp: string;
    }>;
}

export interface GCAnnouncement {
    courseId: string;
    id: string;
    text: string;
    state: GCAnnouncementState;
    alternateLink?: string;
    creationTime: string;
    updateTime: string;
    creatorUserId: string;
    materials?: GCMaterial[];
    assigneeMode?: 'ALL_STUDENTS' | 'INDIVIDUAL_STUDENTS';
    individualStudentsOptions?: { studentIds: string[] };
}

export interface GCCourseWorkMaterial {
    courseId: string;
    id: string;
    title: string;
    description?: string;
    materials: GCMaterial[];
    state: GCAnnouncementState;
    alternateLink?: string;
    creationTime: string;
    updateTime: string;
    creatorUserId: string;
}

export interface GCListCoursesResponse {
    courses?: GCCourse[];
    nextPageToken?: string;
}

export interface GCListCourseWorkResponse {
    courseWork?: GCCourseWorkResponse[];
    nextPageToken?: string;
}

export interface GCListStudentSubmissionsResponse {
    studentSubmissions?: GCStudentSubmission[];
    nextPageToken?: string;
}

export interface GCListAnnouncementsResponse {
    announcements?: GCAnnouncement[];
    nextPageToken?: string;
}

export interface GCListCourseWorkMaterialsResponse {
    courseWorkMaterial?: GCCourseWorkMaterial[];
    nextPageToken?: string;
}

export interface GCBatchResult<T> {
    items: T[];
    nextPageToken?: string;
    quotaUsed: number;
}

// Type alias for backward compatibility
export type GCCourseWork = GCCourseWorkResponse;

export interface GCListStudentsResponse {
    students?: Array<{
        courseId: string;
        userId: string;
        profile: GCUserProfile;
    }>;
    nextPageToken?: string;
}

export interface GCListTeachersResponse {
    teachers?: Array<{
        courseId: string;
        userId: string;
        profile: GCUserProfile;
    }>;
    nextPageToken?: string;
}

// ============================================================================
// ERP Integration Types
// ============================================================================

export interface GCIntegration {
    id: string;
    university_id: string;
    college_id: string | null;
    connected_by: string;
    google_account_email: string;
    google_account_id: string;
    connection_scope: GCConnectionScope;
    granted_scopes: string[];
    connection_status: GCConnectionStatus;
    connected_at: string;
    last_sync_at: string | null;
    disconnected_at: string | null;
    created_at: string;
    updated_at: string;
}

export interface GCOAuthTokens {
    id: string;
    integration_id: string;
    access_token_encrypted: string;
    refresh_token_encrypted: string | null;
    token_expires_at: string;
    encryption_key_version: number;
    granted_scopes: string[];
    created_at: string;
    updated_at: string;
}

export interface GCCourseMapping {
    id: string;
    university_id: string;
    college_id: string | null;
    google_course_id: string;
    integration_id: string;
    department_id: string | null;
    branch_id: string | null;
    academic_year_id: string | null;
    semester_id: string | null;
    division_id: string | null;
    subject_id: string | null;
    faculty_id: string | null;
    mapping_status: GCMappingStatus;
    created_by: string;
    approved_by: string | null;
    approved_at: string | null;
    created_at: string;
    updated_at: string;
}

export interface GCClassroomCourse {
    id: string;
    integration_id: string;
    google_course_id: string;
    course_name: string;
    course_section: string | null;
    course_description: string | null;
    room: string | null;
    owner_google_user_id: string;
    course_state: GCCourseState;
    enrollment_code: string | null;
    alternate_link: string | null;
    synced_at: string;
    created_at: string;
    updated_at: string;
}

export interface GCCourseMember {
    id: string;
    google_course_id: string;
    integration_id: string;
    google_user_id: string;
    user_type: GCMemberType;
    user_email: string;
    erp_user_id: string | null;
    member_status: string;
    synced_at: string;
    created_at: string;
    updated_at: string;
}

export interface GCERPCourseWork {
    id: string;
    google_course_id: string;
    integration_id: string;
    google_coursework_id: string;
    title: string;
    description: string | null;
    work_type: GCCourseWorkType;
    state: GCCourseWorkState;
    due_date: string | null;
    due_time: string | null;
    max_points: number | null;
    alternate_link: string | null;
    creator_user_id: string;
    erp_assignment_id: string | null;
    synced_at: string;
    created_at: string;
    updated_at: string;
}

export interface GCSubmission {
    id: string;
    google_coursework_id: string;
    integration_id: string;
    google_submission_id: string;
    google_user_id: string;
    erp_student_id: string | null;
    state: GCSubmissionState;
    assigned_grade: number | null;
    draft_grade: number | null;
    late: boolean;
    alternate_link: string | null;
    submission_snapshot: Record<string, unknown>;
    synced_at: string;
    created_at: string;
    updated_at: string;
}

export interface GCAnnouncement {
    id: string;
    google_course_id: string;
    integration_id: string;
    google_announcement_id: string;
    announcement_text: string;
    state: GCAnnouncementState;
    alternate_link: string | null;
    creator_user_id: string;
    erp_announcement_id: string | null;
    synced_at: string;
    created_at: string;
    updated_at: string;
}

export interface GCSyncJob {
    id: string;
    integration_id: string;
    sync_type: GCSyncType;
    source_module: string;
    status: GCSyncStatus;
    started_at: string;
    completed_at: string | null;
    total_records: number;
    success_records: number;
    failed_records: number;
    error_summary: string | null;
    retry_count: number;
    created_by: string;
    created_at: string;
    updated_at: string;
}

export interface GCSyncLog {
    id: string;
    sync_job_id: string;
    entity_type: string;
    external_record_id: string;
    erp_record_id: string | null;
    action: 'create' | 'update' | 'delete' | 'skip' | 'conflict';
    status: 'success' | 'failed' | 'retry';
    error_code: string | null;
    error_message: string | null;
    occurred_at: string;
    metadata: Record<string, unknown>;
}

export interface GCIntegrationSettings {
    id: string;
    university_id: string;
    college_id: string | null;
    setting_key: string;
    setting_value: Record<string, unknown>;
    is_active: boolean;
    updated_by: string | null;
    created_at: string;
    updated_at: string;
}

// ============================================================================
// Dashboard Types
// ============================================================================

export interface GCDashboardSummary {
    connected_accounts: number;
    active_courses: number;
    mapped_subjects: number;
    total_students_synced: number;
    total_assignments_synced: number;
    pending_submissions: number;
    submitted_assignments: number;
    late_submissions: number;
    failed_syncs: number;
    last_successful_sync: string | null;
}

export interface GCCourseWithMapping extends GCClassroomCourse {
    mapping?: GCCourseMapping;
    subject_name?: string;
    faculty_name?: string;
    student_count?: number;
    assignment_count?: number;
}

export interface GCAssignmentWithSubmissions extends GCCourseWorkResponse {
    submission_count?: number;
    pending_count?: number;
    submitted_count?: number;
    late_count?: number;
    graded_count?: number;
}

// ============================================================================
// Request/Response Schemas
// ============================================================================

export const gcConnectSchema = z.object({
    connection_scope: GCConnectionScope,
    college_id: z.string().uuid().optional(),
    redirect_uri: z.string().url().optional()
});

export const gcCallbackSchema = z.object({
    code: z.string().min(1),
    state: z.string().min(1),
    error: z.string().optional(),
    error_description: z.string().optional()
});

export const gcDisconnectSchema = z.object({
    integration_id: z.string().uuid()
});

export const gcCreateMappingSchema = z.object({
    google_course_id: z.string().min(1),
    integration_id: z.string().uuid(),
    department_id: z.string().uuid(),
    branch_id: z.string().uuid().optional(),
    academic_year_id: z.string().uuid().optional(),
    semester_id: z.string().uuid().optional(),
    division_id: z.string().uuid().optional(),
    subject_id: z.string().uuid(),
    faculty_id: z.string().uuid().optional(),
    mapping_status: GCMappingStatus.default('pending')
});

export const gcApproveMappingSchema = z.object({
    mapping_id: z.string().uuid(),
    approve: z.boolean()
});

export const gcSyncJobSchema = z.object({
    integration_id: z.string().uuid(),
    sync_type: GCSyncType,
    source_module: z.string().min(1).max(60)
});

export const gcUpdateSyncJobSchema = z.object({
    job_id: z.string().uuid(),
    status: GCSyncStatus,
    total_records: z.number().int().nonnegative().default(0),
    success_records: z.number().int().nonnegative().default(0),
    failed_records: z.number().int().nonnegative().default(0),
    error_summary: z.string().optional()
});

export const gcLogSyncSchema = z.object({
    sync_job_id: z.string().uuid(),
    entity_type: z.string().min(1).max(80),
    external_record_id: z.string().min(1),
    erp_record_id: z.string().uuid().optional(),
    action: z.enum(['create', 'update', 'delete', 'skip', 'conflict']),
    status: z.enum(['success', 'failed', 'retry']),
    error_code: z.string().optional(),
    error_message: z.string().optional(),
    metadata: z.record(z.string(), z.unknown()).default({})
});

export const gcSettingsSchema = z.object({
    university_id: z.string().uuid(),
    college_id: z.string().uuid().optional(),
    setting_key: z.string().min(1).max(80),
    setting_value: z.record(z.string(), z.unknown()),
    is_active: z.boolean().default(true)
});

export const gcGradeSyncSchema = z.object({
    submission_id: z.string().uuid(),
    assigned_grade: z.number().min(0),
    max_points: z.number().min(0).optional()
});

export const gcAssignmentSyncSchema = z.object({
    google_course_id: z.string().min(1),
    integration_id: z.string().uuid(),
    google_coursework_id: z.string().min(1),
    title: z.string().min(1).max(300),
    description: z.string().optional(),
    work_type: GCCourseWorkType,
    state: GCCourseWorkState,
    due_date: z.string().date().optional(),
    due_time: z.string().time().optional(),
    max_points: z.number().min(0).optional(),
    alternate_link: z.string().url().optional(),
    creator_user_id: z.string().min(1),
    erp_assignment_id: z.string().uuid().optional()
});

// ============================================================================
// Configuration Constants
// ============================================================================

export const GC_REQUIRED_SCOPES = [
    'https://www.googleapis.com/auth/classroom.courses.readonly',
    'https://www.googleapis.com/auth/classroom.rosters.readonly',
    'https://www.googleapis.com/auth/classroom.coursework.students.readonly',
    'https://www.googleapis.com/auth/classroom.coursework.me.readonly',
    'https://www.googleapis.com/auth/classroom.announcements.readonly',
    'https://www.googleapis.com/auth/classroom.courseworkmaterials.readonly'
] as const;

export const GC_WRITE_SCOPES = [
    'https://www.googleapis.com/auth/classroom.courses',
    'https://www.googleapis.com/auth/classroom.coursework.students',
    'https://www.googleapis.com/auth/classroom.coursework.me',
    'https://www.googleapis.com/auth/classroom.announcements',
    'https://www.googleapis.com/auth/classroom.courseworkmaterials'
] as const;

export const GC_DEFAULT_SCOPES = GC_REQUIRED_SCOPES;

export const GC_API_BASE = 'https://classroom.googleapis.com/v1';
export const GC_TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const GC_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';

export const GC_QUOTA_LIMITS = {
    requests_per_day: 1000000,
    requests_per_100_seconds: 5000,
    requests_per_100_seconds_per_user: 1000
} as const;

export const GC_MAX_PAGE_SIZE = 500;
export const GC_DEFAULT_PAGE_SIZE = 100;

export const GC_SYNC_BATCH_SIZE = 100;
export const GC_MAX_RETRIES = 3;
export const GC_RETRY_BASE_DELAY_MS = 1000;
export const GC_MAX_RETRY_DELAY_MS = 60000;

export const GC_SYNC_TYPES = [
    'courses',
    'members',
    'coursework',
    'submissions',
    'grades',
    'announcements',
    'materials',
    'full'
] as const;

export const GC_SYNC_SCHEDULES = [
    'manual',
    'hourly',
    'daily',
    'weekly'
] as const;

// ============================================================================
// Utility Functions
// ============================================================================

export function isGCTokenExpired(expiresAt: string): boolean {
    const buffer = 5 * 60 * 1000; // 5 minutes
    return new Date(expiresAt).getTime() - Date.now() < buffer;
}

export function gcCourseStateToString(state: GCCourseState): string {
    const labels: Record<GCCourseState, string> = {
        ACTIVE: 'Active',
        ARCHIVED: 'Archived',
        PROVISIONED: 'Provisioned',
        DECLINED: 'Declined'
    };
    return labels[state] ?? state;
}

export function gcSubmissionStateToString(state: GCSubmissionState): string {
    const labels: Record<GCSubmissionState, string> = {
        NEW: 'New',
        CREATED: 'Created',
        TURNED_IN: 'Turned In',
        RETURNED: 'Returned',
        RECLAIMED_BY_STUDENT: 'Reclaimed by Student'
    };
    return labels[state] ?? state;
}

export function gcCourseWorkTypeToString(type: GCCourseWorkType): string {
    const labels: Record<GCCourseWorkType, string> = {
        ASSIGNMENT: 'Assignment',
        SHORT_ANSWER_QUESTION: 'Short Answer Question',
        MULTIPLE_CHOICE_QUESTION: 'Multiple Choice Question',
        MATERIAL: 'Material'
    };
    return labels[type] ?? type;
}

export function gcSyncStatusToString(status: GCSyncStatus): string {
    const labels: Record<GCSyncStatus, string> = {
        pending: 'Pending',
        running: 'Running',
        completed: 'Completed',
        failed: 'Failed',
        partial: 'Partial'
    };
    return labels[status] ?? status;
}

export function gcMappingStatusToString(status: GCMappingStatus): string {
    const labels: Record<GCMappingStatus, string> = {
        pending: 'Pending Approval',
        approved: 'Approved',
        rejected: 'Rejected',
        archived: 'Archived'
    };
    return labels[status] ?? status;
}

export function gcConnectionStatusToString(status: GCConnectionStatus): string {
    const labels: Record<GCConnectionStatus, string> = {
        connected: 'Connected',
        disconnected: 'Disconnected',
        revoked: 'Revoked',
        error: 'Error'
    };
    return labels[status] ?? status;
}
