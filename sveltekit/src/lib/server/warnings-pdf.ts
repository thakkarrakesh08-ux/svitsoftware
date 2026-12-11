import PDFDocument from 'pdfkit';
import type { PortalContext } from './admin';
import { warningStatusLabel } from './warnings';
import type { WarningRow } from './warnings';

type WarningSupabase = PortalContext['supabase'];

interface LetterData {
	warning: WarningRow;
	recipientName: string;
	recipientCode: string | null;
	collegeName: string | null;
	collegeAddress: string | null;
	departmentName: string | null;
	universityName: string | null;
	issuerName: string | null;
	issuerDesignation: string | null;
	logoPath: string | null;
	language: 'en' | 'gu';
}

function renderText(template: string | null | undefined, vars: Record<string, string>) {
	if (!template) return '';
	return template.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_match, key: string) => vars[key] ?? '');
}

async function fetchLogoBytes(supabase: WarningSupabase, path: string | null | undefined): Promise<Buffer | null> {
	if (!path) return null;
	try {
		const { data, error } = await supabase.storage.from('college-assets').download(path);
		if (error || !data) return null;
		const arrayBuffer = await data.arrayBuffer();
		return Buffer.from(arrayBuffer);
	} catch {
		return null;
	}
}

export async function buildWarningLetterPdf(data: LetterData, supabase: WarningSupabase): Promise<Buffer> {
	const { warning, recipientName, recipientCode, collegeName, collegeAddress, departmentName, universityName, issuerName, issuerDesignation, logoPath, language } = data;
	const isGujarati = language === 'gu';

	const vars: Record<string, string> = {
		recipient_name: recipientName,
		recipient_code: recipientCode ?? '—',
		college_name: collegeName ?? universityName ?? '—',
		department_name: departmentName ?? '—',
		warning_number: warning.warning_number ?? '—',
		warning_date: warning.warning_date ?? '—',
		category: warning.category,
		severity: warning.severity,
		reason: warning.reason,
		description: warning.detailed_description ?? '—',
		required_action: warning.required_action ?? '—',
		response_deadline: warning.response_deadline ?? warning.respond_by ?? '—',
		action_deadline: warning.action_deadline ?? '—',
		issuer_name: issuerName ?? '—',
		issuer_designation: issuerDesignation ?? '—',
		college_address: collegeAddress ?? '—',
		university_name: universityName ?? '—'
	};

	const doc = new (PDFDocument as any)({ size: 'A4', margin: 54 });
	const chunks: Array<Buffer> = [];
	doc.on('data', (chunk: Buffer) => chunks.push(chunk));

	const subject = renderText(warning.letter_subject, vars) || `Warning letter — ${warning.warning_number ?? ''}`;
	const body = renderText(warning.letter_body, vars) || warning.reason;

	let topY = doc.y;
	let logoAdded = false;
	const logoBytes = await fetchLogoBytes(supabase, logoPath);
	if (logoBytes) {
		try {
			doc.image(logoBytes, { width: 44, height: 44, align: 'left' });
			logoAdded = true;
		} catch {
			// ignore
		}
	}
	doc.fontSize(15).font('Helvetica-Bold').fillColor('#142b4a').text(collegeName ?? universityName ?? 'Warning Letter', logoAdded ? 58 : 0, topY, { width: logoAdded ? 470 : null });
	if (collegeAddress) {
		doc.fontSize(9.5).fillColor('#748198').text(collegeAddress);
	}
	doc.fontSize(9).fillColor('#748198').text(isGujarati ? 'અધિકૃત ચેતવણી પત્ર' : 'OFFICIAL WARNING LETTER', { align: 'right' });
	doc.moveDown(0.5);

	doc.fontSize(12.5).font('Helvetica-Bold').fillColor('#17243b').text(subject);
	doc.moveDown(0.5);

	doc.fontSize(10.5).font('Helvetica').fillColor('#17243b');
	const lines = [
		`Warning Number: ${vars.warning_number}`,
		`Date of Issue: ${vars.warning_date}`,
		`Recipient: ${vars.recipient_name} (${vars.recipient_code})`,
		`Department: ${vars.department_name}`,
		`Category: ${vars.category}`,
		`Severity: ${vars.severity}`,
		`Issued By: ${vars.issuer_name}${vars.issuer_designation ? ` — ${vars.issuer_designation}` : ''}`,
		`Response Due By: ${vars.response_deadline}`,
		`Action Due By: ${vars.action_deadline}`
	];
	for (const line of lines) doc.text(line);
	doc.moveDown();

	doc.text('Details:', { continued: false });
	doc.font('Helvetica-Bold').text(body);
	doc.font('Helvetica').moveDown();

	if (isGujarati) {
		doc.fontSize(10).fillColor('#748198').text('આ ચેતવણી પત્ર એક સત્તાવાર દસ્તાવેજ છે. કૃપા કરીને નિર્ધારિત તારીખ પહેલાં ચેતવણી પોર્ટલ દ્વારા જવાબ આપો.');
	} else {
		doc.fontSize(10).fillColor('#748198').text('This warning letter is an official document. Please respond before the response deadline through the warning portal.');
	}

	doc.moveDown(1.5);
	doc.fontSize(9.5).font('Helvetica-Bold').text('Authorised Signatory');
	doc.moveDown(0.6);
	doc.fontSize(8.5).font('Helvetica').fillColor('#748198').text('(Signature placeholder — ink signature by authorized authority)');
	doc.fontSize(8.5).text(`${collegeName ?? universityName ?? ''}`);
	doc.fontSize(8.5).text(collegeAddress ?? '');

	doc.end();
	return new Promise<Buffer>((resolve, reject) => {
		doc.on('end', () => resolve(Buffer.concat(chunks)));
		doc.on('error', reject);
	});
}

