// Google Classroom Integration - Types and Schema Tests
import { describe, it, expect } from 'vitest';
import {
	GCConnectionScope,
	GCConnectionStatus,
	GCMemberType,
	GCMappingStatus,
	GCSyncType,
	GCSyncStatus,
	GCCourseState,
	GCCourseWorkType,
	GCCourseWorkState,
	GCSubmissionState,
	GCAnnouncementState,
	gcConnectSchema,
	gcCallbackSchema,
	gcDisconnectSchema,
	gcCreateMappingSchema,
	gcApproveMappingSchema,
	gcSyncJobSchema,
	gcUpdateSyncJobSchema,
	gcLogSyncSchema,
	gcSettingsSchema,
	gcGradeSyncSchema,
	gcAssignmentSyncSchema,
	isGCTokenExpired,
	gcCourseStateToString,
	gcSubmissionStateToString,
	gcCourseWorkTypeToString,
	gcSyncStatusToString,
	gcMappingStatusToString,
	gcConnectionStatusToString,
	GC_REQUIRED_SCOPES,
	GC_WRITE_SCOPES,
	GC_API_BASE,
	GC_TOKEN_URL,
	GC_AUTH_URL,
	GC_QUOTA_LIMITS,
	GC_MAX_PAGE_SIZE,
	GC_DEFAULT_PAGE_SIZE,
	GC_SYNC_BATCH_SIZE,
	GC_MAX_RETRIES
} from '../google-classroom';

describe('GC Types - Enums', () => {
	it('should validate connection scopes', () => {
		expect(GCConnectionScope.parse('university')).toBe('university');
		expect(GCConnectionScope.parse('college')).toBe('college');
		expect(GCConnectionScope.parse('faculty')).toBe('faculty');
		expect(() => GCConnectionScope.parse('invalid')).toThrow();
	});

	it('should validate connection statuses', () => {
		expect(GCConnectionStatus.parse('connected')).toBe('connected');
		expect(GCConnectionStatus.parse('disconnected')).toBe('disconnected');
		expect(GCConnectionStatus.parse('revoked')).toBe('revoked');
		expect(GCConnectionStatus.parse('error')).toBe('error');
	});

	it('should validate member types', () => {
		expect(GCMemberType.parse('teacher')).toBe('teacher');
		expect(GCMemberType.parse('student')).toBe('student');
		expect(GCMemberType.parse('owner')).toBe('owner');
	});

	it('should validate mapping statuses', () => {
		expect(GCMappingStatus.parse('pending')).toBe('pending');
		expect(GCMappingStatus.parse('approved')).toBe('approved');
		expect(GCMappingStatus.parse('rejected')).toBe('rejected');
		expect(GCMappingStatus.parse('archived')).toBe('archived');
	});

	it('should validate sync types', () => {
		expect(GCSyncType.parse('courses')).toBe('courses');
		expect(GCSyncType.parse('course_members')).toBe('course_members');
		expect(GCSyncType.parse('coursework')).toBe('coursework');
		expect(GCSyncType.parse('submissions')).toBe('submissions');
		expect(GCSyncType.parse('grades')).toBe('grades');
		expect(GCSyncType.parse('announcements')).toBe('announcements');
		expect(GCSyncType.parse('materials')).toBe('materials');
		expect(GCSyncType.parse('full')).toBe('full');
	});

	it('should validate sync statuses', () => {
		expect(GCSyncStatus.parse('pending')).toBe('pending');
		expect(GCSyncStatus.parse('running')).toBe('running');
		expect(GCSyncStatus.parse('completed')).toBe('completed');
		expect(GCSyncStatus.parse('failed')).toBe('failed');
		expect(GCSyncStatus.parse('partial')).toBe('partial');
	});

	it('should validate course states', () => {
		expect(GCCourseState.parse('ACTIVE')).toBe('ACTIVE');
		expect(GCCourseState.parse('ARCHIVED')).toBe('ARCHIVED');
		expect(GCCourseState.parse('PROVISIONED')).toBe('PROVISIONED');
		expect(GCCourseState.parse('DECLINED')).toBe('DECLINED');
	});

	it('should validate course work types', () => {
		expect(GCCourseWorkType.parse('ASSIGNMENT')).toBe('ASSIGNMENT');
		expect(GCCourseWorkType.parse('SHORT_ANSWER_QUESTION')).toBe('SHORT_ANSWER_QUESTION');
		expect(GCCourseWorkType.parse('MULTIPLE_CHOICE_QUESTION')).toBe('MULTIPLE_CHOICE_QUESTION');
		expect(GCCourseWorkType.parse('MATERIAL')).toBe('MATERIAL');
	});

	it('should validate course work states', () => {
		expect(GCCourseWorkState.parse('PUBLISHED')).toBe('PUBLISHED');
		expect(GCCourseWorkState.parse('DRAFT')).toBe('DRAFT');
		expect(GCCourseWorkState.parse('DELETED')).toBe('DELETED');
	});

	it('should validate submission states', () => {
		expect(GCSubmissionState.parse('NEW')).toBe('NEW');
		expect(GCSubmissionState.parse('CREATED')).toBe('CREATED');
		expect(GCSubmissionState.parse('TURNED_IN')).toBe('TURNED_IN');
		expect(GCSubmissionState.parse('RETURNED')).toBe('RETURNED');
		expect(GCSubmissionState.parse('RECLAIMED_BY_STUDENT')).toBe('RECLAIMED_BY_STUDENT');
	});

	it('should validate announcement states', () => {
		expect(GCAnnouncementState.parse('PUBLISHED')).toBe('PUBLISHED');
		expect(GCAnnouncementState.parse('DRAFT')).toBe('DRAFT');
		expect(GCAnnouncementState.parse('DELETED')).toBe('DELETED');
	});
});

