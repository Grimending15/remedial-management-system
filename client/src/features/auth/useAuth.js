import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api, setAccessToken, setTemporalHeaders } from '../../lib/api';
import { queryKeys } from '../../lib/queryClient';

export function getDashboardPathForUser(user) {
  if (user.userType === 'PARENT' || user.activeRole === 'parent') {
    return '/parent/dashboard';
  }
  return `/staff/${user.activeRole}/dashboard`;
}

export function useAuth() {
  const qc = useQueryClient();
  const navigate = useNavigate();

  const meQuery = useQuery({
    queryKey: queryKeys.authMe('current'),
    queryFn: async () => {
      try {
        const res = await api.get('/auth/me');
        return res.data?.data?.user ?? null;
      } catch (err) {
        const status = err?.response?.status;
        if (status === 401) return null;
        throw err;
      }
    },
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  const loginParentMutation = useMutation({
    meta: { successMessage: 'Signed in successfully.' },
    mutationFn: async (payload) => {
      const res = await api.post('/auth/login/parent', payload);
      return res.data.data;
    },
    onSuccess: ({ accessToken, user }) => {
      setAccessToken(accessToken);
      qc.setQueryData(queryKeys.authMe('current'), user);
      navigate(user.mustChangePassword ? '/change-password' : getDashboardPathForUser(user), { replace: true });
    },
  });

  const loginStaffMutation = useMutation({
    meta: { successMessage: 'Signed in successfully.' },
    mutationFn: async (payload) => {
      const res = await api.post('/auth/login/staff', payload);
      return res.data.data;
    },
    onSuccess: ({ accessToken, user }) => {
      setAccessToken(accessToken);
      qc.setQueryData(queryKeys.authMe('current'), user);
      navigate(user.mustChangePassword ? '/change-password' : getDashboardPathForUser(user), { replace: true });
    },
  });

  const changePasswordMutation = useMutation({
    meta: { successMessage: 'Password updated successfully.' },
    mutationFn: async (payload) => {
      const wasForced = Boolean(qc.getQueryData(queryKeys.authMe('current'))?.mustChangePassword);
      const res = await api.post('/auth/change-password', payload);
      return { ...res.data.data, wasForced };
    },
    onSuccess: ({ accessToken, user, wasForced }) => {
      setAccessToken(accessToken);
      qc.setQueryData(queryKeys.authMe('current'), user);
      if (wasForced) {
        navigate(getDashboardPathForUser(user), { replace: true });
      }
    },
  });

  const updateProfileMutation = useMutation({
    meta: { successMessage: 'Profile updated successfully.' },
    mutationFn: async (payload) => {
      const res = await api.patch('/auth/profile', payload);
      return res.data.data.user;
    },
    onSuccess: (updatedUser) => {
      qc.setQueryData(queryKeys.authMe('current'), updatedUser);
    },
  });

  const switchRoleMutation = useMutation({
    meta: { successMessage: 'Role switched successfully.' },
    mutationFn: async (roleSlug) => {
      const res = await api.post('/auth/switch-role', { roleSlug });
      return res.data.data;
    },
    onSuccess: ({ accessToken, user }) => {
      setAccessToken(accessToken);
      // Clear stale temporal section header so the new role resolves its own section scope.
      setTemporalHeaders({ sectionId: null });
      // Remove all role-scoped and data queries so no data from the previous role survives.
      qc.removeQueries({
        predicate: (query) => {
          const key = query.queryKey;
          return Array.isArray(key) && key[0] !== 'auth' && key[0] !== 'academic-calendar';
        },
      });
      // Preserve authMe in cache with updated user data
      qc.setQueryData(queryKeys.authMe('current'), user);
      navigate(`/staff/${user.activeRole}/dashboard`, { replace: true });
    },
  });

  const logoutMutation = useMutation({
    meta: { successMessage: 'Signed out successfully.' },
    mutationFn: async () => {
      await api.post('/auth/logout');
    },
    onSettled: () => {
      setAccessToken(null);
      qc.clear();
      navigate('/portal-select', { replace: true });
    },
  });

  const user = meQuery.data ?? null;

  const hasPermission = (code) => {
    if (!user) return false;
    if (user.activeRole === 'superadmin') return true;
    if (user.deniedPermissions.includes(code)) return false;
    return user.resolvedPermissions.includes(code);
  };

  return {
    user,
    isLoading: meQuery.isLoading,
    isAuthenticated: Boolean(user),
    loginParent: loginParentMutation,
    loginStaff: loginStaffMutation,
    changePassword: changePasswordMutation,
    updateProfile: updateProfileMutation,
    switchRole: switchRoleMutation,
    logout: logoutMutation,
    hasPermission,
  };
}
