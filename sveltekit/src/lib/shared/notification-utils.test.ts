import { describe, it, expect } from 'vitest';
import {
	buildDedupeKey,
	canCommunicateRoles,
	canTransitionAnnouncement,
	escapeHtml,
	isInQuietHours,
	isMandatoryNotification,
	isValidEmail,
	isValidPushSubscription,
	normalizeMobile,
	parsePageParams,
	quietHoursEnd,
	renderTemplate,
	retryBackoffMinutes,
	shouldRetry,
	smsSegments,
	templateVariables,
	validateSmsMessage
} from './notification-utils';
import {
	announcementSchema,
	notificationPreferenceSchema,
	notificationTemplateSchema,
	targetSpecSchema
} from './notification-schemas';

describe('safe template rendering (en/gu, no code execution)', () => {
	it('renders English assignment template', () => {
		expect(
			renderTemplate('A new assignment has been assigned to you. Please check the deadline.', {})
		).toContain('assignment');
	});
	it('renders Gujarati attendance template verbatim', () => {
		const gu = 'તમારા ફાળવેલ વર્ગની હાજરી સબમિટ કરવામાં આવી છે.';
		expect(renderTemplate(gu, {})).toBe(gu);
	});
	it('substitutes variables and blanks unknown ones', () => {
		expect(renderTemplate('{{event_title}} on {{event_date}} ({{missing}})', {
			event_title: 'Internal Exam 1',
			event_date: '2026-12-20'
		})).toBe('Internal Exam 1 on 2026-12-20 ()');
	});
	it('does not evaluate expressions or SQL-looking values', () => {
		const out = renderTemplate('{{x}}', { x: "'; DROP TABLE notifications; -- {{y}} ${7*7}" });
		expect(out).toContain('DROP TABLE');
		expect(out).not.toBe('49');
	});
	it('escapes HTML values when requested', () => {
		expect(renderTemplate('<p>{{x}}</p>', { x: '<script>1</script>' }, { html: true })).toBe(
			'<p>&lt;script&gt;1&lt;/script&gt;</p>'
		);
		expect(escapeHtml(`a & "b" 'c'`)).toBe('a &amp; &quot;b&quot; &#39;c&#39;');
	});
	it('lists template variables', () => {
		expect(templateVariables('{{title}} {{title}} {{date}}')).toEqual(['date', 'title']);
	});
});

describe('quiet hours (timezone + midnight wrap)', () => {
	const tz = 'Asia/Kolkata';
	it('inside a same-day window', () => {
		const inside = new Date('2026-12-01T04:00:00Z'); // 09:30 IST
		expect(isInQuietHours(inside, tz, '09:00', '10:00')).toBe(true);
		const outside = new Date('2026-12-01T06:00:00Z'); // 11:30 IST
		expect(isInQuietHours(outside, tz, '09:00', '10:00')).toBe(false);
	});
	it('wraps past midnight', () => {
		expect(isInQuietHours(new Date('2026-12-01T19:00:00Z'), tz, '22:00', '06:00')).toBe(true); // 00:30 IST next day
		expect(isInQuietHours(new Date('2026-12-01T10:00:00Z'), tz, '22:00', '06:00')).toBe(false); // 15:30 IST
	});
	it('disabled or equal bounds never quiet', () => {
		const d = new Date('2026-12-01T04:00:00Z');
		expect(isInQuietHours(d, tz, null, null)).toBe(false);
		expect(isInQuietHours(d, tz, '09:00', '09:00')).toBe(false);
	});
	it('quietHoursEnd returns the next end instant', () => {
		const from = new Date('2026-12-01T04:00:00Z'); // 09:30 IST, window 22:00-06:00 not active; end next = 06:00 IST tomorrow
		const end = quietHoursEnd(from, tz, '06:00');
		expect(end.getTime()).toBeGreaterThan(from.getTime());
		expect(isInQuietHours(end, tz, '22:00', '06:00')).toBe(false);
	});
});

describe('retry policy', () => {
	it('backs off exponentially capped at 60 minutes', () => {
		expect(retryBackoffMinutes(1)).toBe(1);
		expect(retryBackoffMinutes(2)).toBe(2);
		expect(retryBackoffMinutes(3)).toBe(4);
		expect(retryBackoffMinutes(10)).toBe(60);
	});
	it('stops at max attempts and on non-retryable failures', () => {
		expect(shouldRetry(1, 3, true)).toBe(true);
		expect(shouldRetry(3, 3, true)).toBe(false);
		expect(shouldRetry(1, 3, false)).toBe(false);
	});
});

describe('mandatory notification rules', () => {
	it('critical priority and configured codes override opt-out', () => {
		expect(isMandatoryNotification({ priority: 'critical' })).toBe(true);
		expect(
			isMandatoryNotification({ eventCode: 'SECURITY_ALERT', mandatoryEventCodes: ['SECURITY_ALERT'] })
		).toBe(true);
		expect(
			isMandatoryNotification({ categoryCode: 'emergency', mandatoryCategoryCodes: ['EMERGENCY'] })
		).toBe(true);
		expect(isMandatoryNotification({ eventCode: 'ASSIGNMENT_DUE' })).toBe(false);
	});
});

