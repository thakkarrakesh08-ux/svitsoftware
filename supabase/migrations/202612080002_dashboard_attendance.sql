do $do$
begin
  execute $func$
    create or replace function public.attendance_department_summary(
      p_from date default null,
      p_to date default null,
      p_department_id uuid default null
    )
    returns table (
      department_id uuid,
      department_name text,
      lecture_count bigint,
      present_count bigint,
      absent_count bigint,
      late_count bigint,
      on_leave_count bigint
    )
    language sql
    stable
    set search_path = public, pg_temp
    as $$
      select
        d.id,
        d.name,
        count(distinct s.id),
        count(sa.id) filter (where sa.status = 'present'),
        count(sa.id) filter (where sa.status = 'absent'),
        count(sa.id) filter (where sa.status = 'late'),
        count(sa.id) filter (where sa.status = 'on_leave')
      from public.departments d
      left join public.classes c
        on c.department_id = d.id and c.is_active
      left join public.timetables t
        on t.class_id = c.id
      left join public.attendance_sessions s
        on s.timetable_id = t.id
        and (p_from is null or s.attendance_date >= p_from)
        and (p_to is null or s.attendance_date <= p_to)
      left join public.student_attendance sa
        on sa.attendance_session_id = s.id
      where p_department_id is null or d.id = p_department_id
      group by d.id, d.name
      order by d.name
    $$;
  $func$;
exception when others then null;
end
$do$;

revoke all on function public.attendance_department_summary(date, date, uuid) from public;
grant execute on function public.attendance_department_summary(date, date, uuid) to authenticated;
