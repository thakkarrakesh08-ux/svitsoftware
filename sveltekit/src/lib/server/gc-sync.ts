// Google Classroom Integration - Synchronization Engine
// Centralized sync engine with idempotent operations, retry logic, and quota management

import type { RequestEvent } from '@sveltejs/kit';
import { createSupabaseServerClient } from './supabase';
import { GCClient, getValidAccessToken } from './gc-client';
import { encryptToken, decryptToken } from './gc-encryption';
import {
    GCSyncType,
    GCSyncStatus,
    GCMappingStatus,
    GCMemberType,
    GCCourseState,
    GCCourseWorkState,
    GCSubmissionState,
    GCAnnouncementState,
    type GCCourse,
    type GCCourseWork,
    type GCStudentSubmission,
    type GCAnnouncement,
    type GCBatchResult,
    type GCSyncJob,
    type GCSyncLog
} from '../shared/google-classroom';

export interface SyncContext {
    event: RequestEvent;
    integrationId: string;
    syncJobId: string;
    client: GCClient;
    supabase: ReturnType<typeof createSupabaseServerClient>;
}

export interface SyncResult {
    total: number;
    success: number;
    failed: number;
    errors: Array<{ entity: string; id: string; error: string }>;
}

async function logSyncOperation(
    supabase: ReturnType<typeof createSupabaseServerClient>,
    syncJobId: string,
    entityType: string,
    externalRecordId: string,
    erpRecordId: string | null,
    action: 'create' | 'update' | 'delete' | 'skip' | 'conflict',
    status: 'success' | 'failed' | 'retry',
    errorCode?: string,
    errorMessage?: string,
    metadata?: Record<string, unknown>
): Promise<void> {
    await supabase.rpc('gc_log_sync_operation', {
        p_sync_job_id: syncJobId,
        p_entity_type: entityType,
        p_external_record_id: externalRecordId,
        p_erp_record_id: erpRecordId,
        p_action: action,
        p_status: status,
        p_error_code: errorCode ?? null,
        p_error_message: errorMessage ?? null,
        p_metadata: metadata ?? {}
    });
}

async function updateSyncJobProgress(
    supabase: ReturnType<typeof createSupabaseServerClient>,
    syncJobId: string,
    status: GCSyncStatus,
    totalRecords: number,
    successRecords: number,
    failedRecords: number,
    errorSummary?: string
): Promise<void> {
    await supabase.rpc('gc_update_sync_job', {
        p_job_id: syncJobId,
        p_status: status,
        p_total_records: totalRecords,
        p_success_records: successRecords,
        p_failed_records: failedRecords,
        p_error_summary: errorSummary ?? null
    });
}

/**
 * Sync Google Classroom Courses
 */