describe('recipient communication matrix', () => {
	const ctx = { sameCollege: true, sameDepartment: true, studentsCanMessageStaff: false };
	it('allows hierarchy pairs and blocks lateral messaging', () => {
		expect(canCommunicateRoles('faculty', 'hod', ctx)).toBe(true);
		expect(canCommunicateRoles('hod', 'faculty', ctx)).toBe(true);
		expect(canCommunicateRoles('principal', 'hod', ctx)).toBe(true);
		expect(canCommunicateRoles('university_admin', 'student', ctx)).toBe(true);
		expect(canCommunicateRoles('faculty', 'faculty', ctx)).toBe(false);
		expect(canCommunicateRoles('student', 'student', ctx)).toBe(false);
	});
	it('requires same department for hod/faculty pairs', () => {
		expect(canCommunicateRoles('faculty', 'hod', { ...ctx, sameDepartment: false })).toBe(false);
	});
	it('blocks out-of-college pairs', () => {
		expect(canCommunicateRoles('principal', 'hod', { ...ctx, sameCollege: false })).toBe(false);
	});
	it('student-staff messaging only when enabled', () => {
		expect(canCommunicateRoles('student', 'faculty', ctx)).toBe(false);
		expect(
			canCommunicateRoles('student', 'faculty', { ...ctx, studentsCanMessageStaff: true })
		).toBe(true);
	});
});

describe('announcement workflow transitions', () => {
	it('follows draft -> pending -> approved -> published', () => {
		expect(canTransitionAnnouncement('draft', 'submit', true)).toBe(true);
		expect(canTransitionAnnouncement('pending_approval', 'approve', true)).toBe(true);
		expect(canTransitionAnnouncement('approved', 'publish', true)).toBe(true);
		expect(canTransitionAnnouncement('draft', 'publish', true)).toBe(false);
	});
	it('allows direct publish when no approval required and blocks cancel after publish', () => {
		expect(canTransitionAnnouncement('draft', 'publish', false)).toBe(true);
		expect(canTransitionAnnouncement('published', 'cancel', false)).toBe(false);
		expect(canTransitionAnnouncement('scheduled', 'publish', true)).toBe(true);
	});
});

describe('contact validation and SMS segmentation', () => {
	it('validates emails', () => {
		expect(isValidEmail('a@b.edu')).toBe(true);
		expect(isValidEmail('not-an-email')).toBe(false);
		expect(isValidEmail(null)).toBe(false);
	});
	it('normalizes mobiles to +91', () => {
		expect(normalizeMobile('98765 43210')).toBe('+919876543210');
		expect(normalizeMobile('+919876543210')).toBe('+919876543210');
		expect(normalizeMobile('123')).toBeNull();
	});
	it('segments GSM and unicode SMS', () => {
		expect(smsSegments('hello')).toBe(1);
		expect(smsSegments('x'.repeat(161))).toBe(2);
		expect(smsSegments('હલો')).toBe(1);
		expect(validateSmsMessage('x'.repeat(2000))).toBeTruthy();
		expect(validateSmsMessage('ok')).toBeNull();
	});
});

describe('dedupe keys, pagination, push subscriptions', () => {
	it('builds stable dedupe keys', () => {
		expect(buildDedupeKey(['assignment', '42', 'user-1'])).toBe(buildDedupeKey(['assignment', '42', 'user-1']));
		expect(buildDedupeKey(['a:b', 'c'])).toBe('a%3Ab:c');
	});
	it('parses page params defensively', () => {
		expect(parsePageParams(new URL('http://x/?page=3&limit=10'))).toEqual({ page: 3, limit: 10, offset: 20 });
		expect(parsePageParams(new URL('http://x/?page=-2&limit=9999'))).toEqual({ page: 1, limit: 100, offset: 0 });
	});
	it('validates push subscription shape', () => {
		expect(
			isValidPushSubscription({
				endpoint: 'https://push.example.com/abc',
				keys: { p256dh: 'x'.repeat(40), auth: 'y'.repeat(20) }
			})
		).toBe(true);
		expect(isValidPushSubscription({ endpoint: 'http://insecure.example.com', keys: { p256dh: 'x'.repeat(40), auth: 'y'.repeat(20) } })).toBe(false);
		expect(isValidPushSubscription({ endpoint: 'https://push.example.com', keys: { p256dh: 'short', auth: 'y' } })).toBe(false);
		expect(isValidPushSubscription(null)).toBe(false);
	});
});

describe('zod schemas', () => {
	it('announcement requires title/body and valid target spec', () => {
		const ok = announcementSchema.safeParse({
			university_id: '11111111-1111-4111-8111-111111111111',
			title: 'Notice',
			body: 'Body',
			target_spec: { roles: ['faculty'] }
		});
		expect(ok.success).toBe(true);
		expect(
			announcementSchema.safeParse({
				university_id: '11111111-1111-4111-8111-111111111111',
				title: '',
				body: '',
				target_spec: {}
			}).success
		).toBe(false);
	});
	it('target spec rejects unknown roles and non-uuid ids', () => {
		expect(targetSpecSchema.safeParse({ roles: ['superuser'] }).success).toBe(false);
		expect(targetSpecSchema.safeParse({ user_ids: ['nope'] }).success).toBe(false);
		expect(targetSpecSchema.safeParse({ department_ids: [], roles: ['hod'] }).success).toBe(true);
	});
	it('template codes are UPPER_SNAKE and preferences need quiet bounds consistency', () => {
		expect(
			notificationTemplateSchema.safeParse({
				template_name: 'T',
				template_code: 'lower',
				event_code: 'X',
				message_template: 'Hi'
			}).success
		).toBe(false);
		expect(
			notificationPreferenceSchema.safeParse({
				in_app_enabled: true,
				email_enabled: true,
				sms_enabled: false,
				push_enabled: true,
				quiet_hours_enabled: true,
				quiet_hours_start: '22:00',
				quiet_hours_end: '06:00'
			}).success
		).toBe(true);
	});
});
