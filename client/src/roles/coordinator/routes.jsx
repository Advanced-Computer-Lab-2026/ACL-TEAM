import { Routes, Route, Navigate } from 'react-router-dom';
import DashboardLayout from '../../layouts/DashboardLayout';
import nav from './nav';
import Home from './pages/Home';
import PendingWork from './pages/PendingWork';
import AdvisorManagement from './pages/AdvisorManagement';
import ScheduleTemplates from './pages/ScheduleTemplates';
import StudentDirectory from '../shared/pages/StudentDirectory';
import StudentDetails from '../shared/pages/StudentDetails';
import Schedule from '../shared/pages/Schedule';
import SlotChanges from '../shared/pages/SlotChanges';
import AcademicHistory from '../shared/pages/AcademicHistory';
import Transcript from '../shared/pages/Transcript';
import StudentPreferences from '../shared/pages/StudentPreferences';
import MandatoryCourses from '../shared/pages/MandatoryCourses';
import DraftSchedule from '../shared/pages/DraftSchedule';
import MandatoryCourseRemovalRequests from './pages/MandatoryCourseRemovalRequests';
import MandatoryCourseRemovalRequestDetails from './pages/MandatoryCourseRemovalRequestDetails';
import FinancialRecords from '../shared/pages/FinancialRecords';
import FinancialRecordDetails from '../shared/pages/FinancialRecordDetails';
import ExtraHoursRequests from './pages/ExtraHoursRequests';
import ExtraHoursRequestDetails from './pages/ExtraHoursRequestDetails';
import ScheduleHistory from '../shared/pages/ScheduleHistory';
import GraduationPlanView from '../shared/pages/GraduationPlanView';
import GraduationPlans from './pages/GraduationPlans';
import WorkflowStatusReport from '../shared/pages/WorkflowStatusReport';
import TurnaroundTracker from './pages/TurnaroundTracker';
import ProbationWatchlist from '../shared/pages/ProbationWatchlist';
import GraduationRoadmap from '../shared/pages/GraduationRoadmap';


export default function CoordinatorRoutes() {
  return (
    <DashboardLayout roleLabel="Coordinator" nav={nav}>
      <Routes>
        <Route path="slot-changes" element={<SlotChanges />} />
        <Route index element={<Home />} />
        <Route path="pending-work" element={<PendingWork />} />
        <Route path="workflow-report" element={<WorkflowStatusReport />} />
        <Route path="turnaround" element={<TurnaroundTracker />} />
        <Route path="probation-watch" element={<ProbationWatchlist />} />
        <Route path="students" element={<StudentDirectory />} />
        <Route path="schedule-history" element={<ScheduleHistory />} />
        <Route path="students/:studentId/schedule-history" element={<ScheduleHistory />} />
        <Route path="students/:studentId" element={<StudentDetails />} />
        <Route path="students/:studentId/graduation-plan" element={<GraduationPlanView />} />
        <Route path="students/:studentId/roadmap" element={<GraduationRoadmap />} />
        <Route path="students/:studentId/schedule" element={<Schedule />} />
        <Route path="students/:studentId/history" element={<AcademicHistory />} />
        <Route path="students/:studentId/transcript" element={<Transcript />} />
        <Route path="students/:studentId/preferences" element={<StudentPreferences />} />
        <Route path="students/:studentId/mandatory-courses" element={<MandatoryCourses />} />
        <Route path="students/:studentId/draft-schedule" element={<DraftSchedule />} />
        <Route path="mandatory-course-removal-requests" element={<MandatoryCourseRemovalRequests />} />
        <Route path="mandatory-course-removal-requests/:id" element={<MandatoryCourseRemovalRequestDetails />} />
        <Route path="advisors" element={<AdvisorManagement />} />
        <Route path="templates" element={<ScheduleTemplates />} />
        <Route path="financial-records" element={<FinancialRecords />} />
        <Route path="financial-records/:id" element={<FinancialRecordDetails />} />
        <Route path="graduation-plans" element={<GraduationPlans />} />
        <Route path="extra-hours-requests" element={<ExtraHoursRequests />} />
        <Route path="extra-hours-requests/:id" element={<ExtraHoursRequestDetails />} />
        <Route path="*" element={<Navigate to="/coordinator" replace />} />
      </Routes>
    </DashboardLayout>
  );
}
