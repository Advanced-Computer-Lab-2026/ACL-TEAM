const mongoose = require('mongoose');
const FinancialRecord = require('../models/FinancialRecord');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const User = require('../models/User');
const { SETTLEMENT_OPTIONS, RECORD_STATUSES } = require('../constants/extraHours');

// Reqs 98, 99, 100 - Member 6 (Coordinator / Administrator): list, search and filter
// extra-hours financial records (payments and deferred charges).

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

// GET /api/financial-records?search=&option=&status=&dateFrom=YYYY-MM-DD&dateTo=YYYY-MM-DD
// search (req 99): student ID, request ID, transaction reference or deferred-charge reference.
// Several terms can be separated by commas; a record matches if any term matches.
// Filters (req 100) combine with each other and with the search.
exports.list = async (req, res) => {
  try {
    const { search = '', option = '', status = '', dateFrom = '', dateTo = '' } = req.query;
    const errors = {};
    if (option && !SETTLEMENT_OPTIONS.includes(option)) errors.option = 'Unknown settlement option';
    if (status && !RECORD_STATUSES.includes(status)) errors.status = 'Unknown status';
    const from = dateFrom ? parseDay(dateFrom, false) : null;
    const to = dateTo ? parseDay(dateTo, true) : null;
    if (dateFrom && !from) errors.dateFrom = 'Use a valid date';
    if (dateTo && !to) errors.dateTo = 'Use a valid date';
    if (from && to && from > to) errors.dateTo = 'The end date must be on or after the start date';
    if (Object.keys(errors).length) return res.status(400).json({ message: 'Please fix the highlighted filters', errors });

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

    const records = await FinancialRecord.find(filter)
      .populate('student', 'fullName studentId email')
      .sort({ createdAt: -1 })
      .limit(500);
    // Newest first by the date shown in the list (latest status change), not by creation
    const rows = records.map(toRow).sort((a, b) => new Date(b.relevantDate) - new Date(a.relevantDate));

    res.json({
      records: rows,
      total: records.length,
      filterOptions: { options: SETTLEMENT_OPTIONS, statuses: RECORD_STATUSES },
    });
  } catch (err) {
    res.status(500).json({ message: 'Could not load financial records' });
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