describe('GC Schemas - Request Validation', () => {
	it('should validate connect schema', () => {
		const valid = { connection_scope: 'faculty' };
		expect(gcConnectSchema.parse(valid)).toEqual(valid);

		const withCollege = { connection_scope: 'college', college_id: '123e4567-e89b-12d3-a456-426614174000' };
		expect(gcConnectSchema.parse(withCollege)).toEqual(withCollege);

		expect(() => gcConnectSchema.parse({ connection_scope: 'invalid' })).toThrow();
		expect(() => gcConnectSchema.parse({})).toThrow();
	});

	it('should validate callback schema', () => {
		const valid = { code: 'auth-code-123', state: 'state-123' };
		expect(gcCallbackSchema.parse(valid)).toEqual(valid);

		// When error is present, code and state can be empty
		const withError = { code: ' ', state: ' ', error: 'access_denied', error_description: 'User denied' };
		expect(gcCallbackSchema.parse(withError)).toEqual(withError);

		expect(() => gcCallbackSchema.parse({})).toThrow();
	});

	it('should validate disconnect schema', () => {
		const valid = { integration_id: '123e4567-e89b-12d3-a456-426614174000' };
		expect(gcDisconnectSchema.parse(valid)).toEqual(valid);

		expect(() => gcDisconnectSchema.parse({ integration_id: 'invalid' })).toThrow();
	});

	it('should validate create mapping schema', () => {
		const valid = {
			google_course_id: 'course-123',
			integration_id: '123e4567-e89b-12d3-a456-426614174000',
			department_id: '123e4567-e89b-12d3-a456-426614174000',
			subject_id: '123e4567-e89b-12d3-a456-426614174000'
		};
		// Schema adds default mapping_status
		const expected = { ...valid, mapping_status: 'pending' };
		expect(gcCreateMappingSchema.parse(valid)).toEqual(expected);

		const withOptional = {
			...valid,
			branch_id: '123e4567-e89b-12d3-a456-426614174000',
			academic_year_id: '123e4567-e89b-12d3-a456-426614174000',
			semester_id: '123e4567-e89b-12d3-a456-426614174000',
			division_id: '123e4567-e89b-12d3-a456-426614174000',
			faculty_id: '123e4567-e89b-12d3-a456-426614174000',
			mapping_status: 'approved'
		};
		expect(gcCreateMappingSchema.parse(withOptional)).toEqual(withOptional);

		expect(() => gcCreateMappingSchema.parse({})).toThrow();
	});

	it('should validate approve mapping schema', () => {
		const valid = { mapping_id: '123e4567-e89b-12d3-a456-426614174000', approve: true };
		expect(gcApproveMappingSchema.parse(valid)).toEqual(valid);

		expect(() => gcApproveMappingSchema.parse({})).toThrow();
	});

	it('should validate sync job schema', () => {
		const valid = {
			integration_id: '123e4567-e89b-12d3-a456-426614174000',
			sync_type: 'courses',
			source_module: 'dashboard'
		};
		expect(gcSyncJobSchema.parse(valid)).toEqual(valid);

		expect(() => gcSyncJobSchema.parse({ sync_type: 'invalid' })).toThrow();
	});

	it('should validate update sync job schema', () => {
		const valid = {
			job_id: '123e4567-e89b-12d3-a456-426614174000',
			status: 'completed',
			total_records: 100,
			success_records: 95,
			failed_records: 5,
			error_summary: 'Some errors'
		};
		expect(gcUpdateSyncJobSchema.parse(valid)).toEqual(valid);

		const minimal = { job_id: '123e4567-e89b-12d3-a456-426614174000', status: 'running' };
		expect(gcUpdateSyncJobSchema.parse(minimal)).toEqual({
			job_id: '123e4567-e89b-12d3-a456-426614174000',
			status: 'running',
			total_records: 0,
			success_records: 0,
			failed_records: 0,
			error_summary: undefined
		});
	});

	it('should validate log sync schema', () => {
		const valid = {
			sync_job_id: '123e4567-e89b-12d3-a456-426614174000',
			entity_type: 'course',
			external_record_id: 'course-123',
			action: 'create',
			status: 'success'
		};
		expect(gcLogSyncSchema.parse(valid)).toEqual({
			...valid,
			erp_record_id: undefined,
			error_code: undefined,
			error_message: undefined,
			metadata: {}
		});
	});

	it('should validate settings schema', () => {
		const valid = {
			university_id: '123e4567-e89b-12d3-a456-426614174000',
			setting_key: 'enabled',
			setting_value: { enabled: true }
		};
		expect(gcSettingsSchema.parse(valid)).toEqual({ ...valid, college_id: undefined, is_active: true });

		const withCollege = { ...valid, college_id: '123e4567-e89b-12d3-a456-426614174000', is_active: false };
		expect(gcSettingsSchema.parse(withCollege)).toEqual(withCollege);

		expect(() => gcSettingsSchema.parse({})).toThrow();
	});

	it('should validate grade sync schema', () => {
		const valid = { submission_id: '123e4567-e89b-12d3-a456-426614174000', assigned_grade: 85, max_points: 100 };
		expect(gcGradeSyncSchema.parse(valid)).toEqual(valid);

		const minimal = { submission_id: '123e4567-e89b-12d3-a456-426614174000', assigned_grade: 90 };
		expect(gcGradeSyncSchema.parse(minimal)).toEqual(minimal);

		expect(() => gcGradeSyncSchema.parse({ assigned_grade: -1 })).toThrow();
	});

	it('should validate assignment sync schema', () => {
		const valid = {
			google_course_id: 'course-123',
			integration_id: '123e4567-e89b-12d3-a456-426614174000',
			google_coursework_id: 'work-123',
			title: 'Test Assignment',
			work_type: 'ASSIGNMENT',
			state: 'PUBLISHED',
			creator_user_id: 'user-123'
		};
		expect(gcAssignmentSyncSchema.parse(valid)).toEqual(valid);
	});
});

