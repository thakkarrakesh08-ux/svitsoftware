import type { PageServerLoad, Actions, RequestEvent } from './$types';
import {
	calendarContext, loadMyReminders, groupReminders, loadReminderRules, loadCalendarOptions, loadCalendarSettings, handleCalendarAction
} from '#lib/server/academic-calendar';
export const load: PageServerLoad = async (event) => {
	const ctx = await calendarContext(event, ['university_admin']);
	const [reminders, rules, options, settings] = await Promise.all([
		loadMyReminders(ctx), loadReminderRules(ctx), loadCalendarOptions(ctx), loadCalendarSettings(ctx)
	]);
	return {
		groups: groupReminders(reminders),
		rules,
		options,
		settings,
		showRules: false,
		personalEnabled: settings.personal_reminders_enabled !== false,
		userId: ctx.user.id,
		role: ctx.role,
		basePath: ctx.basePath,
		successMessage: event.url.searchParams.get('success') ?? ''
	};
};
async function act(event: RequestEvent, name: string) {
	const ctx = await calendarContext(event, ['university_admin']);
	return handleCalendarAction(ctx, name, await event.request.formData());
}
export const actions: Actions = {
	reminderAct: (e) => act(e, 'reminderAct'),
	personalReminder: (e) => act(e, 'personalReminder'),
	upsertRule: (e) => act(e, 'upsertRule'),
	scheduleSource: (e) => act(e, 'scheduleSource')
};
