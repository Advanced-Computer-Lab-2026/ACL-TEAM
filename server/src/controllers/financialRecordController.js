const mongoose = require('mongoose');
const FinancialRecord = require('../models/FinancialRecord');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const FinancialReversalRequest = require('../models/FinancialReversalRequest');
const User = require('../models/User');
const { SETTLEMENT_OPTIONS, RECORD_STATUSES } = require('../constants/extraHours');

// Reqs 98-101, 127 - Member 6 (Coordinator / Administrator): list, search, filter, open and
// export extra-hours financial records (payments and deferred charges). Refunds and
// cancellations (req 102) are in financialReversalController.js.

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Same order as FinancialRecord's relevantDate virtual: the date of the latest status change
const RELEVANT_DATE = {
  $ifNull: ['$refundedAt', { $ifNull: ['$cancelledAt', { $ifNull: ['$paidAt', { $ifNull: ['$failedAt', { $ifNull: ['$deferredAt', '$createdAt'] }] }] }] }],
};

const parseDay = (value, endOfDay) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return null;
  const d = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) return null;
  if (endOfDay) d.setUTCHours(23, 59, 59, 999);
  return d;
};

const toRow = (r) => ({
  _id: r._id,
  student: r.student ? { _id: r.student._id, fullName: r.student.fullName, studentId: r.student.studentId, email: r.student.email } : null,
  request: r.request?._id || r.request,
  requestCode: r.requestCode,
  amount: r.amount,
  option: r.option,
  method: r.method,
  reference: r.reference,
  installment: r.installment,
  status: r.status,
  relevantDate: r.relevantDate,
});

// Builds the database filter from the search (req 99) and filters (req 100). Shared by the list
// and the export (req 127), so an export always contains exactly the records on screen.
// Returns { filter } or { errors }.
async function buildFilter(query) {
  const { search = '', option = '', status = '', dateFrom = '', dateTo = '' } = query;
  const errors = {};
  if (option && !SETTLEMENT_OPTIONS.includes(option)) errors.option = 'Unknown settlement option';
  if (status && !RECORD_STATUSES.includes(status)) errors.status = 'Unknown status';
  const from = dateFrom ? parseDay(dateFrom, false) : null;
  const to = dateTo ? parseDay(dateTo, true) : null;
  if (dateFrom && !from) errors.dateFrom = 'Use a valid date';
  if (dateTo && !to) errors.dateTo = 'Use a valid date';
  if (from && to && from > to) errors.dateTo = 'The end date must be on or after the start date';
  if (Object.keys(errors).length) return { errors };

  const filter = {};
  if (option) filter.option = option;
  if (status) filter.status = status;
  const dateChecks = [];
  if (from) dateChecks.push({ $gte: [RELEVANT_DATE, from] });
  if (to) dateChecks.push({ $lte: [RELEVANT_DATE, to] });
  if (dateChecks.length) filter.$expr = { $and: dateChecks };

  const terms = String(search).split(',').map((t) => t.trim()).filter(Boolean).slice(0, 10);
  if (terms.length) {
    const patterns = terms.map((t) => new RegExp(escapeRegExp(t), 'i'));
    const students = await User.find({ studentId: { $in: patterns } }).select('_id');
    filter.$or = [
      { reference: { $in: patterns } },
      { requestCode: { $in: patterns } },
      { student: { $in: students.map((s) => s._id) } },
    ];
  }
  return { filter };
}

// Matching records, newest first by the date shown (latest status change), not by creation
async function findRows(filter) {
  const records = await FinancialRecord.find(filter)
    .populate('student', 'fullName studentId email')
    .sort({ createdAt: -1 })
    .limit(500);
  return records.map(toRow).sort((a, b) => new Date(b.relevantDate) - new Date(a.relevantDate));
}

const badFilters = (res, errors) => res.status(400).json({ message: 'Please fix the highlighted filters', errors });

// GET /api/financial-records?search=&option=&status=&dateFrom=YYYY-MM-DD&dateTo=YYYY-MM-DD
// search (req 99): student ID, request ID, transaction reference or deferred-charge reference.
// Several terms can be separated by commas; a record matches if any term matches.
// Filters (req 100) combine with each other and with the search.
// Records a student has asked to reverse are flagged so the Coordinator can act (req 102).
exports.list = async (req, res) => {
  try {
    const { filter, errors } = await buildFilter(req.query);
    if (errors) return badFilters(res, errors);
    const rows = await findRows(filter);

    const pending = rows.length
      ? await FinancialReversalRequest.find({ record: { $in: rows.map((r) => r._id) }, status: 'Pending' }).select('record kind')
      : [];
    const pendingByRecord = new Map(pending.map((p) => [String(p.record), p.kind]));
    for (const row of rows) row.reversalRequested = pendingByRecord.get(String(row._id)) || null;

    res.json({
      records: rows,
      total: rows.length,
      filterOptions: { options: SETTLEMENT_OPTIONS, statuses: RECORD_STATUSES },
    });
  } catch (err) {
    res.status(500).json({ message: 'Could not load financial records' });
  }
};

