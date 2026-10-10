import { Routes, Route, Navigate } from 'react-router-dom';
import DashboardLayout from '../../layouts/DashboardLayout';
import nav from './nav';
import Home from './pages/Home';
import SwapSchedule from './pages/SwapSchedule';
import Schedule from '../shared/pages/Schedule';
import RegisteredCourses from '../shared/pages/RegisteredCourses';
import Notifications from '../shared/pages/Notifications';
import Profile from '../shared/pages/Profile';

export default function NormalStudentRoutes() {
  return (
    <DashboardLayout roleLabel="Normal Student" nav={nav}>
      <Routes>
        <Route index element={<Home />} />
        <Route path="schedule" element={<Schedule />} />
        <Route path="courses" element={<RegisteredCourses />} />
        <Route path="swap" element={<SwapSchedule />} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="profile" element={<Profile />} />
        {/* Reqs 54-56 cover Advising Students only; old links land on the home page. */}
        <Route path="history" element={<Navigate to="/normal-student" replace />} />
        <Route path="transcript" element={<Navigate to="/normal-student" replace />} />
        <Route path="*" element={<Navigate to="/normal-student" replace />} />
      </Routes>
    </DashboardLayout>
  );
}
