import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import { queryClient } from './lib/queryClient';
import { AppProvider } from './context/AppContext';
import { BootLoader } from './features/auth/BootLoader';
import { ParentLoginForm } from './features/auth/ParentLoginForm';
import { StaffLoginForm } from './features/auth/StaffLoginForm';
import { ProtectedRoute } from './features/auth/ProtectedRoute';
import { ChangePasswordPage } from './features/auth/ChangePasswordPage';
import { AppErrorBoundary, NotFoundPage, ServerErrorPage } from './features/errors/ErrorPages';

const PortalSelector = lazy(() => import('./features/auth/PortalSelector').then((module) => ({
  default: module.PortalSelector,
})));
const PrivacyPolicyPage = lazy(() => import('./features/legal/LegalPages').then((module) => ({
  default: module.PrivacyPolicyPage,
})));
const TermsPage = lazy(() => import('./features/legal/LegalPages').then((module) => ({
  default: module.TermsPage,
})));
const ParentDashboard = lazy(() => import('./features/dashboards/ParentDashboard').then((module) => ({
  default: module.ParentDashboard,
})));
const SuperAdminDashboard = lazy(() => import('./features/dashboards/SuperAdminDashboard').then((module) => ({
  default: module.SuperAdminDashboard,
})));
const AdminDashboard = lazy(() => import('./features/dashboards/AdminDashboard').then((module) => ({
  default: module.AdminDashboard,
})));
const RemedialClerkDashboard = lazy(() => import('./features/dashboards/RemedialClerkDashboard').then((module) => ({
  default: module.RemedialClerkDashboard,
})));
const PanelHeadDashboard = lazy(() => import('./features/dashboards/PanelHeadDashboard').then((module) => ({
  default: module.PanelHeadDashboard,
})));
const AcademicChairDashboard = lazy(() => import('./features/dashboards/AcademicChairDashboard').then((module) => ({
  default: module.AcademicChairDashboard,
})));
const ClassTeacherDashboard = lazy(() => import('./features/dashboards/ClassTeacherDashboard').then((module) => ({
  default: module.ClassTeacherDashboard,
})));
const TeacherDashboard = lazy(() => import('./features/dashboards/TeacherDashboard').then((module) => ({
  default: module.TeacherDashboard,
})));

function AppRoutes() {
  const location = useLocation();
  const boundaryKey = location.pathname.split('/').slice(0, 3).join('/') || '/';

  return (
    <AppErrorBoundary key={boundaryKey}>
      <Suspense fallback={
        <main className="flex min-h-screen items-center justify-center bg-stone-50 px-4">
          <p className="text-sm text-stone-600">Loading your dashboard…</p>
        </main>
      }>
      <Routes>
        <Route path="/" element={<BootLoader />} />
        <Route path="/portal-select" element={<PortalSelector />} />
        <Route path="/login/parent" element={<ParentLoginForm />} />
        <Route path="/login/staff" element={<StaffLoginForm />} />
        <Route path="/500" element={<ServerErrorPage />} />
        <Route path="/privacy" element={<PrivacyPolicyPage />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route
          path="/change-password"
          element={
            <ProtectedRoute>
              <ChangePasswordPage />
            </ProtectedRoute>
          }
        />

        <Route
          path="/parent/dashboard/*"
          element={
            <ProtectedRoute allowedUserType="PARENT">
              <ParentDashboard />
            </ProtectedRoute>
          }
        />

        <Route
          path="/staff/superadmin/dashboard/*"
          element={
            <ProtectedRoute allowedUserType="STAFF" allowedRole="superadmin">
              <SuperAdminDashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/staff/admin/dashboard/*"
          element={
            <ProtectedRoute allowedUserType="STAFF" allowedRole="admin">
              <AdminDashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/staff/remedial_clerk/dashboard/*"
          element={
            <ProtectedRoute allowedUserType="STAFF" allowedRole="remedial_clerk">
              <RemedialClerkDashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/staff/panel_head/dashboard/*"
          element={
            <ProtectedRoute allowedUserType="STAFF" allowedRole="panel_head">
              <PanelHeadDashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/staff/academic_chair/dashboard/*"
          element={
            <ProtectedRoute allowedUserType="STAFF" allowedRole="academic_chair">
              <AcademicChairDashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/staff/class_teacher/dashboard/*"
          element={
            <ProtectedRoute allowedUserType="STAFF" allowedRole="class_teacher">
              <ClassTeacherDashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/staff/teacher/dashboard/*"
          element={
            <ProtectedRoute allowedUserType="STAFF" allowedRole="teacher">
              <TeacherDashboard />
            </ProtectedRoute>
          }
        />

        <Route path="/404" element={<NotFoundPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
      </Suspense>
    </AppErrorBoundary>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastContainer
        position="top-right"
        autoClose={3500}
        newestOnTop
        closeOnClick
        pauseOnFocusLoss
        draggable
        pauseOnHover
        theme="light"
      />
      <AppProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </AppProvider>
    </QueryClientProvider>
  );
}

export default App;
