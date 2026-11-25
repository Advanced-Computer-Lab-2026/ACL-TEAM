const User = require('../models/User');
const ROLES = require('../constants/roles');
const { workflowFor } = require('../services/pendingWorkService');

const isStudent = (role) =>
  role === ROLES.NORMAL_STUDENT || role === ROLES.ADVISING_STUDENT;

// GET /api/users/profile – returns the authenticated user's profile.
// Standard fields are always included; student-only and advising-only
// fields are appended based on the role stored in req.user.
exports.getProfile = async (req, res) => {
  try {
    const query = User.findById(req.user._id);

    // If the student has an assigned advisor, populate it
    if (isStudent(req.user.role)) {
      query.populate('advisor', 'fullName email');
    }

    const user = await query;
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Base payload every role receives
    const profile = {
      id: user._id,
      fullName: user.fullName,
      email: user.email,
      role: user.role,
      isActive: user.isActive,
      createdAt: user.createdAt,
    };

    // Append student-specific fields
    if (isStudent(user.role)) {
      // The derived status, the same one staff see, never the stored User fields.
      const work = (await workflowFor([user._id])).get(String(user._id)) || {};
      Object.assign(profile, {
        studentId: user.studentId,
        faculty: user.faculty,
        major: user.major,
        gpa: user.gpa,
        studyGroup: user.studyGroup,
        currentSemester: user.currentSemester,
        academicStanding: user.academicStanding,
        enrollmentStatus: user.enrollmentStatus,
        advisor: user.advisor, // populated { _id, fullName, email } or null
        workflowStatus: work.workflowStatus,
        blockingStep: work.blockingStep,
      });
    }

    // Advising Students additionally see their wallet balance
    if (user.role === ROLES.ADVISING_STUDENT) {
      profile.walletBalance = user.walletBalance;
    }

    return res.json(profile);
  } catch (err) {
    console.error('Get profile failed:', err.message);
    return res.status(500).json({ message: 'Could not load profile' });
  }
};

exports.ping = (req, res) => res.json({ module: 'users' });
