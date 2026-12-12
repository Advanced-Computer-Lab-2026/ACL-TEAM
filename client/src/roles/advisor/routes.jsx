import { Routes, Route, Navigate } from 'react-router-dom';
import DashboardLayout from '../../layouts/DashboardLayout';
import nav from './nav';
import Home from './pages/Home';
import AdvisingStudentList from './pages/AdvisingStudentList';
import AssignedStudentsSummary from './pages/AssignedStudentsSummary';
import StudentDetails from './pages/StudentDetails';
import Schedule from '../shared/pages/Schedule';
import SlotChanges from '../shared/pages/SlotChanges';
import AcademicHistory from '../shared/pages/AcademicHistory';
import Transcript from '../shared/pages/Transcript';
import StudentPreferences from '../shared/pages/StudentPreferences';
import MandatoryCourses from '../shared/pages/MandatoryCourses';
import DraftSchedule from '../shared/pages/DraftSchedule';
import MandatoryCourseRemovalForm from './pages/MandatoryCourseRemovalForm';
import GraduationPlans from './pages/GraduationPlans';
import GraduationPlanView from '../shared/pages/GraduationPlanView';
import ExtraHoursRequestForm from './pages/ExtraHoursRequestForm';
import ExtraHoursRequests from './pages/ExtraHoursRequests';
import ExtraHoursRequestDetails from './pages/ExtraHoursRequestDetails';
import ProbationWatchlist from '../shared/pages/ProbationWatchlist';
import GraduationRoadmap from '../shared/pages/GraduationRoadmap';

export default function AdvisorRoutes() {
  return (
    <DashboardLayout roleLabel="Advisor" nav={nav}>
      <Routes>
        <Route path="slot-changes" element={<SlotChanges />} />
        <Route index element={<Home />} />
        <Route path="students" element={<AdvisingStudentList />} />
        <Route path="assigned-summary" element={<AssignedStudentsSummary />} />
        <Route path="students/:studentId" element={<StudentDetails />} />
        <Route path="students/:studentId/schedule" element={<Schedule />} />
        <Route path="students/:studentId/history" element={<AcademicHistory />} />
        <Route path="students/:studentId/transcript" element={<Transcript />} />
        <Route path="students/:studentId/preferences" element={<StudentPreferences />} />
        <Route path="students/:studentId/mandatory-courses" element={<MandatoryCourses />} />
        <Route path="students/:studentId/draft-schedule" element={<DraftSchedule />} />
        <Route path="students/:studentId/mandatory-course-removal" element={<MandatoryCourseRemovalForm />} />
        <Route path="students/:studentId/extra-hours-request" element={<ExtraHoursRequestForm />} />
        <Route path="extra-hours-requests" element={<ExtraHoursRequests />} />
        <Route path="extra-hours-requests/:id" element={<ExtraHoursRequestDetails />} />
        <Route path="graduation-plans" element={<GraduationPlans />} />
        <Route path="students/:studentId/graduation-plan" element={<GraduationPlanView />} />
        <Route path="students/:studentId/roadmap" element={<GraduationRoadmap />} />
        <Route path="probation-watch" element={<ProbationWatchlist />} />
        <Route path="*" element={<Navigate to="/advisor" replace />} />
      </Routes>
    </DashboardLayout>
  );
}
