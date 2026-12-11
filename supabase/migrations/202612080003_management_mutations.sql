drop policy if exists students_update_scope on public.students;
create policy students_update_scope on public.students
  for update to authenticated
  using (
    exists (
      select 1
      from public.classes c
      where c.id = students.class_id and public.can_manage_department(c.department_id)
    )
  )
  with check (
    exists (
      select 1
      from public.classes c
      where c.id = students.class_id and public.can_manage_department(c.department_id)
    )
  );

grant update on public.students to authenticated;

create or replace function public.validate_timetable_department()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  class_department uuid;
  subject_department uuid;
  faculty_department uuid;
  faculty_role public.app_role;
begin
  select department_id into class_department from public.classes where id = new.class_id;
  select department_id into subject_department from public.subjects where id = new.subject_id;
  select department_id, role into faculty_department, faculty_role from public.profiles where id = new.faculty_id;
  if class_department is null or subject_department is null or faculty_department is null
     or faculty_role is distinct from 'faculty'::public.app_role
     or class_department <> subject_department or class_department <> faculty_department then
    raise exception 'Class, subject, and faculty must belong to the same department' using errcode = '23514';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('edutrack:faculty:' || new.weekday::text || ':' || new.faculty_id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('edutrack:class:' || new.weekday::text || ':' || new.class_id::text, 0));
  if nullif(trim(new.room), '') is not null then
    perform pg_advisory_xact_lock(hashtextextended(
      'edutrack:room:' || new.weekday::text || ':' || lower(trim(new.room)),
      0
    ));
  end if;

  if exists (
    select 1
    from public.timetables t
    where t.id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid)
      and t.weekday = new.weekday
      and (
        t.class_id = new.class_id
        or t.faculty_id = new.faculty_id
        or (
          nullif(trim(new.room), '') is not null
          and lower(trim(t.room)) = lower(trim(new.room))
        )
      )
      and t.start_time < new.end_time
      and new.start_time < t.end_time
  ) then
    raise exception 'Class, faculty, or room already has an overlapping lecture' using errcode = '23P01';
  end if;
  return new;
end
$$;
