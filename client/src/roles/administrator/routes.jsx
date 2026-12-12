import { Routes, Route, Navigate } from 'react-router-dom';
import DashboardLayout from '../../layouts/DashboardLayout';
import nav from './nav';
import Home from './pages/Home';
import AccountStatus from './pages/AccountStatus';
import Terms from './pages/Terms';
import Courses from './pages/Courses';
import Offerings from './pages/Offerings';
import StudentDirectory from '../shared/pages/StudentDirectory';
import StudentDetails from '../shared/pages/StudentDetails';
import Schedule from '../shared/pages/Schedule';
import FinancialRecords from '../shared/pages/FinancialRecords';
import FinancialRecordDetails from '../shared/pages/FinancialRecordDetails';
import ScheduleHistory from '../shared/pages/ScheduleHistory';
import WorkflowStatusReport from '../shared/pages/WorkflowStatusReport';
import LoginActivity from './pages/LoginActivity';
import DemandPlanner from './pages/DemandPlanner';

export default function AdministratorRoutes() {
  return (
    <DashboardLayout roleLabel="Administrator" nav={nav}>
      <Routes>
        <Route index element={<Home />} />
        <Route path="students" element={<StudentDirectory />} />
        <Route path="schedule-history" element={<ScheduleHistory />} />
        <Route path="students/:studentId/schedule-history" element={<ScheduleHistory />} />
        <Route path="students/:studentId" element={<StudentDetails />} />
        <Route path="students/:studentId/schedule" element={<Schedule />} />
        <Route path="students/:studentId/account" element={<AccountStatus />} />
        <Route path="accounts" element={<AccountStatus />} />
        <Route path="terms" element={<Terms />} />
        <Route path="courses" element={<Courses />} />
        {/* The CSV import is a panel inside the course catalogue page. */}
        <Route path="courses/import" element={<Navigate to="/administrator/courses" state={{ openImport: true }} replace />} />
        <Route path="offerings" element={<Offerings />} />
        <Route path="demand-planner" element={<DemandPlanner />} />
        <Route path="financial-records" element={<FinancialRecords />} />
        <Route path="financial-records/:id" element={<FinancialRecordDetails />} />
        <Route path="workflow-report" element={<WorkflowStatusReport />} />
        <Route path="login-activity" element={<LoginActivity />} />
        <Route path="*" element={<Navigate to="/administrator" replace />} />
      </Routes>
    </DashboardLayout>
  );
}
