-- Phase 10 additive: align warning schema with the functional specification.
-- All changes are additive (new columns + constraints); nothing is dropped or
-- rewritten so existing issued warnings and their history are preserved.

-- ---------------------------------------------------------------------------
-- 1. warnings: explicit deadline columns (legacy respond_by kept for compatibility)
-- ---------------------------------------------------------------------------

alter table public.warnings
  add column if not exists response_deadline timestamptz,
  add column if not exists action_deadline timestamptz;

-- ---------------------------------------------------------------------------
-- 2. warning_recipients: delivery tracking fields
-- ---------------------------------------------------------------------------

alter table public.warning_recipients
  add column if not exists delivery_status text
    check (delivery_status is null or delivery_status in ('pending', 'delivered', 'failed', 'bounced')),
  add column if not exists delivered_at timestamptz;

-- ---------------------------------------------------------------------------
-- 2b. warning_categories: recipient type (student / faculty / both)
-- ---------------------------------------------------------------------------

alter table public.warning_categories
  add column if not exists recipient_type text
    check (recipient_type is null or recipient_type in ('student', 'faculty', 'both'));

create index if not exists warning_categories_recipient_idx on public.warning_categories(university_id, recipient_type, is_active, sort_order);

-- ---------------------------------------------------------------------------
-- 3. warning_replies: reply type
-- ---------------------------------------------------------------------------

alter table public.warning_replies
  add column if not exists reply_type text
    check (reply_type is null or reply_type in ('explanation', 'compliance_confirmation', 'appeal', 'additional_information', 'other'));

-- ---------------------------------------------------------------------------
-- 4. warning_events: old/new status for status transitions
-- ---------------------------------------------------------------------------

alter table public.warning_events
  add column if not exists old_status text,
  add column if not exists new_status text;

-- ---------------------------------------------------------------------------
-- 5. warning_escalations: escalated target user
-- ---------------------------------------------------------------------------

alter table public.warning_escalations
  add column if not exists escalated_to uuid references public.profiles(id) on delete set null;

create index if not exists warning_escalations_escalated_to_idx
  on public.warning_escalations(escalated_to);

-- ---------------------------------------------------------------------------
-- 6. Backfill deadlines from legacy respond_by column
-- ---------------------------------------------------------------------------

update public.warnings
set response_deadline = coalesce(response_deadline, respond_by)
where response_deadline is null and respond_by is not null;

-- ---------------------------------------------------------------------------
-- 7. Touch triggers for the extended tables
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
  tables text[] := array[
    'warnings', 'warning_recipients', 'warning_replies',
    'warning_reply_documents', 'warning_events', 'warning_escalations'
  ];
begin
  foreach t in array tables loop
    execute format('drop trigger if exists %I on public.%I;', t || '_touch', t);
    execute format(
      'create trigger %I before update on public.%I for each row execute function public.touch_updated_at();',
      t || '_touch', t);
  end loop;
end $$;
