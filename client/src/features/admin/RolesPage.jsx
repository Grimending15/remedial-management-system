import { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, Search } from 'lucide-react';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/queryClient';
import { formatStaffName } from '../../lib/staffName';
import { useModuleRoute } from '../dashboards/DashboardRouteContext';
import { useAuth } from '../auth/useAuth';

export function RolesPage() {
  const qc = useQueryClient();
  const { user: currentUser } = useAuth();
  const { action, id, goTo } = useModuleRoute('roles');
  const [selectedUserId, setSelectedUserId] = useState(null);
  const [selectedRoleIds, setSelectedRoleIds] = useState([]);
  const [userSearch, setUserSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(userSearch.trim()), 300);
    return () => clearTimeout(timer);
  }, [userSearch]);

  const rolesQuery = useQuery({
    queryKey: queryKeys.adminRoles,
    queryFn: async () => {
      const res = await api.get('/admin/roles');
      return res.data.data || [];
    },
  });

  const usersQuery = useQuery({
    queryKey: ['admin', 'users', 'roles-search', debouncedSearch],
    queryFn: async () => {
      const res = await api.get('/admin/users', {
        params: {
          limit: 50,
          userType: 'STAFF',
          ...(debouncedSearch ? { search: debouncedSearch } : {}),
        },
      });
      return res.data.data?.users || [];
    },
  });

  const assignRolesMutation = useMutation({
    mutationFn: async ({ userId, roleIds }) => {
      const res = await api.put(`/admin/users/${userId}/roles`, { roleIds });
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
  });

  const users = usersQuery.data || [];
  const roles = rolesQuery.data || [];
  const visibleRoles = roles.filter((role) => currentUser?.activeRole === 'superadmin' || role.slug !== 'superadmin');

  useEffect(() => {
    if (action !== 'assign' || !id) return;
    const user = users.find((item) => Number(item.id) === Number(id));
    if (user) {
      setSelectedUserId(user.id);
      setSelectedRoleIds((user.userRoles || []).map((userRole) => userRole.role_id));
    }
  }, [action, id, users]);

  const handleSelectUser = (user) => {
    setSelectedUserId(user.id);
    setSelectedRoleIds((user.userRoles || []).map((ur) => ur.role_id));
    goTo('assign', user.id);
  };

  const toggleRole = (roleId) => {
    setSelectedRoleIds((prev) =>
      prev.includes(roleId) ? prev.filter((id) => id !== roleId) : [...prev, roleId]
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-sm font-bold text-stone-900">Roles</h2>
        <p className="text-xs text-stone-500">
          Assign one or more roles to a staff member.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white rounded-lg border border-stone-200 overflow-hidden">
          <div className="border-b border-stone-100 px-4 py-3">
            <div className="text-xs font-semibold text-stone-800">Staff</div>
            <label className="relative mt-2 block">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
              <input
                type="search"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search staff…"
                className="w-full rounded-md border border-stone-300 bg-white py-1.5 pl-8 pr-2.5 text-xs focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15 focus:outline-none"
              />
            </label>
          </div>
          <div className="divide-y divide-stone-100 max-h-96 overflow-y-auto">
            {users.map((u) => {
              const isSelected = selectedUserId === u.id;
              return (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => handleSelectUser(u)}
                  className={`w-full px-4 py-3 text-left text-xs flex items-center justify-between hover:bg-stone-50 cursor-pointer ${
                    isSelected ? 'bg-brand-tint/70' : ''
                  }`}
                >
                  <div>
                    <div className="font-semibold text-stone-900">{formatStaffName(u)}</div>
                    <div className="text-stone-500">{u.email || u.staff_number}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="bg-white rounded-lg border border-stone-200 p-4 space-y-4">
          <div className="text-xs font-semibold text-stone-800">
            {selectedUserId
              ? `Roles for ${formatStaffName(users.find((u) => Number(u.id) === Number(selectedUserId))) || 'selected staff'}`
              : 'Select a staff member to manage roles'}
          </div>

          {selectedUserId && (
            <>
              <div className="space-y-2">
                {visibleRoles.map((r) => (
                  <label
                    key={r.id}
                    className="flex items-center justify-between rounded-lg border border-stone-200 px-3 py-2 text-xs hover:bg-stone-50 cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={selectedRoleIds.includes(r.id)}
                        onChange={() => toggleRole(r.id)}
                        className="rounded text-brand-primary focus:ring-brand-700"
                      />
                      <div>
                        <div className="font-semibold text-stone-900">{r.name}</div>
                        <div className="text-[11px] text-stone-500">{r.description}</div>
                      </div>
                    </div>
                    <span className="text-[11px] text-stone-400">Rank {r.hierarchy_rank}</span>
                  </label>
                ))}
              </div>

              <button
                type="button"
                disabled={assignRolesMutation.isPending || selectedRoleIds.length === 0}
                onClick={() =>
                  assignRolesMutation.mutate({
                    userId: selectedUserId,
                    roleIds: selectedRoleIds,
                  })
                }
                className="w-full rounded-lg bg-brand-primary hover:bg-brand-dark disabled:opacity-50 py-2 text-xs font-medium text-white flex items-center justify-center gap-2 cursor-pointer"
              >
                {assignRolesMutation.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Save roles
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
