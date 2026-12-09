import type { SupabaseClient } from '@supabase/supabase-js';
import type { ReportKey } from '#lib/academic';

export type AcademicReport = {
	key: ReportKey;
	title: string;
	columns: string[];
	rows: string[][];
	generatedAt: string;
};

export type ReportFilters = { college_id: string; department_id: string };

type Row = Record<string, unknown>;

async function selectAll(supabase: SupabaseClient, table: string, columns: string, universityId: string) {
	const rows: Row[] = [];
	const batch = 1000;
	for (let from = 0; ; from += batch) {
		const result = await supabase
			.from(table)
			.select(columns)
			.eq('university_id', universityId)
			.order('id')
			.range(from, from + batch - 1);
		if (result.error) throw new Error(`Unable to load ${table} for report: ${result.error.message}`);
		rows.push(...((result.data ?? []) as unknown as Row[]));
		if ((result.data ?? []).length < batch) break;
	}
	return rows;
}

function mapById(rows: Row[], label: (row: Row) => string) {
	return new Map(rows.map((row) => [String(row.id), label(row)]));
}

function active(row: Row) {
	return Boolean(row.is_active) ? 'Active' : 'Inactive';
}

export async function buildAcademicReport(
	supabase: SupabaseClient,
	universityId: string,
	key: ReportKey,
	filters: ReportFilters
): Promise<AcademicReport> {
	const [colleges, departments, programmes, branches, semesters, divisions, years, subjects, mappings] =
		await Promise.all([
			selectAll(supabase, 'colleges', 'id, college_name, college_code, is_active', universityId),
			selectAll(supabase, 'departments', 'id, college_id, department_name, department_code, is_active', universityId),
			selectAll(supabase, 'programmes', 'id, college_id, programme_name, programme_code, is_active', universityId),
			selectAll(supabase, 'branches', 'id, college_id, department_id, programme_id, branch_name, branch_code, total_intake, is_active', universityId),
			selectAll(supabase, 'semesters', 'id, college_id, branch_id, semester_number, semester_name, is_active', universityId),
			selectAll(supabase, 'divisions', 'id, college_id, branch_id, semester_id, academic_year_id, division_name, division_code, capacity, is_active', universityId),
			selectAll(supabase, 'academic_years', 'id, college_id, year_name', universityId),
			selectAll(supabase, 'subjects', 'id, college_id, department_id, subject_name, subject_code, subject_type, is_active', universityId),
			selectAll(supabase, 'branch_subjects', 'id, college_id, branch_id, semester_id, subject_id, subject_type, is_elective, elective_category, effective_from, effective_to, is_active', universityId)
		]);

	const collegeName = mapById(colleges, (row) => `${row.college_name} (${row.college_code})`);
	const departmentName = mapById(departments, (row) => `${row.department_name} (${row.department_code})`);
	const programmeName = mapById(programmes, (row) => `${row.programme_name} (${row.programme_code})`);
	const branchName = mapById(branches, (row) => `${row.branch_name} (${row.branch_code})`);
	const semesterName = mapById(semesters, (row) => `${row.semester_name} (${row.semester_number})`);
	const yearName = mapById(years, (row) => String(row.year_name));
	const subjectName = mapById(subjects, (row) => `${row.subject_name} (${row.subject_code})`);

	const branchScope = (row: Row) =>
		(!filters.college_id || String(row.college_id) === filters.college_id) &&
		(!filters.department_id || String(row.department_id ?? '') === filters.department_id);
	const scopedBranches = branches.filter(branchScope);
	const branchIds = new Set(scopedBranches.map((row) => String(row.id)));
	const scopedSemesters = semesters.filter(
		(row) => branchIds.has(String(row.branch_id)) && (!filters.college_id || String(row.college_id) === filters.college_id)
	);
	const semesterIds = new Set(scopedSemesters.map((row) => String(row.id)));

	const generatedAt = new Date().toISOString();
	const base = { key, generatedAt };

	if (key === 'college-structure') {
		const scoped = colleges.filter((row) => !filters.college_id || String(row.id) === filters.college_id);
		const rows = scoped.map((college) => {
			const collegeId = String(college.id);
			const deptCount = departments.filter((row) => String(row.college_id) === collegeId).length;
			const progCount = programmes.filter((row) => String(row.college_id) === collegeId).length;
			const collegeBranches = branches.filter((row) => String(row.college_id) === collegeId);
			const branchIdSet = new Set(collegeBranches.map((row) => String(row.id)));
			const semCount = semesters.filter((row) => branchIdSet.has(String(row.branch_id))).length;
			const divCount = divisions.filter((row) => branchIdSet.has(String(row.branch_id))).length;
			const subCount = subjects.filter((row) => String(row.college_id) === collegeId).length;
			return [
				`${college.college_name} (${college.college_code})`,
				String(deptCount),
				String(progCount),
				String(collegeBranches.length),
				String(semCount),
				String(divCount),
				String(subCount),
				active(college)
			];
		});
		return {
			...base,
			title: 'College-wise Academic Structure',
			columns: ['College', 'Departments', 'Programmes', 'Branches', 'Semesters', 'Divisions', 'Subjects', 'Status'],
			rows
		};
	}

	if (key === 'department-branches') {
		const rows = scopedBranches.map((branch) => [
			collegeName.get(String(branch.college_id)) ?? 'Unknown college',
			departmentName.get(String(branch.department_id)) ?? 'Unknown department',
			programmeName.get(String(branch.programme_id)) ?? 'Unknown programme',
			branchName.get(String(branch.id)) ?? 'Unknown branch',
			String(branch.total_intake),
			active(branch)
		]);
		return {
			...base,
			title: 'Department-wise Branches',
			columns: ['College', 'Department', 'Programme', 'Branch', 'Intake', 'Status'],
			rows
		};
	}

	if (key === 'branch-semesters') {
		const rows = scopedSemesters.map((semester) => {
			const branch = branches.find((candidate) => String(candidate.id) === String(semester.branch_id));
			const divisionCount = divisions.filter((row) => String(row.semester_id) === String(semester.id)).length;
			return [
				collegeName.get(String(semester.college_id)) ?? 'Unknown college',
				branch ? branchName.get(String(branch.id)) ?? 'Unknown branch' : 'Unknown branch',
				String(semester.semester_number),
				String(semester.semester_name),
				String(divisionCount),
				active(semester)
			];
		});
		return {
			...base,
			title: 'Branch-wise Semesters',
			columns: ['College', 'Branch', 'Semester #', 'Semester name', 'Divisions', 'Status'],
			rows
		};
	}

	if (key === 'semester-divisions') {
		const rows = divisions
			.filter((division) => semesterIds.has(String(division.semester_id)))
			.map((division) => [
				collegeName.get(String(division.college_id)) ?? 'Unknown college',
				branchName.get(String(division.branch_id)) ?? 'Unknown branch',
				semesterName.get(String(division.semester_id)) ?? 'Unknown semester',
				yearName.get(String(division.academic_year_id)) ?? 'Unknown year',
				`${division.division_name} (${division.division_code})`,
				String(division.capacity),
				active(division)
			]);
		return {
			...base,
			title: 'Semester-wise Divisions',
			columns: ['College', 'Branch', 'Semester', 'Academic year', 'Division', 'Capacity', 'Status'],
			rows
		};
	}

	const rows = mappings
		.filter((mapping) => branchIds.has(String(mapping.branch_id)))
		.map((mapping) => [
			collegeName.get(String(mapping.college_id)) ?? 'Unknown college',
			branchName.get(String(mapping.branch_id)) ?? 'Unknown branch',
			semesterName.get(String(mapping.semester_id)) ?? 'Unknown semester',
			subjectName.get(String(mapping.subject_id)) ?? 'Unknown subject',
			String(mapping.subject_type),
			mapping.is_elective ? String(mapping.elective_category).replaceAll('_', ' ') : 'Compulsory',
			String(mapping.effective_from),
			mapping.effective_to ? String(mapping.effective_to) : 'Open',
			active(mapping)
		]);
	return {
		...base,
		title: 'Subject-wise Mapping',
		columns: ['College', 'Branch', 'Semester', 'Subject', 'Type', 'Elective category', 'From', 'To', 'Status'],
		rows
	};
}
