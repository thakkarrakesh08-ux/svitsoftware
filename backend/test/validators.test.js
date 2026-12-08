import test from 'node:test';
import assert from 'node:assert/strict';
import { attendanceSubmission, correctionDecision, createTimetable, parse } from '../src/validators/schemas.js';

test('attendance submission accepts a dated, lecture-specific status roster', () => {
  const result = parse(attendanceSubmission, {
    timetable_id: '123e4567-e89b-42d3-a456-426614174000',
    attendance_date: '2026-12-08',
    records: [{ student_id: '123e4567-e89b-42d3-a456-426614174001', status: 'on_leave' }],
  });
  assert.equal(result.records[0].status, 'on_leave');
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
