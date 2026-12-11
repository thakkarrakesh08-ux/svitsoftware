export const FACULTY_STATUSES = [
	'Draft',
	'Active',
	'Inactive',
	'On Leave',
	'Suspended',
	'Resigned',
	'Retired'
] as const;

export type FacultyStatus = (typeof FACULTY_STATUSES)[number];
