const mongoose = require('mongoose');
const User = require('../models/User');
const Course = require('../models/Course');
const CourseRegistration = require('../models/CourseRegistration');
const AdvisingScheduleDraft = require('../models/AdvisingScheduleDraft');
const ROLES = require('../constants/roles');
const { buildAdvisingStudentSummary } = require('../utils/advisingStudentSummary');
const { workflowFor, loadWork } = require('../services/pendingWorkService');
const { ADVISING_REASONS } = require('../constants/advising');

// Req 50: the list shows advising students only. An advisor can still open any student's record.
const listRoles = [ROLES.ADVISING_STUDENT];
const studentRoles = [ROLES.ADVISING_STUDENT, ROLES.NORMAL_STUDENT];
const searchFields = ['studentId', 'fullName', 'email'];
const filterFields = {
	major: 'major',
	scheduleStatus: 'scheduleStatus',
	pendingRequestType: 'pendingRequestType',
};

function escapeRegExp(value) {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function distinctStrings(values) {
	return [...new Set(values.filter((value) => typeof value === 'string' && value.trim()))]
		.sort((left, right) => left.localeCompare(right));
}

exports.list = async (req, res) => {
	const query = { role: { $in: listRoles } };
	const advisingReasonFilter = typeof req.query.advisingReason === 'string' ? req.query.advisingReason.trim() : '';
	const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
	const searchTerms = search.split(',').map((term) => term.trim()).filter(Boolean);

	if (searchTerms.length === 1) {
		const searchPattern = new RegExp(escapeRegExp(searchTerms[0]), 'i');
		query.$or = searchFields.map((field) => ({ [field]: searchPattern }));
	} else if (searchTerms.length > 1) {
		query.$and = searchTerms.map((term) => {
			const searchPattern = new RegExp(escapeRegExp(term), 'i');
			return { $or: searchFields.map((field) => ({ [field]: searchPattern })) };
		});
	}

	for (const [filter, field] of Object.entries(filterFields)) {
		const value = typeof req.query[filter] === 'string' ? req.query[filter].trim() : '';
		if (value) query[field] = new RegExp(escapeRegExp(value), 'i');
	}

	const advisorFilter = typeof req.query.advisor === 'string' ? req.query.advisor : '';
	if (advisorFilter === 'mine') {
		query.advisor = req.user._id;
	} else if (advisorFilter) {
		if (!mongoose.Types.ObjectId.isValid(advisorFilter)) {
			return res.status(400).json({ message: 'Invalid advisor filter' });
		}
		query.advisor = advisorFilter;
	}

	try {
		const studentQuery = User.find(query)
			.select('studentId fullName email role faculty major gpa academicStanding currentSemester advisor advisingReason transferOrigin scheduleStatus pendingRequestType workflowStatus blockingStep updatedAt')
			.populate('advisor', 'fullName email')
			.sort({ fullName: 1 })
			.lean();
		const advisorQuery = User.find({ role: ROLES.ADVISOR })
			.select('fullName email')
			.sort({ fullName: 1 })
			.lean();
		const metadataFields = Object.keys(filterFields);
		const metadataQuery = metadataFields.map((field) =>
			User.distinct(field, { role: { $in: listRoles } })
		);

		const [rawStudents, advisors, ...metadata] = await Promise.all([
			studentQuery,
			advisorQuery,
			...metadataQuery,
		]);
		let students = rawStudents;
		if (rawStudents.length) {
			const studentIds = rawStudents.map((student) => student._id);
			const courseQueries = [...new Map(rawStudents
				.filter((student) => student.faculty && student.major)
				.map((student) => [`${student.faculty}:${student.major}`, { faculty: student.faculty, majors: student.major }])
			).values()];
			const [registrations, courses, drafts, workOf] = await Promise.all([
				CourseRegistration.find({ student: { $in: studentIds } })
					.populate({ path: 'offering', populate: { path: 'course', select: 'code name' } })
					.populate('term', 'termStart')
					.lean(),
				courseQueries.length
					? Course.find({ $or: courseQueries }).select('code name type recommendedSemester recommendedSemesterByMajor faculty majors').lean()
					: Promise.resolve([]),
				AdvisingScheduleDraft.find({ student: { $in: studentIds } }).lean(),
				workflowFor(studentIds),
			]);
			const registrationsByStudent = new Map();
			for (const registration of registrations) {
				const key = String(registration.student);
				if (!registrationsByStudent.has(key)) registrationsByStudent.set(key, []);
				registrationsByStudent.get(key).push(registration);
			}
			const draftsByStudent = new Map(drafts.map((draft) => [String(draft.student), draft]));
			students = rawStudents.map((student) => {
				const summary = buildAdvisingStudentSummary({
					...student,
					advisingScheduleDraft: draftsByStudent.get(String(student._id)),
				}, courses.filter((course) => course.faculty === student.faculty && (course.majors || []).includes(student.major)),
				registrationsByStudent.get(String(student._id)) || []);
				return {
					...student,
					studentType: student.role,
					advisingReason: summary.advisingReason,
					scheduleStatus: summary.scheduleStatus,
					...workOf.get(String(student._id)),
					standardCreditHourAllowance: summary.standardCreditHourAllowance,
					creditHourAllowance: summary.creditHourAllowance,
					bachelorProjectEligible: summary.bachelorProjectEligible,
				};
			});
		}
		if (advisingReasonFilter) {
			const reasonPattern = new RegExp(escapeRegExp(advisingReasonFilter), 'i');
			students = students.filter((student) => reasonPattern.test(student.advisingReason || ''));
		}

		return res.json({
			students,
			filterOptions: {
				advisors,
				majors: distinctStrings(metadata[0]),
				advisingReasons: ADVISING_REASONS,
				scheduleStatuses: distinctStrings(metadata[1]),
				pendingRequestTypes: distinctStrings(metadata[2]),
			},
		});
	} catch (err) {
		console.error('Could not load advising students:', err.message);
		return res.status(500).json({ message: 'Could not load advising students' });
	}
};

// Fields an advisor may see on the details page. A positive list, so password hashes
// and any other private fields on the User document are never sent.
const detailFields = [
	'studentId', 'fullName', 'email', 'role', 'faculty', 'major', 'gpa', 'academicStanding', 'studyGroup',
	'currentSemester', 'enrollmentStatus', 'advisor', 'advisingReason', 'transferOrigin',
	'scheduleStatus', 'pendingRequestType', 'workflowStatus', 'blockingStep',
	'advisorHistory', 'createdAt', 'updatedAt',
].join(' ');

// GET /api/<advisor-students>/:id - open one advising student's details from the results list.
exports.get = async (req, res) => {
	if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
		return res.status(400).json({ message: 'Invalid student id' });
	}

	try {
		const student = await User.findOne({ _id: req.params.id, role: { $in: studentRoles } })
			.select(detailFields)
			.populate('advisor', 'fullName email')
			.populate('advisorHistory.from advisorHistory.to advisorHistory.changedBy', 'fullName')
			.lean();

		if (!student) return res.status(404).json({ message: 'Student not found' });

		const [registrations, courses, advisingScheduleDraft, workOf] = await Promise.all([
			CourseRegistration.find({ student: student._id })
			.populate({ path: 'offering', populate: { path: 'course', select: 'code name' } })
			.populate('term', 'termStart')
			.lean(),
			Course.find({ faculty: student.faculty, majors: student.major })
			.select('code name type recommendedSemester recommendedSemesterByMajor')
			.lean(),
			AdvisingScheduleDraft.findOne({ student: student._id }).lean(),
			workflowFor([student._id]),
		]);
		const summary = buildAdvisingStudentSummary({ ...student, advisingScheduleDraft }, courses, registrations);
		student.advisorHistory = (student.advisorHistory || []).slice().reverse(); // newest first
		student.studentType = student.role;
		student.advisingReason = summary.advisingReason;
		student.scheduleStatus = summary.scheduleStatus;
		Object.assign(student, workOf.get(String(student._id)));
		student.standardCreditHourAllowance = summary.standardCreditHourAllowance;
		student.creditHourAllowance = summary.creditHourAllowance;
		student.bachelorProjectEligible = summary.bachelorProjectEligible;
		student.bachelorProjectSemester = advisingScheduleDraft?.bachelorProject?.semester || null;
		return res.json(student);
	} catch (err) {
		console.error('Could not load the advising student:', err.message);
		return res.status(500).json({ message: 'Could not load the student' });
	}
};

