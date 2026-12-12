import { Routes, Route, Navigate } from 'react-router-dom';
import DashboardLayout from '../../layouts/DashboardLayout';
import nav from './nav';
import Home from './pages/Home';
import MyAdvisor from './pages/MyAdvisor';
import SchedulePreferences from './pages/SchedulePreferences';
import Wallet from './pages/Wallet';
import ExtraHours from './pages/ExtraHours';
import ExtraHoursRequest from './pages/ExtraHoursRequest';
import Schedule from '../shared/pages/Schedule';
import SlotChanges from '../shared/pages/SlotChanges';
import RegisteredCourses from '../shared/pages/RegisteredCourses';
import AcademicHistory from '../shared/pages/AcademicHistory';
import Transcript from '../shared/pages/Transcript';
import Profile from '../shared/pages/Profile';
import GpaPlanner from '../shared/pages/GpaPlanner';
import GraduationRoadmap from '../shared/pages/GraduationRoadmap';
import GraduationPlanView from '../shared/pages/GraduationPlanView';
import StudyPlanComparison from './pages/StudyPlanComparison';

export default function AdvisingStudentRoutes() {
  return (
    <DashboardLayout roleLabel="Advising Student" nav={nav}>
      <Routes>
        <Route path="slot-changes" element={<SlotChanges />} />
        <Route index element={<Home />} />
        <Route path="schedule" element={<Schedule />} />
        <Route path="courses" element={<RegisteredCourses />} />
        <Route path="history" element={<AcademicHistory />} />
        <Route path="transcript" element={<Transcript />} />
        <Route path="gpa-planner" element={<GpaPlanner />} />
        <Route path="roadmap" element={<GraduationRoadmap />} />
        <Route path="graduation-plan" element={<GraduationPlanView />} />
        <Route path="plan-comparison" element={<StudyPlanComparison />} />
        <Route path="preferences" element={<SchedulePreferences />} />
        <Route path="advisor" element={<MyAdvisor />} />
        <Route path="wallet" element={<Wallet />} />
        <Route path="extra-hours" element={<ExtraHours />} />
        <Route path="extra-hours/:id" element={<ExtraHoursRequest />} />
        <Route path="profile" element={<Profile />} />
        <Route path="*" element={<Navigate to="/advising-student" replace />} />
      </Routes>
    </DashboardLayout>
  );
}
