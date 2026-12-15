import { useMemo } from 'react';
import { useAuth } from './useAuth';

/**
 * Centralized RBAC hooks and declarative <Can> guard.
 *
 * All UI visibility checks should flow through usePermission, usePermissions,
 * or <Can> so unauthorized actions, sections, and pages are completely hidden
 * (never merely disabled).
 */
export function usePermissions() {
  const { user, hasPermission } = useAuth();

  return useMemo(() => {
    const activeRole = user?.activeRole || null;
    const isSuperAdmin = activeRole === 'superadmin';
    const permissions = user?.resolvedPermissions || [];
    const deniedPermissions = user?.deniedPermissions || [];

    const hasAnyPermission = (codes = []) => {
      if (!user) return false;
      if (!codes || codes.length === 0) return true;
      return codes.some((code) => hasPermission(code));
    };

    const hasAllPermissions = (codes = []) => {
      if (!user) return false;
      if (!codes || codes.length === 0) return true;
      return codes.every((code) => hasPermission(code));
    };

    const hasRole = (roles = []) => {
      if (!user || !activeRole) return false;
      const list = Array.isArray(roles) ? roles : [roles];
      return list.includes(activeRole);
    };

    return {
      user,
      activeRole,
      isSuperAdmin,
      permissions,
      deniedPermissions,
      hasPermission,
      hasAnyPermission,
      hasAllPermissions,
      hasRole,
    };
  }, [user, hasPermission]);
}

export function usePermission(permission) {
  const { hasPermission, hasAllPermissions } = usePermissions();
  if (!permission) return true;
  if (Array.isArray(permission)) return hasAllPermissions(permission);
  return hasPermission(permission);
}

/**
 * Declaratively renders children only when the authenticated user satisfies
 * the required permissions and role constraints. Returns fallback (null by
 * default) when unauthorized so controls are hidden rather than disabled.
 */
export function Can({
  permission,
  allOf,
  anyOf,
  roles,
  excludeRoles,
  fallback = null,
  children,
}) {
  const {
    user,
    activeRole,
    hasPermission,
    hasAllPermissions,
    hasAnyPermission,
  } = usePermissions();

  if (!user) return fallback;

  if (roles) {
    const allowed = Array.isArray(roles) ? roles : [roles];
    if (!allowed.includes(activeRole)) return fallback;
  }

  if (excludeRoles) {
    const excluded = Array.isArray(excludeRoles) ? excludeRoles : [excludeRoles];
    if (excluded.includes(activeRole)) return fallback;
  }

  if (permission) {
    const required = Array.isArray(permission) ? permission : [permission];
    if (!required.every((code) => hasPermission(code))) return fallback;
  }

  if (allOf && !hasAllPermissions(allOf)) return fallback;
  if (anyOf && !hasAnyPermission(anyOf)) return fallback;

  return <>{children}</>;
}
