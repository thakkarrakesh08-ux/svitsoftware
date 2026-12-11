export type StudentStatus =
	| 'active'
	| 'inactive'
	| 'graduated'
	| 'withdrawn'
	| 'suspended'
	| 'transferred'
	| 'dropped'
	| 'alumni';

export const STUDENT_STATUSES: ReadonlyArray<{ value: StudentStatus; label: string }> = [
	{ value: 'active', label: 'Active' },
	{ value: 'inactive', label: 'Inactive' },
	{ value: 'graduated', label: 'Graduated' },
	{ value: 'withdrawn', label: 'Withdrawn' },
	{ value: 'suspended', label: 'Suspended' },
	{ value: 'transferred', label: 'Transferred' },
	{ value: 'dropped', label: 'Dropped out' },
	{ value: 'alumni', label: 'Alumni' }
];

export const STUDENT_GENDERS: ReadonlyArray<{ value: string; label: string }> = [
	{ value: 'male', label: 'Male' },
	{ value: 'female', label: 'Female' },
	{ value: 'other', label: 'Other' },
	{ value: 'prefer_not_to_say', label: 'Prefer not to say' }
];

export const STUDENT_CATEGORIES = [
	'General',
	'OBC',
	'SC',
	'ST',
	'EWS',
	'Minority',
	'Other'
] as const;

export const STUDENT_BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;

export const DOCUMENT_TYPES = [
	{ value: 'aadhaar', label: 'Aadhaar card' },
	{ value: 'pan', label: 'PAN card' },
	{ value: 'birth_certificate', label: 'Birth certificate' },
	{ value: 'transfer_certificate', label: 'Transfer certificate' },
	{ value: 'migration_certificate', label: 'Migration certificate' },
	{ value: 'marksheet_10', label: 'Class 10 marksheet' },
	{ value: 'marksheet_12', label: 'Class 12 marksheet' },
	{ value: 'degree_certificate', label: 'Degree certificate' },
	{ value: 'caste_certificate', label: 'Caste certificate' },
	{ value: 'income_certificate', label: 'Income certificate' },
	{ value: 'medical_record', label: 'Medical record' },
	{ value: 'other', label: 'Other document' }
] as const;

export type StudentReportKey =
	| 'master_list'
	| 'active_students'
	| 'by_college'
	| 'by_programme'
	| 'by_branch'
	| 'by_semester'
	| 'by_division'
	| 'gender_distribution'
	| 'category_distribution'
	| 'admission_report'
	| 'status_report'
	| 'guardian_contacts'
	| 'address_directory'
	| 'document_verification'
	| 'promotion_history'
	| 'id_card_readiness'
	| 'semester_enrollment'
	| 'new_admissions';

export type StudentReportDefinition = {
	key: StudentReportKey;
	label: string;
	description: string;
	group: 'Directory' | 'Distribution' | 'Admissions' | 'Operations';
};

export const STUDENT_REPORTS: ReadonlyArray<StudentReportDefinition> = [
	{
		key: 'master_list',
		label: 'Student Master List',
		description: 'Complete student directory with academic placement and contact details.',
		group: 'Directory'
	},
	{
		key: 'active_students',
		label: 'Active Students',
		description: 'Only students with an active lifecycle status.',
		group: 'Directory'
	},
	{
		key: 'by_college',
		label: 'Students by College',
		description: 'Head-count and gender split for every college.',
		group: 'Distribution'
	},
	{
		key: 'by_programme',
		label: 'Students by Programme',
		description: 'Head-count and gender split for every programme.',
		group: 'Distribution'
	},
	{
		key: 'by_branch',
		label: 'Students by Branch',
		description: 'Head-count and gender split for every branch.',
		group: 'Distribution'
	},
	{
		key: 'by_semester',
		label: 'Students by Semester',
		description: 'Head-count for every semester across the university.',
		group: 'Distribution'
	},
	{
		key: 'by_division',
		label: 'Students by Division',
		description: 'Division-wise distribution grouped by semester.',
		group: 'Distribution'
	},
	{
		key: 'gender_distribution',
		label: 'Gender Distribution',
		description: 'Gender mix with percentage share.',
		group: 'Distribution'
	},
	{
		key: 'category_distribution',
		label: 'Category Distribution',
		description: 'Reservation category mix across the student body.',
		group: 'Distribution'
	},
	{
		key: 'admission_report',
		label: 'Admission Report',
		description: 'Admission numbers, dates, type, quota and current status.',
		group: 'Admissions'
	},
	{
		key: 'new_admissions',
		label: 'New Admissions (This Month)',
		description: 'Students admitted during the current calendar month.',
		group: 'Admissions'
	},
	{
		key: 'status_report',
		label: 'Student Status Report',
		description: 'Lifecycle status counts for the filtered population.',
		group: 'Operations'
	},
	{
		key: 'guardian_contacts',
		label: 'Guardian Contact List',
		description: 'Primary guardian contact details for every student.',
		group: 'Operations'
	},
	{
		key: 'address_directory',
		label: 'Address Directory',
		description: 'Permanent/current city, state and PIN for every student.',
		group: 'Operations'
	},
	{
		key: 'document_verification',
		label: 'Document Verification',
		description: 'Uploaded and verified document counts per student.',
		group: 'Operations'
	},
	{
		key: 'promotion_history',
		label: 'Promotion & Transfer History',
		description: 'Recorded semester promotions and inter-college transfers.',
		group: 'Operations'
	},
	{
		key: 'id_card_readiness',
		label: 'ID Card Readiness',
		description: 'Shows which students are missing a photo or guardian mobile.',
		group: 'Operations'
	},
	{
		key: 'semester_enrollment',
		label: 'Semester-wise Enrollment',
		description: 'Enrollment counts grouped by academic year and semester.',
		group: 'Operations'
	}
];

export const DEFAULT_STUDENT_REPORT: StudentReportKey = 'master_list';

export function isStudentReportKey(value: string | null | undefined): value is StudentReportKey {
	return Boolean(value) && STUDENT_REPORTS.some((report) => report.key === value);
}

export function studentStatusLabel(status: string | null | undefined) {
	return STUDENT_STATUSES.find((item) => item.value === status)?.label ?? 'Unknown';
}

export function studentStatusClass(status: string | null | undefined) {
	switch (status) {
		case 'active':
			return 'active';
		case 'graduated':
		case 'alumni':
			return 'graduated';
		case 'suspended':
		case 'withdrawn':
		case 'dropped':
			return 'inactive';
		case 'transferred':
			return 'transferred';
		default:
			return 'inactive';
	}
}

export function initials(name: string) {
	return name
		.split(/\s+/)
		.filter(Boolean)
		.slice(0, 2)
		.map((part) => part[0]?.toUpperCase())
		.join('');
}
