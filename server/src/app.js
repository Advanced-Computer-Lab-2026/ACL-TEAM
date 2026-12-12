const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors({
  origin: (origin, callback) => {
    const clientUrl = process.env.CLIENT_URL || 'http://localhost:5173';
    let allowedOrigin;
    try { allowedOrigin = new URL(clientUrl).origin; } catch { allowedOrigin = null; }
    callback(null, !origin || origin === allowedOrigin);
  },
  credentials: true, // The OAuth start request sets the browser-binding cookie.
}));
app.use(express.json());

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

// All route files are registered here up front, so nobody needs to edit this file.
app.use('/api/auth', require('./routes/auth'));
app.use('/api/users', require('./routes/users'));
app.use('/api/notifications', require('./routes/notifications'));
app.use('/api/advising-reminders', require('./routes/advisingReminders'));
app.use('/api/wallet', require('./routes/wallet'));
app.use('/api/students', require('./routes/students'));
app.use('/api/pending-work', require('./routes/pendingWork'));
app.use('/api/advisors', require('./routes/advisors'));
app.use('/api/terms', require('./routes/terms'));
app.use('/api/courses', require('./routes/courses'));
app.use('/api/advisor-students', require('./routes/advisorStudents'));
app.use('/api/offerings', require('./routes/offerings'));
app.use('/api/schedules', require('./routes/schedules'));
app.use('/api/history', require('./routes/history'));
app.use('/api/graduation-plans', require('./routes/graduationPlans'));
app.use('/api/schedule-history', require('./routes/scheduleHistory'));
app.use('/api/preferences', require('./routes/preferences'));
app.use('/api/advisor-assignments', require('./routes/advisorAssignments'));
app.use('/api/my-advisor', require('./routes/myAdvisor'));
app.use('/api/standard-schedule-groups', require('./routes/standardScheduleGroups'));
app.use('/api/schedule-swaps', require('./routes/scheduleSwaps'));
app.use('/api/transcripts', require('./routes/transcripts'));
app.use('/api/mandatory-course-removal-requests', require('./routes/mandatoryCourseRemovalRequests'));
app.use('/api/calendar', require('./routes/calendar'));
app.use('/api/financial-records', require('./routes/financialRecords'));
app.use('/api/extra-hours-requests', require('./routes/extraHoursRequests'));
app.use('/api/gpa-planner', require('./routes/gpaPlanner'));
app.use('/api/graduation-roadmap', require('./routes/graduationRoadmap'));
app.use('/api/turnaround', require('./routes/turnaround'));
app.use((req, res) => res.status(404).json({ message: 'Route not found' }));

module.exports = app;
