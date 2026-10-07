import { Routes, Route, Navigate } from 'react-router-dom';
import DashboardLayout from '../../layouts/DashboardLayout';
import nav from './nav';
import Home from './pages/Home';
import AccountStatus from './pages/AccountStatus';
import Terms from './pages/Terms';
import Courses from './pages/Courses';
import CourseImport from './pages/CourseImport';
import Offerings from './pages/Offerings';
import StudentDirectory from '../shared/pages/StudentDirectory';
import StudentDetails from '../shared/pages/StudentDetails';
import Notifications from '../shared/pages/Notifications';
import Profile from '../shared/pages/Profile';
import Schedule from '../shared/pages/Schedule';

export default function AdministratorRoutes() {
  return (
    <DashboardLayout roleLabel="Administrator" nav={nav}>
      <Routes>
        <Route index element={<Home />} />
        <Route path="students" element={<StudentDirectory />} />
        <Route path="students/:studentId" element={<StudentDetails />} />
        <Route path="students/:studentId/schedule" element={<Schedule />} />
        <Route path="students/:studentId/account" element={<AccountStatus />} />
        <Route path="terms" element={<Terms />} />
        <Route path="courses" element={<Courses />} />
        <Route path="courses/import" element={<CourseImport />} />
        <Route path="offerings" element={<Offerings />} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="profile" element={<Profile />} />
        <Route path="*" element={<Navigate to="/administrator" replace />} />
      </Routes>
    </DashboardLayout>
  );
}