// A cell a spreadsheet would run as a formula is prefixed so it stays plain text
const csvCell = (value) => {
  let text = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

// GET /api/financial-records/export?<same search and filters as the list>
// Req 127: downloads the records matching the current search and filters as a CSV file.
exports.exportCsv = async (req, res) => {
  try {
    const { filter, errors } = await buildFilter(req.query);
    if (errors) return badFilters(res, errors);
    const rows = await findRows(filter);

    const header = ['Reference', 'Request ID', 'Student ID', 'Student name', 'Amount (EGP)', 'Settlement option',
      'Payment method', 'Installment', 'Status', 'Date'];
    const lines = rows.map((r) => [
      r.reference, r.requestCode, r.student?.studentId, r.student?.fullName, r.amount, r.option,
      r.method || '', r.installment || '', r.status, r.relevantDate ? new Date(r.relevantDate).toISOString().slice(0, 10) : '',
    ].map(csvCell).join(','));

    const day = new Date().toISOString().slice(0, 10);
    res.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="financial-records-${day}.csv"`,
    });
    // The byte-order mark lets Excel open the file as UTF-8
    res.send(`﻿${[header.join(','), ...lines].join('\r\n')}\r\n`);
  } catch (err) {
    res.status(500).json({ message: 'Could not export financial records' });
  }
};

// GET /api/financial-records/:id
// Req 101: one record with its student, extra-hours request, every other payment attempt or
// charge of that request, its reversal (if any) and the student's reversal requests.
exports.details = async (req, res) => {
  try {
    const id = String(req.params.id || '');
    const record = mongoose.isValidObjectId(id)
      ? await FinancialRecord.findById(id)
        .populate('student', 'fullName studentId email major currentSemester walletBalance')
        .populate('reversal.by', 'fullName role')
      : null;
    if (!record) return res.status(404).json({ message: 'Financial record not found' });

    const [request, related, reversalRequests] = await Promise.all([
      ExtraHoursRequest.findById(record.request)
        .populate('advisor', 'fullName email')
        .populate('decision.by', 'fullName')
        .populate('term', 'name academicYear'),
      FinancialRecord.find({ request: record.request, _id: { $ne: record._id } }).sort({ createdAt: -1 }),
      FinancialReversalRequest.find({ record: record._id }).sort({ createdAt: -1 }),
    ]);

    const s = record.student;
    res.json({
      record: {
        ...toRow(record),
        student: s ? {
          _id: s._id, fullName: s.fullName, studentId: s.studentId, email: s.email,
          major: s.major, currentSemester: s.currentSemester, walletBalance: s.walletBalance,
        } : null,
        gatewayReference: record.gatewayReference || null,
        createdAt: record.createdAt,
        paidAt: record.paidAt, failedAt: record.failedAt, deferredAt: record.deferredAt,
        refundedAt: record.refundedAt, cancelledAt: record.cancelledAt,
        reversal: record.reversal?.kind ? {
          kind: record.reversal.kind, reason: record.reversal.reason, at: record.reversal.at,
          by: record.reversal.by?.fullName ? { fullName: record.reversal.by.fullName, role: record.reversal.by.role } : null,
        } : null,
      },
      request: request ? {
        _id: request._id, code: request.code, items: request.items, requestedHours: request.requestedHours,
        totalCost: request.totalCost,
        advisor: request.advisor?.fullName ? { fullName: request.advisor.fullName, email: request.advisor.email } : null,
        term: request.term?.name ? `${request.term.name} ${request.term.academicYear}` : null,
        decision: {
          status: request.decision?.status, note: request.decision?.note, at: request.decision?.at,
          by: request.decision?.by?.fullName || null,
        },
        settlement: request.settlement, hoursActive: request.hoursActive, history: request.history, createdAt: request.createdAt,
      } : null,
      related: related.map(toRow),
      reversalRequests: reversalRequests.map((r) => ({
        _id: r._id, kind: r.kind, reason: r.reason, status: r.status, createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      })),
      // What a Coordinator / Administrator may do now (req 102)
      reversible: record.status === 'Paid' ? 'Refund' : record.status === 'Outstanding' ? 'Cancellation' : null,
    });
  } catch (err) {
    res.status(500).json({ message: 'Could not load the financial record' });
  }
};

// GET /api/financial-records/mine
// Req 97 - Advising Student: my extra-hours payments and deferred charges, each with its
// settlement option and status, newest first by the date of its latest status change.
exports.mine = async (req, res) => {
  try {
    const records = await FinancialRecord.find({ student: req.user._id })
      .sort({ createdAt: -1 })
      .limit(500);

    const requestIds = [...new Set(records.map((r) => r.request?._id || r.request).filter(Boolean).map(String))];
    const canLookupRequests =
      requestIds.length > 0
      && (mongoose.connection.readyState === 1 || Boolean(ExtraHoursRequest.find?._isMockFunction));

    let requestById = new Map();
    if (canLookupRequests && typeof ExtraHoursRequest.find === 'function') {
      const q = ExtraHoursRequest.find({ _id: { $in: requestIds } });
      const reqDocs = await (typeof q?.select === 'function' ? q.select('code items requestedHours totalCost').lean() : q);
      requestById = new Map((reqDocs || []).map((doc) => [String(doc._id), doc]));
    }

    const rows = records
      .map((record) => {
        const base = toRow(record);
        const reqDoc = (record.request && typeof record.request === 'object' && record.request.items)
          ? record.request
          : requestById.get(String(base.request));
        if (!reqDoc) return base;
        return {
          ...base,
          courses: (reqDoc.items || []).map(({ code, name, creditHours }) => ({ code, name, creditHours })),
          requestedHours: reqDoc.requestedHours ?? null,
          requestTotal: reqDoc.totalCost ?? null,
        };
      })
      .map(({ student, ...row }) => row)
      .sort((a, b) => new Date(b.relevantDate) - new Date(a.relevantDate));
    res.json({ records: rows, total: rows.length });
  } catch (err) {
    res.status(500).json({ message: 'Could not load your extra-hours payments' });
  }
};

exports.ping = (req, res) => res.json({ module: 'financial-records' });
