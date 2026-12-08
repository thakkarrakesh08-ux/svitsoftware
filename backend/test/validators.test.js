import test from 'node:test';
import assert from 'node:assert/strict';
import {
  attendanceSubmission, correctionDecision, createTimetable, parse, updateStudent,
  updateTimetable, facultyAttendanceSubmission, createLessonPlan, updateLessonPlan,
  lessonPlanReview, createNotification, notificationReceiptAction,
  createAssignment, updateAssignment,
} from '../src/validators/schemas.js';

test('attendance submission accepts each supported status', () => {
  for (const status of ['present', 'absent', 'late', 'on_leave']) {
    const result = parse(attendanceSubmission, {
      timetable_id: '123e4567-e89b-42d3-a456-426614174000',
      attendance_date: '2026-12-08',
      records: [{ student_id: '123e4567-e89b-42d3-a456-426614174001', status }],
    });
    assert.equal(result.records[0].status, status);
  }
});

test('attendance submission rejects unsupported statuses and malformed dates', () => {
  assert.throws(() => parse(attendanceSubmission, {
    timetable_id: '123e4567-e89b-42d3-a456-426614174000',
    attendance_date: 'not-a-date',
    records: [{ student_id: '123e4567-e89b-42d3-a456-426614174001', status: 'excused' }],
  }));
});

test('correction decisions cannot introduce arbitrary workflow states', () => {
  assert.throws(() => parse(correctionDecision, { decision: 'pending' }));
});

test('timetable validation rejects invalid times and overlapping lecture bounds', () => {
  assert.throws(() => parse(createTimetable, {
    class_id: '123e4567-e89b-42d3-a456-426614174000',
    subject_id: '123e4567-e89b-42d3-a456-426614174001',
    faculty_id: '123e4567-e89b-42d3-a456-426614174002',
    weekday: 1,
    lecture_number: 1,
    start_time: '25:00',
    end_time: '26:00',
  }));
  assert.throws(() => parse(createTimetable, {
    class_id: '123e4567-e89b-42d3-a456-426614174000',
    subject_id: '123e4567-e89b-42d3-a456-426614174001',
    faculty_id: '123e4567-e89b-42d3-a456-426614174002',
    weekday: 1,
    lecture_number: 1,
    start_time: '10:00',
    end_time: '09:00',
  }));
});

test('student and timetable updates require valid non-empty changes', () => {
  assert.throws(() => parse(updateStudent, {}));
  assert.throws(() => parse(updateStudent, { is_active: 'false' }));
  assert.deepEqual(parse(updateStudent, { full_name: '  Alex Student  ' }), { full_name: 'Alex Student' });
  assert.throws(() => parse(updateTimetable, {}));
  assert.throws(() => parse(updateTimetable, { start_time: '11:00', end_time: '10:00' }));
  assert.deepEqual(parse(updateTimetable, { room: '  B-12  ' }), { room: 'B-12' });
});

test('faculty attendance accepts only supported states and a real date', () => {
  assert.deepEqual(parse(facultyAttendanceSubmission, {
    attendance_date: '2026-12-08',
    status: 'on_leave',
  }), { attendance_date: '2026-12-08', status: 'on_leave' });
  assert.throws(() => parse(facultyAttendanceSubmission, {
    attendance_date: 'not-a-date',
    status: 'leave',
  }));
});

test('lesson plan and notification mutations enforce workflow inputs', () => {
  const plan = parse(createLessonPlan, {
    timetable_id: '123e4567-e89b-42d3-a456-426614174000',
    lesson_date: '2026-12-08',
    topic: '  Data structures  ',
  });

  test('assignment mutations require real relational IDs and an ISO due date', () => {
    const assignment = parse(createAssignment, {
      class_id: '123e4567-e89b-42d3-a456-426614174000',
      subject_id: '123e4567-e89b-42d3-a456-426614174001',
      faculty_id: '123e4567-e89b-42d3-a456-426614174002',
      title: '  Project work  ',
      due_at: '2026-12-10T12:00:00.000Z',
    });
    assert.equal(assignment.title, 'Project work');
    assert.equal(assignment.description, '');
    assert.throws(() => parse(updateAssignment, {}));
    assert.throws(() => parse(createAssignment, { ...assignment, due_at: 'next week' }));
  });
  assert.equal(plan.topic, 'Data structures');
  assert.equal(plan.description, '');
  assert.throws(() => parse(updateLessonPlan, {}));
  assert.throws(() => parse(lessonPlanReview, { decision: 'rejected' }));
  assert.throws(() => parse(createNotification, {
    department_id: 'invalid',
    title: '',
    message: '',
  }));
  assert.deepEqual(parse(notificationReceiptAction, { action: 'acknowledge' }), { action: 'acknowledge' });
});
