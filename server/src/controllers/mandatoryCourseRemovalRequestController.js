const mongoose = require('mongoose');
const User = require('../models/User');
const Course = require('../models/Course');
const CourseOffering = require('../models/CourseOffering');
const CourseRegistration = require('../models/CourseRegistration');
const MandatoryCourseRemovalRequest = require('../models/MandatoryCourseRemovalRequest');
const AdvisingScheduleDraft = require('../models/AdvisingScheduleDraft');
const ROLES = require('../constants/roles');
const { REMOVAL_REASON_TYPES } = require('../constants/advising');
const { mandatoryCourseCandidates } = require('../utils/mandatoryCourseCandidates');
const { notifyCoordinators } = require('../services/notificationService');

function escapeRegExp(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function loadRegistrations(studentId) {
  return CourseRegistration.find({ student: studentId })
    .populate({ path: 'offering', populate: { path: 'course', select: 'code name creditHours' } })
    .populate('term', 'termStart termEnd academicYear name')
    .lean();
}

exports.list = async (req, res) => {
  const query = {};
  const search = String(req.query.search || '').trim();
  try {
    if (search) {
      const terms = search.split(',').map((term) => term.trim()).filter(Boolean);
      query.$and = [];
      for (const term of terms) {
        const pattern = new RegExp(escapeRegExp(term), 'i');
        const [students, advisors, courses] = await Promise.all([
          User.find({ role: ROLES.ADVISING_STUDENT, $or: [{ studentId: pattern }, { fullName: pattern }, { email: pattern }] }).select('_id').lean(),
          User.find({ role: ROLES.ADVISOR, $or: [{ fullName: pattern }, { email: pattern }] }).select('_id').lean(),
          Course.find({ code: pattern }).select('_id').lean(),
        ]);
        query.$and.push({ $or: [
          { student: { $in: students.map((user) => user._id) } },
          { advisor: { $in: advisors.map((user) => user._id) } },
          { course: { $in: courses.map((course) => course._id) } },
          { courseCode: pattern },
          { reason: pattern },
          { reasonType: pattern },
          { status: pattern },
        ] });
      }
    }

    const advisor = String(req.query.advisor || '').trim();
    if (advisor && !mongoose.Types.ObjectId.isValid(advisor)) {
      return res.status(400).json({ message: 'Invalid advisor filter' });
    }
    if (advisor) query.advisor = advisor;
    const status = String(req.query.status || '').trim();
    if (status && !['Pending', 'Approved', 'Rejected'].includes(status)) {
      return res.status(400).json({ message: 'Invalid request status filter' });
    }
    if (status) query.status = status;
    const dateFrom = req.query.dateFrom ? new Date(req.query.dateFrom) : null;
    const dateTo = req.query.dateTo ? new Date(req.query.dateTo) : null;
    if ((req.query.dateFrom && Number.isNaN(dateFrom.getTime()))
      || (req.query.dateTo && Number.isNaN(dateTo.getTime()))) {
      return res.status(400).json({ message: 'Invalid submission date filter' });
    }
    if (dateFrom && dateTo && dateFrom > dateTo) {
      return res.status(400).json({ message: 'Start date must not be after end date' });
    }
    if (dateFrom || dateTo) {
      query.submittedAt = {};
      if (dateFrom) query.submittedAt.$gte = dateFrom;
      if (dateTo) {
        const inclusiveEnd = new Date(dateTo);
        inclusiveEnd.setUTCHours(23, 59, 59, 999);
        query.submittedAt.$lte = inclusiveEnd;
      }
    }

    const requests = await MandatoryCourseRemovalRequest.find(query)
      .populate('student', 'studentId fullName email advisor')
      .populate('advisor', 'fullName email')
      .populate('course', 'code name')
      .populate('reviewedBy', 'fullName email')
      .sort({ submittedAt: -1 })
      .lean();

    const advisors = await User.find({ role: ROLES.ADVISOR })
      .select('fullName email role')
      .sort({ fullName: 1 })
      .lean();

    res.json({ requests, filterOptions: { advisors, statuses: ['Pending', 'Approved', 'Rejected'] } });
  } catch (error) {
    console.error('Could not load mandatory-course removal requests:', error.message);
    res.status(500).json({ message: 'Could not load mandatory-course removal requests' });
  }
};

exports.create = async (req, res) => {
  try {
    const studentId = String(req.body.studentId || '').trim();
    const courseCode = String(req.body.courseCode || '').trim();
    const reasonType = String(req.body.reasonType || '').trim();
    const typedRelatedCode = String(req.body.relatedCourseCode || '').trim();
    const reason = String(req.body.reason || '').trim();
    if (!studentId || !courseCode || !reason || !REMOVAL_REASON_TYPES.includes(reasonType)) {
      return res.status(400).json({ message: 'Student, course, valid reason type, and explanation are required' });
    }

    const student = mongoose.Types.ObjectId.isValid(studentId)
      ? await User.findById(studentId).select('_id role advisor fullName studentId faculty major').lean()
      : await User.findOne({ studentId }).select('_id role advisor fullName studentId faculty major').lean();
    if (!student || student.role !== ROLES.ADVISING_STUDENT
      || (req.user.role === ROLES.ADVISOR && String(student.advisor) !== String(req.user._id))) {
      return res.status(404).json({ message: 'Assigned advising student not found' });
    }
    // Codes match whatever case is typed, and are saved as the catalogue spells them.
    const byCode = (code) => Course.findOne({ code: new RegExp(`^${escapeRegExp(code)}$`, 'i') }).select('_id code name').lean();
    const course = await byCode(courseCode);
    if (!course) return res.status(404).json({ message: 'Course not found' });
    const [registrations, catalogCourses] = await Promise.all([
      loadRegistrations(student._id),
      student.faculty && student.major
        ? Course.find({ faculty: student.faculty, majors: student.major })
          .select('code name type creditHours')
          .lean()
        : Promise.resolve([]),
    ]);
    const approvedRequests = await MandatoryCourseRemovalRequest.find({
      student: student._id,
      status: 'Approved',
    }).select('courseCode').lean();
    if (!mandatoryCourseCandidates(
      catalogCourses,
      registrations,
      new Date(),
      approvedRequests.map((item) => item.courseCode)
    ).some((candidate) => candidate.code === course.code)) {
      return res.status(400).json({ message: 'The selected course is not currently a mandatory-course candidate' });
    }

    const request = await MandatoryCourseRemovalRequest.create({
      student: student._id,
      advisor: req.user._id,
      course: course._id,
      courseCode: course.code,
      reasonType,
      relatedCourseCode: typedRelatedCode ? (await byCode(typedRelatedCode))?.code || typedRelatedCode.toUpperCase() : '',
      reason,
      status: 'Pending',
    });

    await notifyCoordinators('course_removal', student, { entityId: request._id, detail: course.code });
    res.status(201).json({ message: 'Mandatory-course removal request submitted.', request });
  } catch (error) {
    console.error('Could not submit the mandatory-course removal request:', error.message);
    res.status(500).json({ message: 'Could not submit the mandatory-course removal request' });
  }
};

exports.get = async (req, res) => {
  try {
    const request = await MandatoryCourseRemovalRequest.findById(req.params.id)
      .populate('student', 'studentId fullName email advisor')
      .populate('advisor', 'fullName email')
      .populate('course', 'code name')
      .populate('reviewedBy', 'fullName email')
      .lean();
    if (!request) return res.status(404).json({ message: 'Request not found' });
    if (req.user.role === ROLES.ADVISOR && String(request.advisor?._id || request.advisor) !== String(req.user._id)) {
      return res.status(404).json({ message: 'Request not found' });
    }
    res.json(request);
  } catch (error) {
    res.status(400).json({ message: 'Invalid request id' });
  }
};

exports.decide = async (req, res) => {
  try {
    const status = String(req.body.status || '').trim();
    const responseNote = String(req.body.responseNote || '').trim();
    if (!['Approved', 'Rejected'].includes(status)) {
      return res.status(400).json({ message: 'Status must be Approved or Rejected' });
    }

    const request = await MandatoryCourseRemovalRequest.findById(req.params.id);
    if (!request) return res.status(404).json({ message: 'Request not found' });
    if (request.status !== 'Pending') {
      return res.status(409).json({ message: 'This request has already been decided' });
    }

    request.status = status;
    request.responseNote = responseNote || (status === 'Approved' ? 'Approved by coordinator.' : 'Rejected by coordinator.');
    request.reviewedBy = req.user._id;
    request.reviewedAt = new Date();
    await request.save();

    if (status === 'Approved') {
      const offeringIds = await CourseOffering.find({ course: request.course }).distinct('_id');
      await CourseRegistration.updateMany(
        { student: request.student, offering: { $in: offeringIds } },
        { $set: { 'removalApproval.approved': true, 'removalApproval.approvedBy': req.user._id, 'removalApproval.approvedAt': new Date(), 'removalApproval.reason': request.responseNote } }
      );
      await AdvisingScheduleDraft.updateOne(
        { student: request.student, status: { $ne: 'Processed' } },
        { $pull: { courses: { courseCode: request.courseCode } } }
      );
    }

    res.json({ message: `Request ${status.toLowerCase()} and recorded.`, request });
  } catch (error) {
    console.error('Could not update the mandatory-course removal request:', error.message);
    res.status(500).json({ message: 'Could not update the request' });
  }
};