// GET /api/advisor-students/summary - Advisor overview of their own assigned students:
// academic standing, current semester, GPA, workflow status, and pending advising tasks.
exports.assignedSummary = async (req, res) => {
	try {
		const rawStudents = await User.find({ role: ROLES.ADVISING_STUDENT, advisor: req.user._id })
			.select('studentId fullName email major gpa academicStanding currentSemester scheduleStatus workflowStatus blockingStep')
			.sort({ fullName: 1 })
			.lean();

		if (!rawStudents.length) {
			return res.json({
				summary: { totalAssigned: 0, onProbation: 0, withPendingTasks: 0, totalPendingTasks: 0 },
				students: [],
			});
		}

		const { rows } = await loadWork({ _id: { $in: rawStudents.map((s) => s._id) } });
		const workById = new Map(rows.map((row) => [String(row._id), row]));

		const students = rawStudents.map((student) => {
			const work = workById.get(String(student._id));
			const pendingTasks = (work?.requests || [])
				.filter((item) => item.pending)
				.map((item) => ({
					type: item.type,
					label: item.label,
					status: item.status,
					description: item.description,
				}));
			return {
				_id: student._id,
				studentId: student.studentId,
				fullName: student.fullName,
				email: student.email,
				major: student.major || null,
				academicStanding: student.academicStanding || (Number(student.gpa) >= 3.7 ? 'Probation' : 'Good Standing'),
				currentSemester: student.currentSemester ?? null,
				gpa: student.gpa != null ? Number(student.gpa) : null,
				workflowStatus: work?.workflowStatus || student.workflowStatus || 'Not Started',
				blockingStep: work?.blockingStep || student.blockingStep || null,
				pendingTasks,
				pendingTaskCount: pendingTasks.length,
			};
		});

		const onProbation = students.filter((s) => s.academicStanding === 'Probation').length;
		const withPendingTasks = students.filter((s) => s.pendingTaskCount > 0 || Boolean(s.blockingStep)).length;
		const totalPendingTasks = students.reduce((sum, s) => sum + s.pendingTaskCount, 0);

		return res.json({
			summary: {
				totalAssigned: students.length,
				onProbation,
				withPendingTasks,
				totalPendingTasks,
			},
			students,
		});
	} catch (err) {
		console.error('Could not load assigned students summary:', err.message);
		return res.status(500).json({ message: 'Could not load assigned students summary' });
	}
};

exports.ping = (req, res) => res.json({ module: 'advisorStudents' });