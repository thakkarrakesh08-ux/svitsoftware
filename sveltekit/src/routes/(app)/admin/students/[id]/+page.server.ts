import type { Actions, PageServerLoad } from './$types';
import { requireSuperAdmin } from '../../../../../lib/server/admin';
import {
	changeStatusAction,
	deleteDocumentAction,
	deleteStudentAction,
	saveAddressAction,
	saveGuardianAction,
	uploadDocumentAction,
	uploadPhotoAction,
	verifyDocumentAction
} from '../../../../../lib/server/student-actions';
import { getStudentDetail, loadStudentOptions } from '../../../../../lib/server/students';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const context = await requireSuperAdmin(event);
	const detail = await getStudentDetail(context.supabase, context.university.id, event.params.id);
	const options = await loadStudentOptions(context.supabase, context.university.id);
	return { detail, options, university: context.university };
};

export const actions: Actions = {
	uploadPhoto: uploadPhotoAction,
	uploadDocument: uploadDocumentAction,
	verifyDocument: verifyDocumentAction,
	deleteDocument: deleteDocumentAction,
	changeStatus: changeStatusAction,
	deleteStudent: deleteStudentAction,
	saveAddress: saveAddressAction,
	saveGuardian: saveGuardianAction
};
