import { z } from 'zod';

export const uuidLike = z.string().uuid();
export const timeOnly = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, 'Use HH:MM time format');
export const codeLike = z
	.string()
	.trim()
	.regex(/^[A-Z][A-Z0-9_]*$/, 'Code must be UPPER_SNAKE_CASE')
	.max(60);
export const priorityLike = z.enum(['low', 'normal', 'high', 'critical']);

export const notificationCategorySchema = z.object({
	category_name: z.string().trim().min(1).max(120),
	category_code: codeLike,
	description: z.string().max(500).optional(),
	icon: z.string().max(60).optional(),
	color_code: z
		.string()
		.regex(/^#[0-9A-Fa-f]{6}$/, 'Use a #RRGGBB color')
		.default('#2563eb'),
	is_active: z.boolean().default(true)
});

export const notificationTemplateSchema = z.object({
	template_name: z.string().trim().min(1).max(160),
	template_code: codeLike,
	category_id: uuidLike.optional(),
	event_code: z.string().trim().min(1).max(80),
	channel: z.enum(['in_app', 'email', 'sms', 'push']).default('in_app'),
	language: z.string().trim().min(1).max(16).default('en'),
	subject_template: z.string().max(300).optional(),
	message_template: z.string().trim().min(1).max(4000),
	is_active: z.boolean().default(true)
});

export const notificationPreferenceSchema = z.object({
	category_id: uuidLike.nullable().optional(),
	in_app_enabled: z.boolean(),
	email_enabled: z.boolean(),
	sms_enabled: z.boolean(),
	push_enabled: z.boolean(),
	quiet_hours_enabled: z.boolean().default(false),
	quiet_hours_start: timeOnly.nullable().optional(),
	quiet_hours_end: timeOnly.nullable().optional(),
	timezone: z.string().trim().min(1).max(60).default('Asia/Kolkata'),
	language: z.string().trim().min(1).max(16).default('en')
});

export const targetSpecSchema = z.object({
	college_ids: z.array(uuidLike).max(200).default([]),
	department_ids: z.array(uuidLike).max(500).default([]),
	branch_ids: z.array(uuidLike).max(500).default([]),
	semester_ids: z.array(uuidLike).max(500).default([]),
	division_ids: z.array(uuidLike).max(500).default([]),
	roles: z.array(z.enum(['university_admin', 'principal', 'hod', 'faculty', 'student'])).max(5).default([]),
	user_ids: z.array(uuidLike).max(5000).default([])
});
export type TargetSpec = z.infer<typeof targetSpecSchema>;

export const announcementSchema = z.object({
	university_id: uuidLike,
	college_id: uuidLike.nullable().optional(),
	department_id: uuidLike.nullable().optional(),
	title: z.string().trim().min(1).max(200),
	body: z.string().trim().min(1).max(8000),
	category_id: uuidLike.nullable().optional(),
	priority: priorityLike.default('normal'),
	visibility: z.enum(['university', 'college', 'department', 'staff', 'students', 'custom']).default('college'),
	target_spec: targetSpecSchema,
	publish_at: z.string().datetime({ offset: true }).nullable().optional(),
	expires_at: z.string().datetime({ offset: true }).nullable().optional(),
	requires_acknowledgement: z.boolean().default(false),
	action: z.enum(['draft', 'submit', 'publish', 'schedule']).default('draft')
});

export const conversationCreateSchema = z.object({
	university_id: uuidLike,
	title: z.string().trim().max(160).optional(),
	type: z.enum(['direct', 'group']).default('direct'),
	user_ids: z.array(uuidLike).min(1).max(200)
});

export const messageSendSchema = z.object({
	body: z.string().trim().min(1).max(4000),
	parent_message_id: uuidLike.nullable().optional()
});

export const pushSubscriptionSchema = z.object({
	endpoint: z.string().url().max(2000),
	keys: z.object({
		p256dh: z.string().min(20).max(500),
		auth: z.string().min(8).max(500)
	}),
	user_agent: z.string().max(500).optional()
});

export const notificationSettingsSchema = z.object({
	setting_key: z.string().trim().min(1).max(80),
	setting_value: z.unknown(),
	is_active: z.boolean().default(true)
});
