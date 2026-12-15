import { Navigate, useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuth, getDashboardPathForUser } from './useAuth';

export function ProtectedRoute({ children, allowedUserType, allowedRole, requiredPermission, anyPermission }) {
  const { user, isLoading, hasPermission } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-stone-50" role="status" aria-label="Loading">
        <Loader2 className="w-6 h-6 animate-spin text-brand-700" />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/portal-select" state={{ from: location }} replace />;
  }

  if (user.mustChangePassword && location.pathname !== '/change-password') {
    return <Navigate to="/change-password" replace />;
  }

  if (allowedUserType && user.userType !== allowedUserType) {
    return <Navigate to={getDashboardPathForUser(user)} replace />;
  }

  if (allowedRole && user.activeRole !== allowedRole) {
    return <Navigate to={getDashboardPathForUser(user)} replace />;
  }

  if (requiredPermission) {
    const required = Array.isArray(requiredPermission) ? requiredPermission : [requiredPermission];
    if (!required.every((perm) => hasPermission(perm))) {
      return <Navigate to={getDashboardPathForUser(user)} replace />;
    }
  }

  if (anyPermission && Array.isArray(anyPermission) && anyPermission.length > 0) {
    if (!anyPermission.some((perm) => hasPermission(perm))) {
      return <Navigate to={getDashboardPathForUser(user)} replace />;
    }
  }

  return <>{children}</>;
}