export async function generateWarningsTablePdf(rows: WarningRow[], title: string): Promise<Buffer> {
	const doc = new (PDFDocument as any)({ size: 'A4', margin: 54 });
	const chunks: Array<Buffer> = [];
	doc.on('data', (chunk: Buffer) => chunks.push(chunk));

	doc.fontSize(15).font('Helvetica-Bold').fillColor('#142b4a').text(title);
	doc.fontSize(9).fillColor('#748198').text(`Generated ${new Date().toISOString().slice(0, 10)} · ${rows.length} warning(s)`);
	doc.moveDown(0.6);

	const headers = ['Warning Number', 'Recipient', 'Type', 'Category', 'Severity', 'Status', 'Issued', 'Due'];
	const colX = [54, 122, 192, 250, 310, 368, 426, 482];
	const rowHeight = 20;
	let y = doc.y + 22;

	doc.fontSize(7.8).font('Helvetica-Bold').fillColor('#ffffff');
	doc.rect(54, y, 502, rowHeight).fill('#142b4a');
	headers.forEach((h, i) => doc.text(h, colX[i], y + 5, { width: 68, align: 'left' }));
	y += rowHeight;

	let index = 0;
	for (const row of rows) {
		if (y + rowHeight > 742) {
			doc.addPage();
			y = 54;
			doc.rect(54, y, 502, rowHeight).fill('#142b4a');
			headers.forEach((h, i) => doc.text(h, colX[i], y + 5, { width: 68, align: 'left' }));
			y += rowHeight;
		}
		doc.rect(54, y, 502, rowHeight).fill(index % 2 === 0 ? '#fafbfd' : '#ffffff');
		doc.fontSize(7.4).font('Helvetica').fillColor('#17243b');
		const values = [
			row.warning_number ?? '—', row.subject_name, row.subject_type,
			row.category, row.severity, warningStatusLabel(row.status), row.warning_date ?? '—', row.respond_by ?? '—'
		];
		values.forEach((v, i) => doc.text(String(v), colX[i], y + 4, { width: 68, ellipsis: true }));
		y += rowHeight;
		index++;
	}

	doc.end();
	return new Promise<Buffer>((resolve, reject) => {
		doc.on('end', () => resolve(Buffer.concat(chunks)));
		doc.on('error', reject);
	});
}
