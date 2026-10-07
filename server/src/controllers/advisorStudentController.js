const mongoose = require('mongoose');
const User = require('../models/User');
const ROLES = require('../constants/roles');

const searchFields = ['studentId', 'fullName', 'email'];
const filterFields = {
	major: 'major',
	advisingReason: 'advisingReason',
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
	const query = { role: ROLES.ADVISING_STUDENT };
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
			.select('studentId fullName email major advisor advisingReason scheduleStatus pendingRequestType workflowStatus blockingStep updatedAt')
			.populate('advisor', 'fullName email')
			.sort({ fullName: 1 })
			.lean();
		const advisorQuery = User.find({ role: ROLES.ADVISOR })
			.select('fullName email')
			.sort({ fullName: 1 })
			.lean();
		const metadataQuery = Object.keys(filterFields).map((field) =>
			User.distinct(field, { role: ROLES.ADVISING_STUDENT })
		);

		const [students, advisors, ...metadata] = await Promise.all([
			studentQuery,
			advisorQuery,
			...metadataQuery,
		]);

		return res.json({
			students,
			filterOptions: {
				advisors,
				majors: distinctStrings(metadata[0]),
				advisingReasons: distinctStrings(metadata[1]),
				scheduleStatuses: distinctStrings(metadata[2]),
				pendingRequestTypes: distinctStrings(metadata[3]),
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
	'studentId', 'fullName', 'email', 'faculty', 'major', 'gpa', 'academicStanding', 'studyGroup',
	'currentSemester', 'enrollmentStatus', 'advisor', 'advisingReason',
	'scheduleStatus', 'pendingRequestType', 'workflowStatus', 'blockingStep',
	'advisorHistory', 'createdAt', 'updatedAt',
].join(' ');

// GET /api/<advisor-students>/:id - open one advising student's details from the results list.
exports.get = async (req, res) => {
	if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
		return res.status(400).json({ message: 'Invalid student id' });
	}

	try {
		const student = await User.findOne({ _id: req.params.id, role: ROLES.ADVISING_STUDENT })
			.select(detailFields)
			.populate('advisor', 'fullName email')
			.populate('advisorHistory.from advisorHistory.to advisorHistory.changedBy', 'fullName')
			.lean();

		if (!student) return res.status(404).json({ message: 'Advising student not found' });

		student.advisorHistory = (student.advisorHistory || []).slice().reverse(); // newest first
		return res.json(student);
	} catch (err) {
		console.error('Could not load the advising student:', err.message);
		return res.status(500).json({ message: 'Could not load the student' });
	}
};

exports.ping = (req, res) => res.json({ module: 'advisorStudents' });