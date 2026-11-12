const router = require('express').Router();
const mongoose = require('mongoose');
const Draft = require('../models/AdvisingScheduleDraft');
const User = require('../models/User');
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');
const streamHistoryCsv = require('../utils/scheduleHistoryCsv');

router.use(protect, authorize(ROLES.COORDINATOR, ROLES.ADMINISTRATOR));

async function history(req, res, exportCsv = false) {
  try {
    const { action = '', search = '', from = '', to = '', page = '1' } = req.query;
    if (![action, search, from, to, page].every((value) => typeof value === 'string')
      || (action && !['processed', 'reopened'].includes(action))
      || !/^[1-9]\d{0,5}$/.test(page) || search.length > 200) {
      return res.status(400).json({ message: 'Invalid history filters' });
    }
    const validDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value)
      && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
    if ((from && !validDate(from)) || (to && !validDate(to)) || (from && to && from > to)) {
      return res.status(400).json({ message: 'Enter a valid date range' });
    }
    let student = null;
    if (req.params.studentId) {
      const key = req.params.studentId.trim();
      const lookup = /^[a-f\d]{24}$/i.test(key) ? { _id: new mongoose.Types.ObjectId(key) }
        : key.includes('@') ? { email: key.toLowerCase() } : { studentId: key };
      student = await User.findOne({ ...lookup, role: ROLES.ADVISING_STUDENT })
        .select('_id studentId fullName').lean();
      if (!student) return res.status(404).json({ message: 'Advising student not found' });
    }
    const scope = student ? { student: student._id } : {};
    const filter = {};
    if (action) filter.action = action;
    if (from || to) filter.occurredAt = {
      ...(from ? { $gte: new Date(`${from}T00:00:00.000Z`) } : {}),
      ...(to ? { $lte: new Date(`${to}T23:59:59.999Z`) } : {}),
    };
    if (search.trim()) {
      const regex = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = ['studentId', 'studentName', 'staff.fullName', 'staff.email']
        .map((key) => ({ [key]: { $regex: regex, $options: 'i' } }));
    }
    const pipeline = [
      { $match: scope }, { $unwind: '$lifecycleHistory' },
      { $replaceRoot: { newRoot: { $mergeObjects: ['$lifecycleHistory', { student: '$student', legacy: false }] } } },
      // Preserve earlier workflow events without inventing historical versions or
      // identity snapshots. Their available account details are labelled in the UI.
      { $unionWith: { coll: 'workflowactions', pipeline: [
        { $match: { ...scope, kind: 'processing', scheduleHistoryRecorded: { $ne: true } } },
        { $lookup: { from: 'users', localField: 'student', foreignField: '_id', as: 'studentAccount' } },
        { $unwind: '$studentAccount' },
        { $match: { 'studentAccount.role': ROLES.ADVISING_STUDENT } },
        { $lookup: { from: 'users', localField: 'actor', foreignField: '_id', as: 'actorAccount' } },
        { $unwind: { path: '$actorAccount', preserveNullAndEmptyArrays: true } },
        { $project: { _id: 1, student: 1, action: '$state', occurredAt: '$createdAt', legacy: { $literal: true },
          studentId: '$studentAccount.studentId', studentName: '$studentAccount.fullName',
          scheduleVersion: { $literal: null }, reason: { $literal: '' },
          staff: { id: '$actor', fullName: '$actorAccount.fullName', email: '$actorAccount.email', role: '$actorAccount.role' },
        } },
      ] } },
      { $match: filter },
    ];
    if (exportCsv) {
      const scopeName = student ? String(student.studentId || student._id).replace(/[^a-z\d-]/gi, '') : 'all-students';
      const filename = `schedule-history-${scopeName}-${new Date().toISOString().slice(0, 10)}.csv`;
      const cursor = Draft.aggregate([...pipeline, { $sort: { occurredAt: -1, _id: -1 } }]).allowDiskUse(true).cursor({ batchSize: 200 });
      return await streamHistoryCsv(res, cursor, filename);
    }
    const [result] = await Draft.aggregate([
      ...pipeline,
      { $facet: {
        total: [{ $count: 'count' }],
        entries: [{ $sort: { occurredAt: -1, _id: -1 } }, { $skip: (Number(page) - 1) * 20 }, { $limit: 20 }],
      } },
    ]);
    return res.json({ student, entries: result.entries, total: result.total[0]?.count || 0, page: Number(page), pageSize: 20 });
  } catch (error) {
    console.error('Could not load schedule history:', error.message);
    if (res.headersSent) return res.destroy(error);
    return res.status(500).json({ message: 'Could not load schedule history' });
  }
}

router.get('/', (req, res) => history(req, res));
router.get('/student/:studentId', (req, res) => history(req, res));
router.get('/export', (req, res) => history(req, res, true));
router.get('/student/:studentId/export', (req, res) => history(req, res, true));
module.exports = router;
