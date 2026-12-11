do $$
begin
  if not exists (select 1 from pg_type where typname = 'lesson_plan_status') then
    create type public.lesson_plan_status as enum (
      'draft', 'submitted', 'approved', 'rejected', 'completed'
    );
  end if;
end
$$;

create table if not exists public.lesson_plans (
  id uuid primary key default gen_random_uuid(),
  faculty_id uuid not null references public.faculty(profile_id),
  timetable_id uuid not null references public.timetables(id),
  lesson_date date not null,
  topic text not null check (length(trim(topic)) between 1 and 200),
  description text not null default '',
  teaching_methodology text not null default '',
  learning_outcomes text not null default '',
  status public.lesson_plan_status not null default 'draft',
  rejection_reason text,
  submitted_at timestamptz,
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (timetable_id, lesson_date)
);

create index if not exists lesson_plans_faculty_status_idx
  on public.lesson_plans(faculty_id, status, lesson_date desc);

create table if not exists public.lesson_plan_audit_logs (
  id uuid primary key default gen_random_uuid(),
  lesson_plan_id uuid not null references public.lesson_plans(id),
  actor_id uuid not null references public.profiles(id),
  from_status public.lesson_plan_status not null,
  to_status public.lesson_plan_status not null,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists lesson_plan_audit_plan_created_idx
  on public.lesson_plan_audit_logs(lesson_plan_id, created_at desc);

create or replace function public.touch_lesson_plan_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end
$$;

drop trigger if exists lesson_plans_updated_at on public.lesson_plans;
create trigger lesson_plans_updated_at
  before update on public.lesson_plans
  for each row execute function public.touch_lesson_plan_updated_at();

create or replace function public.submit_lesson_plan(p_lesson_plan_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  plan public.lesson_plans%rowtype;
begin
  select * into plan
  from public.lesson_plans
  where id = p_lesson_plan_id
  for update;
  if plan.id is null or plan.faculty_id <> (select auth.uid())
     or public.current_app_role() <> 'faculty' then
    raise exception 'Lesson plan not found or inaccessible' using errcode = '42501';
  end if;
  if plan.status not in ('draft', 'rejected') then
    raise exception 'Only draft or rejected lesson plans may be submitted' using errcode = '22023';
  end if;

  update public.lesson_plans
  set status = 'submitted',
      rejection_reason = null,
      submitted_at = now(),
      reviewed_by = null,
      reviewed_at = null
  where id = plan.id;
  insert into public.lesson_plan_audit_logs(lesson_plan_id, actor_id, from_status, to_status)
  values (plan.id, (select auth.uid()), plan.status, 'submitted');
  return plan.id;
end
$$;

create or replace function public.review_lesson_plan(
  p_lesson_plan_id uuid,
  p_decision text,
  p_rejection_reason text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  plan public.lesson_plans%rowtype;
  plan_department uuid;
  next_status public.lesson_plan_status;
begin
  if p_decision not in ('approved', 'rejected') then
    raise exception 'Decision must be approved or rejected' using errcode = '22023';
  end if;
  if p_decision = 'rejected' and length(trim(coalesce(p_rejection_reason, ''))) < 5 then
    raise exception 'A rejection reason of at least five characters is required' using errcode = '22023';
  end if;

  select * into plan
  from public.lesson_plans
  where id = p_lesson_plan_id
  for update;
  if plan.id is null or plan.status <> 'submitted' then
    raise exception 'Submitted lesson plan not found' using errcode = 'P0002';
  end if;

  select c.department_id into plan_department
  from public.timetables t
  join public.classes c on c.id = t.class_id
  where t.id = plan.timetable_id;
  if not (
    public.is_institution_manager()
    or (
      public.current_app_role() = 'hod'
      and public.current_department_id() = plan_department
    )
  ) then
    raise exception 'You cannot review lesson plans for this department' using errcode = '42501';
  end if;

  next_status := p_decision::public.lesson_plan_status;
  update public.lesson_plans
  set status = next_status,
      rejection_reason = case when next_status = 'rejected' then trim(p_rejection_reason) else null end,
      reviewed_by = (select auth.uid()),
      reviewed_at = now()
  where id = plan.id;
  insert into public.lesson_plan_audit_logs(lesson_plan_id, actor_id, from_status, to_status, note)
  values (plan.id, (select auth.uid()), plan.status, next_status, nullif(trim(p_rejection_reason), ''));
  return plan.id;
end
$$;

create or replace function public.complete_lesson_plan(p_lesson_plan_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  plan public.lesson_plans%rowtype;
begin
  select * into plan
  from public.lesson_plans
  where id = p_lesson_plan_id
  for update;
  if plan.id is null or plan.faculty_id <> (select auth.uid())
     or public.current_app_role() <> 'faculty' or plan.status <> 'approved' then
    raise exception 'Only the assigned faculty may complete an approved lesson plan'
      using errcode = '42501';
  end if;
  update public.lesson_plans set status = 'completed', completed_at = now()
  where id = plan.id;
  insert into public.lesson_plan_audit_logs(lesson_plan_id, actor_id, from_status, to_status)
  values (plan.id, (select auth.uid()), plan.status, 'completed');
  return plan.id;
end
$$;

alter table public.lesson_plans disable row level security;
alter table public.lesson_plans enable row level security;
alter table public.lesson_plan_audit_logs disable row level security;
alter table public.lesson_plan_audit_logs enable row level security;

drop policy if exists lesson_plans_read_scope on public.lesson_plans;
create policy lesson_plans_read_scope on public.lesson_plans
  for select to authenticated using (
    faculty_id = (select auth.uid())
    or public.is_institution_manager()
    or (
      public.current_app_role() = 'hod'
      and exists (
        select 1
        from public.timetables t
        join public.classes c on c.id = t.class_id
        where t.id = lesson_plans.timetable_id
          and c.department_id = public.current_department_id()
      )
    )
  );

drop policy if exists lesson_plans_insert_assigned on public.lesson_plans;
create policy lesson_plans_insert_assigned on public.lesson_plans
  for insert to authenticated with check (
    public.current_app_role() = 'faculty'
    and faculty_id = (select auth.uid())
    and status = 'draft'
    and exists (
      select 1 from public.timetables t
      where t.id = lesson_plans.timetable_id and t.faculty_id = (select auth.uid())
    )
  );

drop policy if exists lesson_plans_update_draft on public.lesson_plans;
create policy lesson_plans_update_draft on public.lesson_plans
  for update to authenticated
  using (
    public.current_app_role() = 'faculty'
    and faculty_id = (select auth.uid())
    and status in ('draft', 'rejected')
  )
  with check (
    public.current_app_role() = 'faculty'
    and faculty_id = (select auth.uid())
    and status in ('draft', 'rejected')
    and exists (
      select 1 from public.timetables t
      where t.id = lesson_plans.timetable_id and t.faculty_id = (select auth.uid())
    )
  );

drop policy if exists lesson_plan_audit_read_scope on public.lesson_plan_audit_logs;
create policy lesson_plan_audit_read_scope on public.lesson_plan_audit_logs
  for select to authenticated using (
    exists (
      select 1 from public.lesson_plans p
      where p.id = lesson_plan_audit_logs.lesson_plan_id
        and (
          p.faculty_id = (select auth.uid())
          or public.is_institution_manager()
          or (
            public.current_app_role() = 'hod'
            and exists (
              select 1 from public.timetables t
              join public.classes c on c.id = t.class_id
              where t.id = p.timetable_id
                and c.department_id = public.current_department_id()
            )
          )
        )
    )
  );

grant select, insert, update on public.lesson_plans to authenticated;
grant select on public.lesson_plan_audit_logs to authenticated;
revoke all on function public.submit_lesson_plan(uuid) from public;
revoke all on function public.review_lesson_plan(uuid, text, text) from public;
revoke all on function public.complete_lesson_plan(uuid) from public;
grant execute on function public.submit_lesson_plan(uuid) to authenticated;
grant execute on function public.review_lesson_plan(uuid, text, text) to authenticated;
grant execute on function public.complete_lesson_plan(uuid) to authenticated;

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id),
  department_id uuid not null references public.departments(id),
  recipient_id uuid references public.profiles(id),
  title text not null check (length(trim(title)) between 1 and 160),
  message text not null check (length(trim(message)) between 1 and 4000),
  created_at timestamptz not null default now()
);

create index if not exists notifications_department_created_idx
  on public.notifications(department_id, created_at desc);
create index if not exists notifications_recipient_created_idx
  on public.notifications(recipient_id, created_at desc);

create table if not exists public.notification_receipts (
  notification_id uuid not null references public.notifications(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  read_at timestamptz,
  acknowledged_at timestamptz,
  primary key (notification_id, user_id)
);
create index if not exists notification_receipts_user_unread_idx
  on public.notification_receipts(user_id, read_at, acknowledged_at);

create or replace function public.create_notification_receipts()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.recipient_id is not null then
    insert into public.notification_receipts(notification_id, user_id)
    select new.id, p.id
    from public.profiles p
    where p.is_active
      and (p.id = new.recipient_id or p.role in ('admin', 'principal'));
  else
    insert into public.notification_receipts(notification_id, user_id)
    select new.id, p.id
    from public.profiles p
    where p.is_active
      and (p.department_id = new.department_id or p.role in ('admin', 'principal'));
  end if;
  return new;
end
$$;

drop trigger if exists notifications_create_receipts on public.notifications;
create trigger notifications_create_receipts
  after insert on public.notifications
  for each row execute function public.create_notification_receipts();

alter table public.notifications disable row level security;
alter table public.notifications enable row level security;
alter table public.notification_receipts disable row level security;
alter table public.notification_receipts enable row level security;

drop policy if exists notifications_read_scope on public.notifications;
create policy notifications_read_scope on public.notifications
  for select to authenticated using (
    public.is_institution_manager()
    or recipient_id = (select auth.uid())
    or (
      recipient_id is null
      and department_id = public.current_department_id()
    )
  );

drop policy if exists notifications_send_scope on public.notifications;
create policy notifications_send_scope on public.notifications
  for insert to authenticated with check (
    sender_id = (select auth.uid())
    and (
      public.is_institution_manager()
      or (
        public.current_app_role() = 'hod'
        and department_id = public.current_department_id()
      )
    )
    and (
      recipient_id is null
      or exists (
        select 1 from public.profiles recipient
        where recipient.id = notifications.recipient_id
          and recipient.department_id = notifications.department_id
          and recipient.is_active
      )
    )
  );

drop policy if exists notification_receipts_read_own on public.notification_receipts;
create policy notification_receipts_read_own on public.notification_receipts
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists notification_receipts_update_own on public.notification_receipts;
create policy notification_receipts_update_own on public.notification_receipts
  for update to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.notifications n
      where n.id = notification_receipts.notification_id
    )
  )
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.notifications n
      where n.id = notification_receipts.notification_id
    )
  );

grant select, insert on public.notifications to authenticated;
grant select, update on public.notification_receipts to authenticated;
