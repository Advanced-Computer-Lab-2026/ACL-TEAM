const mongoose = require('mongoose');
const User = require('../models/User');
const ROLES = require('../constants/roles');

const studentRoles = [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT];
const searchFields = ['studentId', 'fullName', 'email'];
const filterFields = {
	studentType: 'role',
	major: 'major',
	academicStanding: 'academicStanding',
	workflowStatus: 'workflowStatus',
	blockingStep: 'blockingStep',
};

function escapeRegExp(value) {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function distinctStrings(values) {
	return [...new Set(values.filter((value) => typeof value === 'string' && value.trim()))]
		.sort((left, right) => left.localeCompare(right));
}

exports.list = async (req, res) => {
	const query = { role: { $in: studentRoles } };
	const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
	const searchTerms = search.split(',').map((term) => term.trim()).filter(Boolean);

	if (searchTerms.length === 1) {
		const pattern = new RegExp(escapeRegExp(searchTerms[0]), 'i');
		query.$or = searchFields.map((field) => ({ [field]: pattern }));
	} else if (searchTerms.length > 1) {
		query.$and = searchTerms.map((term) => {
			const pattern = new RegExp(escapeRegExp(term), 'i');
			return { $or: searchFields.map((field) => ({ [field]: pattern })) };
		});
	}

	for (const [filter, field] of Object.entries(filterFields)) {
		const value = typeof req.query[filter] === 'string' ? req.query[filter].trim() : '';
		if (!value) continue;
		if (filter === 'studentType') {
			if (!studentRoles.includes(value)) return res.status(400).json({ message: 'Invalid student type filter' });
			query[field] = value;
		} else {
			query[field] = new RegExp(escapeRegExp(value), 'i');
		}
	}

	const semester = typeof req.query.currentSemester === 'string' ? req.query.currentSemester.trim() : '';
	if (semester) {
		if (!/^\d+$/.test(semester) || Number(semester) < 1) {
			return res.status(400).json({ message: 'Invalid current semester filter' });
		}
		query.currentSemester = Number(semester);
	}

	const accountStatus = typeof req.query.accountStatus === 'string' ? req.query.accountStatus.trim() : '';
	if (accountStatus) {
		if (!['active', 'inactive'].includes(accountStatus)) {
			return res.status(400).json({ message: 'Invalid account status filter' });
		}
		query.isActive = accountStatus === 'active';
	}

	const advisor = typeof req.query.advisor === 'string' ? req.query.advisor.trim() : '';
	if (advisor) {
		if (!mongoose.Types.ObjectId.isValid(advisor)) {
			return res.status(400).json({ message: 'Invalid advisor filter' });
		}
		query.advisor = advisor;
	}

	try {
		const studentsQuery = User.find(query)
			.select('studentId fullName email role major currentSemester academicStanding advisor workflowStatus blockingStep isActive updatedAt')
			.populate('advisor', 'fullName email')
			.sort({ fullName: 1 })
			.lean();
		const advisorsQuery = User.find({ role: ROLES.ADVISOR })
			.select('fullName email')
			.sort({ fullName: 1 })
			.lean();
		const optionFields = ['major', 'currentSemester', 'academicStanding', 'workflowStatus', 'blockingStep'];
		const optionQueries = optionFields.map((field) => User.distinct(field, { role: { $in: studentRoles } }));

		const [students, advisors, ...options] = await Promise.all([studentsQuery, advisorsQuery, ...optionQueries]);
		return res.json({
			students,
			filterOptions: {
				studentTypes: studentRoles,
				advisors,
				majors: distinctStrings(options[0]),
				currentSemesters: [...new Set(options[1].filter(Number.isInteger))].sort((a, b) => a - b),
				academicStandings: distinctStrings(options[2]),
				workflowStatuses: distinctStrings(options[3]),
				blockingSteps: distinctStrings(options[4]),
				accountStatuses: ['active', 'inactive'],
			},
		});
	} catch (err) {
		console.error('Could not load students:', err.message);
		return res.status(500).json({ message: 'Could not load students' });
	}
};

exports.ping = (req, res) => res.json({ module: 'students' });