describe('GC Utility Functions', () => {
	it('should check token expiration', () => {
		const future = new Date(Date.now() + 3600000).toISOString(); // 1 hour
		const past = new Date(Date.now() - 3600000).toISOString(); // 1 hour ago
		const nearFuture = new Date(Date.now() + 10000).toISOString(); // 10 seconds

		expect(isGCTokenExpired(future)).toBe(false);
		expect(isGCTokenExpired(past)).toBe(true);
		expect(isGCTokenExpired(nearFuture)).toBe(true); // 5 min buffer
	});

	it('should convert course state to string', () => {
		expect(gcCourseStateToString('ACTIVE')).toBe('Active');
		expect(gcCourseStateToString('ARCHIVED')).toBe('Archived');
		expect(gcCourseStateToString('PROVISIONED')).toBe('Provisioned');
		expect(gcCourseStateToString('DECLINED')).toBe('Declined');
		expect(gcCourseStateToString('UNKNOWN' as any)).toBe('UNKNOWN');
	});

	it('should convert submission state to string', () => {
		expect(gcSubmissionStateToString('NEW')).toBe('New');
		expect(gcSubmissionStateToString('CREATED')).toBe('Created');
		expect(gcSubmissionStateToString('TURNED_IN')).toBe('Turned In');
		expect(gcSubmissionStateToString('RETURNED')).toBe('Returned');
		expect(gcSubmissionStateToString('RECLAIMED_BY_STUDENT')).toBe('Reclaimed by Student');
	});

	it('should convert course work type to string', () => {
		expect(gcCourseWorkTypeToString('ASSIGNMENT')).toBe('Assignment');
		expect(gcCourseWorkTypeToString('SHORT_ANSWER_QUESTION')).toBe('Short Answer Question');
		expect(gcCourseWorkTypeToString('MULTIPLE_CHOICE_QUESTION')).toBe('Multiple Choice Question');
		expect(gcCourseWorkTypeToString('MATERIAL')).toBe('Material');
	});

	it('should convert sync status to string', () => {
		expect(gcSyncStatusToString('pending')).toBe('Pending');
		expect(gcSyncStatusToString('running')).toBe('Running');
		expect(gcSyncStatusToString('completed')).toBe('Completed');
		expect(gcSyncStatusToString('failed')).toBe('Failed');
		expect(gcSyncStatusToString('partial')).toBe('Partial');
	});

	it('should convert mapping status to string', () => {
		expect(gcMappingStatusToString('pending')).toBe('Pending Approval');
		expect(gcMappingStatusToString('approved')).toBe('Approved');
		expect(gcMappingStatusToString('rejected')).toBe('Rejected');
		expect(gcMappingStatusToString('archived')).toBe('Archived');
	});

	it('should convert connection status to string', () => {
		expect(gcConnectionStatusToString('connected')).toBe('Connected');
		expect(gcConnectionStatusToString('disconnected')).toBe('Disconnected');
		expect(gcConnectionStatusToString('revoked')).toBe('Revoked');
		expect(gcConnectionStatusToString('error')).toBe('Error');
	});
});

