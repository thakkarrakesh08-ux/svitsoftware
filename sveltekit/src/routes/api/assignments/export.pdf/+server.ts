import { error } from '@sveltejs/kit';
import PDFDocument from 'pdfkit';
import type { RequestHandler } from './$types';
import {
	assignmentContext,
	assignmentFiltersFromUrl,
	loadReportRows,
	REPORT_KEYS,
	type ReportKey
} from '../../../../lib/server/assignments';

export const GET: RequestHandler = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await assignmentContext(event);
	const requested = event.url.searchParams.get('report') ?? 'register';
	const report = (REPORT_KEYS as readonly string[]).includes(requested) ? (requested as ReportKey) : 'register';
	const rows = await loadReportRows(ctx, report, assignmentFiltersFromUrl(event.url));
	const headers = rows.length ? Object.keys(rows[0]) : ['Assignment No', 'Title', 'Status'];
	const doc = new PDFDocument({ size: 'A4', margin: 36, layout: 'landscape' });
	const chunks: Buffer[] = [];
	const done = new Promise<Buffer>((resolve) => {
		doc.on('data', (c: Buffer) => chunks.push(c));
		doc.on('end', () => resolve(Buffer.concat(chunks)));
	});
	doc.fontSize(16).text(`Assignment Report: ${report}`);
	doc.fontSize(9).fillColor('#555555').text(new Date().toISOString().slice(0, 10));
	doc.moveDown();
	const colW = Math.min(150, 760 / Math.max(headers.length, 1));
	doc.fontSize(8);
	headers.forEach((h, i) => doc.text(String(h), 36 + i * colW, doc.y - 12, { width: colW, continued: i < headers.length - 1 }));
	doc.moveDown();
	for (const row of rows.slice(0, 500)) {
		const y = doc.y;
		headers.forEach((h, i) => doc.text(String((row as Record<string, unknown>)[h] ?? ''), 36 + i * colW, y, { width: colW, continued: false }));
		doc.moveDown(1.2);
		if (doc.y > 540) doc.addPage();
	}
	doc.end();
	const pdf = await done;
	const fileName = `assignments-${report}-${new Date().toISOString().slice(0, 10)}.pdf`;
	return new Response(new Uint8Array(pdf), {
		headers: {
			'content-type': 'application/pdf',
			'content-disposition': `attachment; filename="${fileName}"`,
			'cache-control': 'private, no-store'
		}
	});
};
