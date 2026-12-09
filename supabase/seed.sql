with demo_university as (
  insert into public.universities (name, code)
  values ('Demo University', 'DEMO-UNIVERSITY')
  on conflict (code) do nothing
  returning id
), existing_university as (
  select id from demo_university
  union all
  select id from public.universities
  where code = 'DEMO-UNIVERSITY'
  limit 1
)
insert into public.colleges (university_id, college_name, college_code)
select existing_university.id, demo_colleges.college_name, demo_colleges.college_code
from existing_university
cross join (
  values
    ('Demo College of Arts', 'DEMO-ARTS'),
    ('Demo College of Science', 'DEMO-SCI'),
    ('Demo College of Engineering', 'DEMO-ENG'),
    ('Demo College of Commerce', 'DEMO-COM'),
    ('Demo College of Education', 'DEMO-EDU'),
    ('Demo College of Law', 'DEMO-LAW'),
    ('Demo College of Medicine', 'DEMO-MED'),
    ('Demo College of Management', 'DEMO-MGT'),
    ('Demo College of Computing', 'DEMO-COMP'),
    ('Demo College of Design', 'DEMO-DES')
) as demo_colleges(college_name, college_code)
on conflict (university_id, college_code) do nothing;
