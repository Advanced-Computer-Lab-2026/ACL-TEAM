import { Routes, Route, Navigate } from 'react-router-dom';
import ProtectedRoute from './components/ProtectedRoute';
import { useAuth } from './context/AuthContext';
import { ROLE_PATHS } from './roles/roleConfig';
import Login from './auth/Login';
import ResetPassword from './auth/ResetPassword';
import NormalStudentRoutes from './roles/normalStudent/routes';
import AdvisingStudentRoutes from './roles/advisingStudent/routes';
import AdvisorRoutes from './roles/advisor/routes';
import CoordinatorRoutes from './roles/coordinator/routes';
import AdministratorRoutes from './roles/administrator/routes';
import StudentDetails from './roles/advisor/pages/StudentDetails';

function HomeRedirect() {
  const { user } = useAuth();
  return <Navigate to={user ? ROLE_PATHS[user.role] : '/login'} replace />;
}

const only = (role, element) => <ProtectedRoute roles={[role]}>{element}</ProtectedRoute>;

// Each stakeholder's pages live in their own folder under src/roles/.
export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/normal-student/*" element={only('Normal Student', <NormalStudentRoutes />)} />
      <Route path="/advising-student/*" element={only('Advising Student', <AdvisingStudentRoutes />)} />
      <Route path="/advisor/*" element={only('Advisor', <AdvisorRoutes />)} />
      <Route path="/coordinator/*" element={only('Coordinator', <CoordinatorRoutes />)} />
      <Route path="/administrator/*" element={only('Administrator', <AdministratorRoutes />)} />
      <Route path="/advisor/students/:id" element={<StudentDetails />} />
      <Route path="*" element={<HomeRedirect />} />
    </Routes>
  );
}
