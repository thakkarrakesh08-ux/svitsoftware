-- Allow HOD appointments to be created from an active Faculty login even when
-- no Faculty master record has been linked yet. The Faculty profile remains
-- optional metadata; the login account and Faculty role remain mandatory.

drop function if exists public.create_hod_appointment(
  uuid, uuid, uuid, uuid, uuid, text, date, date, boolean, text, text, text, boolean, text, uuid, text
);

create or replace function public.create_hod_appointment(
  p_id uuid,
  p_university_id uuid,
  p_college_id uuid,
  p_department_id uuid,
  p_faculty_profile_id uuid,
  p_appointment_type text,
  p_start_date date,
  p_end_date date,
  p_is_primary boolean,
  p_appointment_order_number text,
  p_appointment_document_path text,
  p_approval_status text,
  p_cross_department_requested boolean,
  p_cross_department_reason text,
  p_parent_appointment_id uuid default null,
  p_change_type text default 'appointment',
  p_user_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_user_id uuid;
  target_college_id uuid;
  target_faculty_profile_id uuid := p_faculty_profile_id;
begin
  if auth.uid() is null
    or public.current_user_role() <> 'university_admin'
    or public.current_university_id() is distinct from p_university_id
    or not public.user_has_permission(auth.uid(), 'hod_appointment.manage')
  then
    raise exception 'University Admin appointment permission required' using errcode = '42501';
  end if;

  if p_id is null
    or p_appointment_type not in ('regular', 'acting', 'in_charge', 'temporary')
    or p_approval_status not in ('draft', 'pending_approval')
    or p_change_type not in ('appointment', 'renewal', 'transfer')
    or (p_parent_appointment_id is null and p_change_type <> 'appointment')
    or (p_parent_appointment_id is not null and p_change_type = 'appointment')
    or (p_end_date is not null and p_end_date < p_start_date)
  then
    raise exception 'Invalid appointment details' using errcode = '23514';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_department_id::text, 0));

  if not exists (
    select 1 from public.departments d
    where d.id = p_department_id
      and d.college_id = p_college_id
      and d.university_id = p_university_id
      and d.is_active
  ) or not exists (
    select 1 from public.colleges c
    where c.id = p_college_id and c.university_id = p_university_id and c.is_active
  ) then
    raise exception 'Select an active department and college in this university' using errcode = '23503';
  end if;

  if p_user_id is not null then
    if not exists (
      select 1 from public.profiles profile
      where profile.id = p_user_id
        and profile.is_active
        and profile.account_status = 'active'
    ) or not exists (
      select 1 from public.user_roles faculty_role
      where faculty_role.user_id = p_user_id
        and faculty_role.university_id = p_university_id
        and faculty_role.college_id = p_college_id
        and faculty_role.role = 'faculty'
        and faculty_role.is_active
        and (faculty_role.expires_at is null or faculty_role.expires_at > now())
    ) then
      raise exception 'Select an active Faculty account' using errcode = '23514';
    end if;

    target_user_id := p_user_id;
    target_college_id := p_college_id;

    -- Attach the Faculty master record when one exists, but do not require it.
    select fp.id
      into target_faculty_profile_id
    from public.faculty_profiles fp
    where fp.profile_id = p_user_id
      and fp.university_id = p_university_id
      and fp.college_id = p_college_id
      and fp.employment_status = 'Active'
    order by fp.created_at
    limit 1;
  else
    select fp.profile_id, fp.college_id, fp.id
      into target_user_id, target_college_id, target_faculty_profile_id
    from public.faculty_profiles fp
    join public.profiles profile
      on profile.id = fp.profile_id
     and profile.is_active
     and profile.account_status = 'active'
    where fp.id = p_faculty_profile_id
      and fp.university_id = p_university_id
      and fp.employment_status = 'Active'
      and fp.profile_id is not null
      and exists (
        select 1 from public.user_roles faculty_role
        where faculty_role.user_id = fp.profile_id
          and faculty_role.university_id = p_university_id
          and faculty_role.college_id = fp.college_id
          and faculty_role.role = 'faculty'
          and faculty_role.is_active
          and (faculty_role.expires_at is null or faculty_role.expires_at > now())
      );

    if target_user_id is null then
      raise exception 'Select an active Faculty account' using errcode = '23514';
    end if;

    if target_college_id <> p_college_id then
      raise exception 'The Faculty member must belong to the selected college' using errcode = '23514';
    end if;
  end if;

  if not exists (
    select 1 from public.user_roles faculty_role
    where faculty_role.user_id = target_user_id
      and faculty_role.university_id = p_university_id
      and faculty_role.college_id = p_college_id
      and faculty_role.department_id = p_department_id
      and faculty_role.role = 'faculty'
      and faculty_role.is_active
      and (faculty_role.expires_at is null or faculty_role.expires_at > now())
  ) and (
    not p_cross_department_requested
    or nullif(btrim(coalesce(p_cross_department_reason, '')), '') is null
  ) then
    raise exception 'A cross-department appointment requires an explicit reason and University Admin approval'
      using errcode = '23514';
  end if;

  if p_parent_appointment_id is not null and not exists (
    select 1 from public.hod_appointments previous
    where previous.id = p_parent_appointment_id
      and previous.user_id = target_user_id
      and previous.university_id = p_university_id
      and previous.approval_status = 'active'
      and p_start_date > previous.start_date
  ) then
    raise exception 'Renewal or transfer must refer to an active prior appointment for this Faculty member'
      using errcode = '23514';
  end if;

  insert into public.hod_appointments (
    id, university_id, college_id, department_id, faculty_profile_id, user_id,
    appointment_type, start_date, end_date, approval_status, appointment_order_number,
    appointment_document_path, is_primary, cross_department_requested, cross_department_reason,
    parent_appointment_id, change_type, created_by, updated_by
  ) values (
    p_id, p_university_id, p_college_id, p_department_id, target_faculty_profile_id, target_user_id,
    p_appointment_type, p_start_date, p_end_date, p_approval_status,
    nullif(btrim(coalesce(p_appointment_order_number, '')), ''),
    nullif(btrim(coalesce(p_appointment_document_path, '')), ''),
    p_is_primary, p_cross_department_requested,
    nullif(btrim(coalesce(p_cross_department_reason, '')), ''),
    p_parent_appointment_id, p_change_type, auth.uid(), auth.uid()
  );

  insert into public.hod_appointment_audit_logs (
    appointment_id, university_id, college_id, department_id, actor_id, action, details
  ) values (
    p_id, p_university_id, p_college_id, p_department_id, auth.uid(), 'created',
    jsonb_build_object('approval_status', p_approval_status, 'change_type', p_change_type)
  );

  return p_id;
end
$$;

revoke all on function public.create_hod_appointment(
  uuid, uuid, uuid, uuid, uuid, text, date, date, boolean, text, text, text, boolean, text, uuid, text, uuid
) from public, anon;
grant execute on function public.create_hod_appointment(
  uuid, uuid, uuid, uuid, uuid, text, date, date, boolean, text, text, text, boolean, text, uuid, text, uuid
) to authenticated;