describe('GC Constants', () => {
	it('should have required scopes defined', () => {
		expect(GC_REQUIRED_SCOPES).toContain('https://www.googleapis.com/auth/classroom.courses.readonly');
		expect(GC_REQUIRED_SCOPES).toContain('https://www.googleapis.com/auth/classroom.rosters.readonly');
		expect(GC_REQUIRED_SCOPES.length).toBe(6);
	});

	it('should have write scopes defined', () => {
		expect(GC_WRITE_SCOPES).toContain('https://www.googleapis.com/auth/classroom.courses');
		expect(GC_WRITE_SCOPES.length).toBe(5);
	});

	it('should have API constants', () => {
		expect(GC_API_BASE).toBe('https://classroom.googleapis.com/v1');
		expect(GC_TOKEN_URL).toBe('https://oauth2.googleapis.com/token');
		expect(GC_AUTH_URL).toBe('https://accounts.google.com/o/oauth2/v2/auth');
	});

	it('should have quota limits', () => {
		expect(GC_QUOTA_LIMITS.requests_per_day).toBe(1000000);
		expect(GC_QUOTA_LIMITS.requests_per_100_seconds).toBe(5000);
	});

	it('should have sync constants', () => {
		expect(GC_MAX_PAGE_SIZE).toBe(500);
		expect(GC_DEFAULT_PAGE_SIZE).toBe(100);
		expect(GC_SYNC_BATCH_SIZE).toBe(100);
		expect(GC_MAX_RETRIES).toBe(3);
	});
});
