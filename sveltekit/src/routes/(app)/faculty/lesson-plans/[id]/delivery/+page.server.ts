import { lessonPlanContext, loadTodaysScheduledDeliveries, loadTeachingMethods, loadTeachingAids } from '#lib/server/lesson-plans';
import { error } from '@sveltejs/kit';

export const load = async (event) => {
  const ctx = await lessonPlanContext(event, ['faculty']);
  if (!ctx.facultyId) throw error(403, 'Faculty profile not found');

  const deliveries = await loadTodaysScheduledDeliveries(ctx);
  const [teachingMethods, teachingAids] = await Promise.all([
    loadTeachingMethods(ctx),
    loadTeachingAids(ctx),
  ]);

  return {
    deliveries,
    teachingMethods,
    teachingAids,
    today: new Date().toISOString().split('T')[0],
    facultyId: ctx.facultyId,
  };
};

export const actions = {
  createDelivery: async (event) => {
    const { createDeliveryRecordAction } = await import('#lib/server/lesson-plans');
    return createDeliveryRecordAction(event);
  },
};