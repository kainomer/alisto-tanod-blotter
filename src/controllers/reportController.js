// Request handlers for /api/reports
import { exportMonthlyCsv, getDashboard, getMonthlySummary } from '../services/reportService.js';
import { buildMonthlyDocx, buildMonthlyXlsx, writeMonthlyPdf } from '../services/reportExport.js';
import { BARANGAY } from '../config.js';
import { audit } from '../services/auditService.js';

/** Monthly exports contain names of residents, so every download is recorded. */
const logExport = (req, format) =>
  audit({ userId: req.user.id, action: `export:${format}`, entity: 'report', details: { month: req.validQuery.month } });

export function dashboard(req, res) {
  res.json(getDashboard(req.user));
}

export function monthly(req, res) {
  const { incidents: _rows, ...summary } = getMonthlySummary(req.validQuery.month);
  res.json(summary);
}

export async function monthlyCsv(req, res) {
  const { fileName, csv } = await exportMonthlyCsv(req.validQuery.month);
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.attachment(fileName);
  logExport(req, 'csv');
  res.send(`﻿${csv}`); // BOM so Excel opens ñ and other accents correctly
}

export function monthlyPdf(req, res) {
  const fileName = `monthly-report-${BARANGAY.name.toLowerCase()}-${req.validQuery.month}.pdf`;
  res.set('Content-Type', 'application/pdf');
  res.set('Content-Disposition', `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="${fileName}"`);
  logExport(req, 'pdf');
  writeMonthlyPdf(req.validQuery.month, res);
}

export function monthlyXlsx(req, res) {
  const { fileName, buffer } = buildMonthlyXlsx(req.validQuery.month);
  logExport(req, 'xlsx');
  res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.attachment(fileName);
  res.send(buffer);
}

export function monthlyDocx(req, res) {
  const { fileName, buffer } = buildMonthlyDocx(req.validQuery.month);
  logExport(req, 'docx');
  res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  res.attachment(fileName);
  res.send(buffer);
}