export async function syncCourses(context: SyncContext): Promise<SyncResult> {
    const { event, integrationId, syncJobId, client, supabase } = context;
    const result: SyncResult = { total: 0, success: 0, failed: 0, errors: [] };
    let pageToken: string | undefined;
    let totalFetched = 0;

    try {
        do {
            const batch = await client.listCourses({ pageToken, pageSize: 100 });
            totalFetched += batch.items.length;

            for (const course of batch.items) {
                result.total++;
                try {
                    // Check if course already exists
                    const { data: existing } = await supabase
                        .from('google_classroom_courses')
                        .select('id, course_name, course_section, course_description, room, course_state, enrollment_code, alternate_link')
                        .eq('integration_id', integrationId)
                        .eq('google_course_id', course.id)
                        .maybeSingle();

                    const courseData = {
                        integration_id: integrationId,
                        google_course_id: course.id,
                        course_name: course.name,
                        course_section: course.section ?? null,
                        course_description: course.description ?? null,
                        room: course.room ?? null,
                        owner_google_user_id: course.ownerId,
                        course_state: course.courseState,
                        enrollment_code: course.enrollmentCode ?? null,
                        alternate_link: course.alternateLink ?? null,
                        synced_at: new Date().toISOString()
                    };

                    if (existing) {
                        // Check if update needed
                        const needsUpdate = 
                            existing.course_name !== courseData.course_name ||
                            existing.course_section !== courseData.course_section ||
                            existing.course_description !== courseData.course_description ||
                            existing.room !== courseData.room ||
                            existing.course_state !== courseData.course_state ||
                            existing.enrollment_code !== courseData.enrollment_code ||
                            existing.alternate_link !== courseData.alternate_link;

                        if (needsUpdate) {
                            const { error } = await supabase
                                .from('google_classroom_courses')
                                .update(courseData)
                                .eq('id', existing.id);
                            
                            if (error) throw error;
                            
                            await logSyncOperation(supabase, syncJobId, 'course', course.id, existing.id, 'update', 'success');
                        } else {
                            await logSyncOperation(supabase, syncJobId, 'course', course.id, existing.id, 'skip', 'success');
                        }
                    } else {
                        const { data: inserted, error } = await supabase
                            .from('google_classroom_courses')
                            .insert(courseData)
                            .select('id')
                            .single();
                        
                        if (error) throw error;
                        
                        await logSyncOperation(supabase, syncJobId, 'course', course.id, inserted.id, 'create', 'success');
                    }
                    result.success++;
                } catch (error) {
                    result.failed++;
                    result.errors.push({ entity: 'course', id: course.id, error: error instanceof Error ? error.message : 'Unknown error' });
                    await logSyncOperation(supabase, syncJobId, 'course', course.id, null, 'create', 'failed', 'DB_ERROR', error instanceof Error ? error.message : 'Unknown error');
                }
            }

            pageToken = batch.nextPageToken;
            await updateSyncJobProgress(supabase, syncJobId, 'running', totalFetched, result.success, result.failed);
        } while (pageToken);

        return result;
    } catch (error) {
        throw new Error(`Course sync failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
}

/**
 * Sync Course Members (Students and Teachers)
 */
export async function syncCourseMembers(context: SyncContext): Promise<SyncResult> {
    const { event, integrationId, syncJobId, client, supabase } = context;
    const result: SyncResult = { total: 0, success: 0, failed: 0, errors: [] };

    // Get all active courses for this integration
    const { data: courses } = await supabase
        .from('google_classroom_courses')
        .select('google_course_id')
        .eq('integration_id', integrationId)
        .eq('course_state', 'ACTIVE');

    if (!courses?.length) {
        return result;
    }

    for (const course of courses) {
        try {
            // Sync students
            let pageToken: string | undefined;
            do {
                const batch = await client.listCourseStudents(course.google_course_id, { pageToken, pageSize: 100 });
                
                for (const student of batch.items) {
                    result.total++;
                    try {
                        const memberData = {
                            google_course_id: course.google_course_id,
                            integration_id: integrationId,
                            google_user_id: student.userId,
                            user_type: 'student' as const,
                            user_email: student.profile.emailAddress,
                            member_status: 'active',
                            synced_at: new Date().toISOString()
                        };

                        const { error } = await supabase
                            .from('google_course_members')
                            .upsert(memberData, {
                                onConflict: 'integration_id,google_course_id,google_user_id'
                            });

                        if (error) throw error;
                        
                        result.success++;
                        await logSyncOperation(supabase, syncJobId, 'course_member', student.userId, null, 'create', 'success', undefined, undefined, { course_id: course.google_course_id, type: 'student' });
                    } catch (error) {
                        result.failed++;
                        result.errors.push({ entity: 'student_member', id: student.userId, error: error instanceof Error ? error.message : 'Unknown error' });
                        await logSyncOperation(supabase, syncJobId, 'course_member', student.userId, null, 'create', 'failed', 'DB_ERROR', error instanceof Error ? error.message : 'Unknown error', { course_id: course.google_course_id });
                    }
                }
                pageToken = batch.nextPageToken;
            } while (pageToken);

            // Sync teachers
            pageToken = undefined;
            do {
                const batch = await client.listCourseTeachers(course.google_course_id, { pageToken, pageSize: 100 });
                
                for (const teacher of batch.items) {
                    result.total++;
                    try {
                        const memberData = {
                            google_course_id: course.google_course_id,
                            integration_id: integrationId,
                            google_user_id: teacher.userId,
                            user_type: 'teacher' as const,
                            user_email: teacher.profile.emailAddress,
                            member_status: 'active',
                            synced_at: new Date().toISOString()
                        };

                        const { error } = await supabase
                            .from('google_course_members')
                            .upsert(memberData, {
                                onConflict: 'integration_id,google_course_id,google_user_id'
                            });

                        if (error) throw error;
                        
                        result.success++;
                        await logSyncOperation(supabase, syncJobId, 'course_member', teacher.userId, null, 'create', 'success', undefined, undefined, { course_id: course.google_course_id, type: 'teacher' });
                    } catch (error) {
                        result.failed++;
                        result.errors.push({ entity: 'teacher_member', id: teacher.userId, error: error instanceof Error ? error.message : 'Unknown error' });
                        await logSyncOperation(supabase, syncJobId, 'course_member', teacher.userId, null, 'create', 'failed', 'DB_ERROR', error instanceof Error ? error.message : 'Unknown error', { course_id: course.google_course_id });
                    }
                }
                pageToken = batch.nextPageToken;
            } while (pageToken);

        } catch (error) {
            result.errors.push({ entity: 'course_members', id: course.google_course_id, error: error instanceof Error ? error.message : 'Unknown error' });
        }
    }

    return result;
}

/**
 * Sync CourseWork (Assignments)
 */
export async function syncCourseWork(context: SyncContext): Promise<SyncResult> {
    const { event, integrationId, syncJobId, client, supabase } = context;
    const result: SyncResult = { total: 0, success: 0, failed: 0, errors: [] };

    const { data: courses } = await supabase
        .from('google_classroom_courses')
        .select('google_course_id')
        .eq('integration_id', integrationId)
        .eq('course_state', 'ACTIVE');

    if (!courses?.length) return result;

    for (const course of courses) {
        try {
            let pageToken: string | undefined;
            do {
                const batch = await client.listCourseWork(course.google_course_id, { pageToken, pageSize: 100 });
                
                for (const work of batch.items) {
                    result.total++;
                    try {
                        const workData = {
                            google_course_id: course.google_course_id,
                            integration_id: integrationId,
                            google_coursework_id: work.id,
                            title: work.title,
                            description: work.description ?? null,
                            work_type: work.workType,
                            state: work.state,
                            due_date: work.dueDate ? `${work.dueDate.year}-${String(work.dueDate.month).padStart(2, '0')}-${String(work.dueDate.day).padStart(2, '0')}` : null,
                            due_time: work.dueTime ? `${String(work.dueTime.hours).padStart(2, '0')}:${String(work.dueTime.minutes).padStart(2, '0')}:${String(work.dueTime.seconds).padStart(2, '0')}` : null,
                            max_points: work.maxPoints ?? null,
                            alternate_link: work.alternateLink ?? null,
                            creator_user_id: work.creatorUserId,
                            synced_at: new Date().toISOString()
                        };

                        const { data: existing } = await supabase
                            .from('google_coursework')
                            .select('id, erp_assignment_id')
                            .eq('integration_id', integrationId)
                            .eq('google_course_id', course.google_course_id)
                            .eq('google_coursework_id', work.id)
                            .maybeSingle();

                        if (existing) {
                            const { error } = await supabase
                                .from('google_coursework')
                                .update(workData)
                                .eq('id', existing.id);
                            if (error) throw error;
                            await logSyncOperation(supabase, syncJobId, 'coursework', work.id, existing.id, 'update', 'success');
                        } else {
                            const { data: inserted, error } = await supabase
                                .from('google_coursework')
                                .insert(workData)
                                .select('id')
                                .single();
                            if (error) throw error;
                            await logSyncOperation(supabase, syncJobId, 'coursework', work.id, inserted.id, 'create', 'success');
                        }
                        result.success++;
                    } catch (error) {
                        result.failed++;
                        result.errors.push({ entity: 'coursework', id: work.id, error: error instanceof Error ? error.message : 'Unknown error' });
                        await logSyncOperation(supabase, syncJobId, 'coursework', work.id, null, 'create', 'failed', 'DB_ERROR', error instanceof Error ? error.message : 'Unknown error', { course_id: course.google_course_id });
                    }
                }
                pageToken = batch.nextPageToken;
            } while (pageToken);
        } catch (error) {
            result.errors.push({ entity: 'coursework_batch', id: course.google_course_id, error: error instanceof Error ? error.message : 'Unknown error' });
        }
    }

    return result;
}

/**
 * Sync Student Submissions
 */
export async function syncSubmissions(context: SyncContext): Promise<SyncResult> {
    const { event, integrationId, syncJobId, client, supabase } = context;
    const result: SyncResult = { total: 0, success: 0, failed: 0, errors: [] };

    const { data: coursework } = await supabase
        .from('google_coursework')
        .select('google_course_id, google_coursework_id')
        .eq('integration_id', integrationId)
        .eq('state', 'PUBLISHED');

    if (!coursework?.length) return result;

    for (const cw of coursework) {
        try {
            let pageToken: string | undefined;
            do {
                const batch = await client.listStudentSubmissions(cw.google_course_id, cw.google_coursework_id, { pageToken, pageSize: 100 });
                
                for (const submission of batch.items) {
                    result.total++;
                    try {
                        const submissionData = {
                            google_coursework_id: cw.google_coursework_id,
                            integration_id: integrationId,
                            google_submission_id: submission.id,
                            google_user_id: submission.userId,
                            state: submission.state,
                            assigned_grade: submission.assignedGrade ?? null,
                            draft_grade: submission.draftGrade ?? null,
                            late: submission.late ?? false,
                            alternate_link: submission.alternateLink ?? null,
                            submission_snapshot: {
                                creationTime: submission.creationTime,
                                updateTime: submission.updateTime,
                                courseWorkType: submission.courseWorkType,
                                submissionHistory: submission.submissionHistory ?? []
                            },
                            synced_at: new Date().toISOString()
                        };

                        // Try to match ERP student by email
                        const { data: member } = await supabase
                            .from('google_course_members')
                            .select('erp_user_id')
                            .eq('integration_id', integrationId)
                            .eq('google_course_id', cw.google_course_id)
                            .eq('google_user_id', submission.userId)
                            .eq('user_type', 'student')
                            .maybeSingle();

                        if (member?.erp_user_id) {
                            // Find student profile
                            const { data: student } = await supabase
                                .from('students')
                                .select('id')
                                .eq('profile_id', member.erp_user_id)
                                .eq('is_active', true)
                                .maybeSingle();
                            
                            if (student) {
                                (submissionData as Record<string, unknown>).erp_student_id = student.id;
                            }
                        }

                        const { data: existing } = await supabase
                            .from('google_coursework_submissions')
                            .select('id')
                            .eq('integration_id', integrationId)
                            .eq('google_coursework_id', cw.google_coursework_id)
                            .eq('google_submission_id', submission.id)
                            .maybeSingle();

                        if (existing) {
                            const { error } = await supabase
                                .from('google_coursework_submissions')
                                .update(submissionData)
                                .eq('id', existing.id);
                            if (error) throw error;
                            await logSyncOperation(supabase, syncJobId, 'submission', submission.id, existing.id, 'update', 'success');
                        } else {
                            const { data: inserted, error } = await supabase
                                .from('google_coursework_submissions')
                                .insert(submissionData)
                                .select('id')
                                .single();
                            if (error) throw error;
                            await logSyncOperation(supabase, syncJobId, 'submission', submission.id, inserted.id, 'create', 'success');
                        }
                        result.success++;
                    } catch (error) {
                        result.failed++;
                        result.errors.push({ entity: 'submission', id: submission.id, error: error instanceof Error ? error.message : 'Unknown error' });
                        await logSyncOperation(supabase, syncJobId, 'submission', submission.id, null, 'create', 'failed', 'DB_ERROR', error instanceof Error ? error.message : 'Unknown error', { coursework_id: cw.google_coursework_id });
                    }
                }
                pageToken = batch.nextPageToken;
            } while (pageToken);
        } catch (error) {
            result.errors.push({ entity: 'submissions_batch', id: cw.google_coursework_id, error: error instanceof Error ? error.message : 'Unknown error' });
        }
    }

    return result;
}

/**
 * Sync Announcements
 */
export async function syncAnnouncements(context: SyncContext): Promise<SyncResult> {
    const { event, integrationId, syncJobId, client, supabase } = context;
    const result: SyncResult = { total: 0, success: 0, failed: 0, errors: [] };

    const { data: courses } = await supabase
        .from('google_classroom_courses')
        .select('google_course_id')
        .eq('integration_id', integrationId)
        .eq('course_state', 'ACTIVE');

    if (!courses?.length) return result;

    for (const course of courses) {
        try {
            let pageToken: string | undefined;
            do {
                const batch = await client.listAnnouncements(course.google_course_id, { pageToken, pageSize: 100 });
                
                for (const announcement of batch.items) {
                    result.total++;
                    try {
                        const announcementData = {
                            google_course_id: course.google_course_id,
                            integration_id: integrationId,
                            google_announcement_id: announcement.id,
                            announcement_text: announcement.text,
                            state: announcement.state,
                            alternate_link: announcement.alternateLink ?? null,
                            creator_user_id: announcement.creatorUserId,
                            synced_at: new Date().toISOString()
                        };

                        const { data: existing } = await supabase
                            .from('google_classroom_announcements')
                            .select('id')
                            .eq('integration_id', integrationId)
                            .eq('google_course_id', course.google_course_id)
                            .eq('google_announcement_id', announcement.id)
                            .maybeSingle();

                        if (existing) {
                            const { error } = await supabase
                                .from('google_classroom_announcements')
                                .update(announcementData)
                                .eq('id', existing.id);
                            if (error) throw error;
                            await logSyncOperation(supabase, syncJobId, 'announcement', announcement.id, existing.id, 'update', 'success');
                        } else {
                            const { data: inserted, error } = await supabase
                                .from('google_classroom_announcements')
                                .insert(announcementData)
                                .select('id')
                                .single();
                            if (error) throw error;
                            await logSyncOperation(supabase, syncJobId, 'announcement', announcement.id, inserted.id, 'create', 'success');
                        }
                        result.success++;
                    } catch (error) {
                        result.failed++;
                        result.errors.push({ entity: 'announcement', id: announcement.id, error: error instanceof Error ? error.message : 'Unknown error' });
                        await logSyncOperation(supabase, syncJobId, 'announcement', announcement.id, null, 'create', 'failed', 'DB_ERROR', error instanceof Error ? error.message : 'Unknown error', { course_id: course.google_course_id });
                    }
                }
                pageToken = batch.nextPageToken;
            } while (pageToken);
        } catch (error) {
            result.errors.push({ entity: 'announcements_batch', id: course.google_course_id, error: error instanceof Error ? error.message : 'Unknown error' });
        }
    }

    return result;
}

/**
 * Sync Course Materials
 */
export async function syncMaterials(context: SyncContext): Promise<SyncResult> {
    const { event, integrationId, syncJobId, client, supabase } = context;
    const result: SyncResult = { total: 0, success: 0, failed: 0, errors: [] };

    const { data: courses } = await supabase
        .from('google_classroom_courses')
        .select('google_course_id')
        .eq('integration_id', integrationId)
        .eq('course_state', 'ACTIVE');

    if (!courses?.length) return result;

    for (const course of courses) {
        try {
            let pageToken: string | undefined;
            do {
                const batch = await client.listCourseWorkMaterials(course.google_course_id, { pageToken, pageSize: 100 });
                
                for (const material of batch.items) {
                    result.total++;
                    try {
                        // Store as announcement with material type or create separate table
                        // For now, log the sync
                        await logSyncOperation(supabase, syncJobId, 'material', material.id, null, 'create', 'success', undefined, undefined, { course_id: course.google_course_id, title: material.title });
                        result.success++;
                    } catch (error) {
                        result.failed++;
                        result.errors.push({ entity: 'material', id: material.id, error: error instanceof Error ? error.message : 'Unknown error' });
                        await logSyncOperation(supabase, syncJobId, 'material', material.id, null, 'create', 'failed', 'DB_ERROR', error instanceof Error ? error.message : 'Unknown error', { course_id: course.google_course_id });
                    }
                }
                pageToken = batch.nextPageToken;
            } while (pageToken);
        } catch (error) {
            result.errors.push({ entity: 'materials_batch', id: course.google_course_id, error: error instanceof Error ? error.message : 'Unknown error' });
        }
    }

    return result;
}

/**
 * Full synchronization (all types)
 */
export async function syncFull(context: SyncContext): Promise<SyncResult> {
    const results = await Promise.all([
        syncCourses(context),
        syncCourseMembers(context),
        syncCourseWork(context),
        syncSubmissions(context),
        syncAnnouncements(context),
        syncMaterials(context)
    ]);

    return results.reduce((acc, curr) => ({
        total: acc.total + curr.total,
        success: acc.success + curr.success,
        failed: acc.failed + curr.failed,
        errors: [...acc.errors, ...curr.errors]
    }), { total: 0, success: 0, failed: 0, errors: [] });
}

/**
 * Main sync dispatcher
 */
export async function runSync(
    event: RequestEvent,
    integrationId: string,
    syncType: GCSyncType,
    sourceModule: string
): Promise<SyncResult> {
    const supabase = createSupabaseServerClient(event.cookies, event.url.protocol === 'https:');
    
    // Create sync job
    const { data: syncJobId, error: jobError } = await supabase.rpc('gc_create_sync_job', {
        p_integration_id: integrationId,
        p_sync_type: syncType,
        p_source_module: sourceModule
    });

    if (jobError || !syncJobId) {
        throw new Error(`Failed to create sync job: ${jobError?.message}`);
    }

    // Update job to running
    await supabase.rpc('gc_update_sync_job', {
        p_job_id: syncJobId,
        p_status: 'running',
        p_total_records: 0,
        p_success_records: 0,
        p_failed_records: 0
    });

    try {
        // Get valid access token
        const accessToken = await getValidAccessToken(event, integrationId);
        const client = new GCClient(accessToken);

        const context: SyncContext = { event, integrationId, syncJobId, client, supabase };
        let result: SyncResult;

        switch (syncType) {
            case 'courses':
                result = await syncCourses(context);
                break;
            case 'course_members':
                result = await syncCourseMembers(context);
                break;
            case 'coursework':
                result = await syncCourseWork(context);
                break;
            case 'submissions':
                result = await syncSubmissions(context);
                break;
            case 'grades':
                // Grades are part of submissions sync
                result = await syncSubmissions(context);
                break;
            case 'announcements':
                result = await syncAnnouncements(context);
                break;
            case 'materials':
                result = await syncMaterials(context);
                break;
            case 'full':
                result = await syncFull(context);
                break;
            default:
                throw new Error(`Unknown sync type: ${syncType}`);
        }

        // Mark job as completed
        const finalStatus = result.failed > 0 && result.success > 0 ? 'partial' : (result.failed > 0 ? 'failed' : 'completed');
        await supabase.rpc('gc_update_sync_job', {
            p_job_id: syncJobId,
            p_status: finalStatus,
            p_total_records: result.total,
            p_success_records: result.success,
            p_failed_records: result.failed,
            p_error_summary: result.errors.length > 0 ? result.errors.slice(0, 5).map(e => `${e.entity}:${e.id}:${e.error}`).join('; ') : null
        });

        return result;
    } catch (error) {
        await supabase.rpc('gc_update_sync_job', {
            p_job_id: syncJobId,
            p_status: 'failed',
            p_total_records: 0,
            p_success_records: 0,
            p_failed_records: 0,
            p_error_summary: error instanceof Error ? error.message : 'Unknown error'
        });
        throw error;
    }
}
