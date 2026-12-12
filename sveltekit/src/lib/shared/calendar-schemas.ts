import { z } from 'zod';

export const dateOnly = z
	.string()
	.regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format');

export const timeOnly = z
	.string()
	.regex(/^\d{2}:\d{2}(:\d{2})?$/, 'Use HH:MM time format');

export const uuidLike = z.string().uuid();

export const calendarEventSchema = z
	.object({
		university_id: uuidLike,
		college_id: z.string().optional(),
		college_ids: z.array(uuidLike).default([]),
		department_id: z.string().optional(),
		programme_id: z.string().optional(),
		branch_id: z.string().optional(),
		academic_year_id: uuidLike,
		semester_id: z.string().optional(),
		division_id: z.string().optional(),
		category_id: uuidLike,
		event_title: z.string().trim().min(1).max(200),
		event_description: z.string().max(5000).optional(),
		event_location: z.string().max(300).optional(),
		start_date: dateOnly,
		end_date: dateOnly,
		start_time: timeOnly.optional(),
		end_time: timeOnly.optional(),
		is_all_day: z.boolean().default(false),
		timezone: z.string().max(60).default('Asia/Kolkata'),
		is_recurring: z.boolean().default(false),
		recurrence_rule: z
			.object({
				freq: z.enum(['daily', 'weekly', 'monthly', 'yearly', 'custom']).default('weekly'),
				interval: z.number().int().min(1).max(99).default(1),
				until: dateOnly.optional(),
				count: z.number().int().min(1).max(5000).optional(),
				byday: z.array(z.number().int().min(0).max(6)).max(7).default([])
			})
			.optional(),
		recurrence_end_date: dateOnly.optional(),
		event_priority: z.string().max(30).default('normal'),
		visibility: z
			.enum(['university', 'college', 'department', 'staff', 'students', 'public', 'personal'])
			.default('college'),
		recipient_user_ids: z.array(uuidLike).max(500).default([]),
		recipient_roles: z.array(z.string().max(40)).max(10).default([])
	})
	.refine((v) => v.end_date >= v.start_date, { message: 'End date must be on or after start date', path: ['end_date'] })
	.refine((v) => !v.start_time || !v.end_time || v.end_date > v.start_date || v.end_time > v.start_time, {
		message: 'End time must be after start time for single-day events',
		path: ['end_time']
	})
	.refine((v) => !v.is_recurring || v.recurrence_end_date || v.recurrence_rule?.count || v.recurrence_rule?.until, {
		message: 'Recurring events need a repeat-until date or occurrence count',
		path: ['recurrence_end_date']
	});

export type CalendarEventInput = z.infer<typeof calendarEventSchema>;

export const calendarHolidaySchema = z
	.object({
		university_id: uuidLike,
		college_id: z.string().optional(),
		department_id: z.string().optional(),
		holiday_name: z.string().trim().min(1).max(160),
		holiday_type: z
			.enum(['university', 'college', 'government', 'public', 'festival', 'optional', 'vacation', 'special_working_day', 'other'])
			.default('public'),
		start_date: dateOnly,
		end_date: dateOnly,
		description: z.string().max(1000).optional(),
		is_optional: z.boolean().default(false),
		is_working_day_override: z.boolean().default(false),
		is_published: z.boolean().default(true)
	})
	.refine((v) => v.end_date >= v.start_date, { message: 'End date must be on or after start date', path: ['end_date'] });

export const calendarWorkingDaySchema = z.object({
	university_id: uuidLike,
	college_id: z.string().optional(),
	academic_year_id: z.string().optional(),
	day_of_week: z.number().int().min(0).max(6),
	is_working_day: z.boolean().default(true),
	working_hours_start: timeOnly.optional(),
	working_hours_end: timeOnly.optional(),
	effective_from: dateOnly.optional(),
	effective_to: dateOnly.optional()
});

export const calendarCategorySchema = z.object({
	university_id: uuidLike,
	college_id: z.string().optional(),
	category_name: z.string().trim().min(1).max(120),
	category_code: z
		.string()
		.trim()
		.regex(/^[A-Za-z][A-Za-z0-9_]*$/, 'Code must start with a letter and contain letters, digits or underscores')
		.max(60),
	description: z.string().max(500).optional(),
	category_type: z.enum(['academic', 'administrative', 'general']).default('academic'),
	color_code: z
		.string()
		.regex(/^#[0-9A-Fa-f]{6}$/, 'Use a hex colour like #2563eb')
		.default('#2563eb'),
	icon: z.string().max(40).optional(),
	is_active: z.boolean().default(true)
});

export const calendarReminderRuleSchema = z.object({
	university_id: uuidLike,
	college_id: z.string().optional(),
	category_id: z.string().optional(),
	reminder_name: z.string().trim().min(1).max(160),
	trigger_type: z.enum([
		'on_create',
		'days_before',
		'hours_before',
		'on_day',
		'specified_time',
		'after_deadline',
		'overdue_repeat'
	]),
	days_before: z.number().int().min(0).max(3660).optional(),
	hours_before: z.number().int().min(0).max(8760).optional(),
	reminder_channel: z.enum(['in_app', 'email', 'sms', 'push']).default('in_app'),
	target_roles: z.array(z.string().max(40)).max(10).default([]),
	is_active: z.boolean().default(true)
});

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
