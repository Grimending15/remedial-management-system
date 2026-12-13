import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Search } from 'lucide-react';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/queryClient';
import { formatStaffName } from '../../lib/staffName';
import { confirmAction, notifySuccess } from '../../lib/notifications';
import { useAuth } from '../auth/useAuth';
import { useModuleRoute } from '../dashboards/DashboardRouteContext';

function useDebouncedValue(value, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

function groupPermissions(permissions, search) {
  const query = search.trim().toLowerCase();
  const filtered = permissions.filter((perm) =>
    !query ||
    perm.code.toLowerCase().includes(query) ||
    (perm.description || '').toLowerCase().includes(query)
  );
  return filtered.reduce((acc, perm) => {
    const group = perm.code.split('.')[0] || 'general';
    if (!acc[group]) acc[group] = [];
    acc[group].push(perm);
    return acc;
  }, {});
}

export function PermissionsPage() {
  const qc = useQueryClient();
  const { hasPermission, user: currentUser } = useAuth();
  const { action, id, goTo } = useModuleRoute('permissions');
  const [selectedRoleId, setSelectedRoleId] = useState(null);
  const [permSearch, setPermSearch] = useState('');
  const [panelSearch, setPanelSearch] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const debouncedUserSearch = useDebouncedValue(userSearch.trim());
  const [selectedUserId, setSelectedUserId] = useState(null);
  const [checkedPermIds, setCheckedPermIds] = useState([]);
  const [reason, setReason] = useState('');
  const canManage = hasPermission('users.manage');

  const permsQuery = useQuery({
    queryKey: queryKeys.adminPermissions,
    queryFn: async () => {
      const res = await api.get('/admin/permissions');
      return res.data.data;
    },
  });

  const usersQuery = useQuery({
    queryKey: ['admin', 'users', 'permissions-search', debouncedUserSearch],
    queryFn: async () => {
      const res = await api.get('/admin/users', {
        params: {
          limit: 50,
          userType: 'STAFF',
          ...(debouncedUserSearch ? { search: debouncedUserSearch } : {}),
        },
      });
      return res.data.data?.users || [];
    },
  });

  const userDetailQuery = useQuery({
    queryKey: ['admin', 'user', selectedUserId],
    queryFn: async () => {
      const res = await api.get(`/admin/users/${selectedUserId}`);
      return res.data.data?.user || null;
    },
    enabled: Boolean(selectedUserId),
  });

  const invalidateUserData = () => {
    qc.invalidateQueries({ queryKey: queryKeys.adminPermissions });
    qc.invalidateQueries({ queryKey: ['admin', 'users'] });
    qc.invalidateQueries({ queryKey: ['admin', 'user', selectedUserId] });
  };

  const updateRolePermsMutation = useMutation({
    mutationFn: async ({ roleId, permissionIds }) => {
      const res = await api.put(`/admin/roles/${roleId}/permissions`, { permissionIds });
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.adminPermissions });
    },
  });

  const permissions = permsQuery.data?.permissions || [];
  const roles = permsQuery.data?.roles || [];
  const visibleRoles = roles.filter((role) => currentUser?.activeRole === 'superadmin' || role.slug !== 'superadmin');
  const users = usersQuery.data || [];

  useEffect(() => {
    if (action === 'role' && id) setSelectedRoleId(Number(id));
  }, [action, id]);

  const selectedListUser = users.find((user) => Number(user.id) === Number(selectedUserId)) || null;
  const selectedUser = userDetailQuery.data || selectedListUser;

  const basePermIds = useMemo(() => {
    if (!selectedUser) return new Set();
    const highestRole = [...(selectedUser.userRoles || [])].sort(
      (a, b) => (b.role?.hierarchy_rank || 0) - (a.role?.hierarchy_rank || 0)
    )[0];
    const role = roles.find((item) => Number(item.id) === Number(highestRole?.role?.id));
    return new Set((role?.rolePermissions || []).map((rp) => Number(rp.permission_id)));
  }, [selectedUser, roles]);

  const overrideById = useMemo(
    () => new Map((selectedUser?.permissionOverrides || []).map((override) => [Number(override.permission_id), override])),
    [selectedUser]
  );

  const effectivePermIds = useMemo(() => {
    const next = new Set(basePermIds);
    overrideById.forEach((override, permissionId) => {
      if (override.effect === 'ALLOW') next.add(permissionId);
      if (override.effect === 'DENY') next.delete(permissionId);
    });
    return next;
  }, [basePermIds, overrideById]);

  useEffect(() => {
    setCheckedPermIds([...effectivePermIds]);
    setReason('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedUser?.id]);

  const hasChanges = useMemo(() => {
    if (!selectedUser) return false;
    const checked = new Set(checkedPermIds.map(Number));
    if (checked.size !== effectivePermIds.size) return true;
    return [...checked].some((permissionId) => !effectivePermIds.has(permissionId));
  }, [checkedPermIds, effectivePermIds, selectedUser]);

  const savePermissionsMutation = useMutation({
    meta: { silentSuccess: true },
    mutationFn: async () => {
      const checked = new Set(checkedPermIds.map(Number));
      const operations = [];
      permissions.forEach((perm) => {
        const permissionId = Number(perm.id);
        const desired = checked.has(permissionId);
        const inBase = basePermIds.has(permissionId);
        const existingEffect = overrideById.get(permissionId)?.effect || null;
        if (desired && !inBase && existingEffect !== 'ALLOW') {
          operations.push(api.post(`/admin/users/${selectedUser.id}/overrides`, {
            permissionId, effect: 'ALLOW', reason: reason.trim() || null,
          }));
        } else if (desired && inBase && existingEffect === 'DENY') {
          operations.push(api.delete(`/admin/users/${selectedUser.id}/overrides/${permissionId}`));
        } else if (!desired && inBase && existingEffect !== 'DENY') {
          operations.push(api.post(`/admin/users/${selectedUser.id}/overrides`, {
            permissionId, effect: 'DENY', reason: reason.trim() || null,
          }));
        } else if (!desired && !inBase && existingEffect === 'ALLOW') {
          operations.push(api.delete(`/admin/users/${selectedUser.id}/overrides/${permissionId}`));
        }
      });
      await Promise.all(operations);
    },
    onSuccess: () => {
      notifySuccess(null, 'Permissions saved.');
      invalidateUserData();
      setReason('');
    },
  });

  const activeRole = visibleRoles.find((r) => r.id === selectedRoleId) || visibleRoles[0] || null;
  const activeRolePermIds = new Set(
    (activeRole?.rolePermissions || []).map((rp) => rp.permission_id)
  );

  const toggleRolePermission = (permId) => {
    if (!activeRole || activeRole.slug === 'superadmin') return;
    const nextIds = new Set(activeRolePermIds);
    if (nextIds.has(permId)) {
      nextIds.delete(permId);
    } else {
      nextIds.add(permId);
    }
    updateRolePermsMutation.mutate({
      roleId: activeRole.id,
      permissionIds: [...nextIds],
    });
  };

  const groupedPanelPermissions = groupPermissions(permissions, panelSearch);
  const groupedEditorPermissions = groupPermissions(permissions, permSearch);

  const toggleCheckedPermission = (permissionId) => {
    setCheckedPermIds((current) =>
      current.map(Number).includes(Number(permissionId))
        ? current.map(Number).filter((id) => id !== Number(permissionId))
        : [...current.map(Number), Number(permissionId)]
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-sm font-bold text-stone-900">Permissions</h2>
        <p className="text-xs text-stone-500">
          Select a staff member, tick the permissions they should have, then save.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="overflow-hidden rounded-lg border border-stone-200 bg-white">
          <div className="border-b border-stone-200 p-4">
            <div className="text-xs font-semibold text-stone-800">Staff</div>
            <label className="relative mt-2 block">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
              <input
                type="search"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search staff by name, email, phone or staff number…"
                className="w-full rounded-md border border-stone-300 bg-white py-1.5 pl-8 pr-2.5 text-xs focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15 focus:outline-none"
              />
            </label>
          </div>
          <div className="max-h-[32rem] divide-y divide-stone-100 overflow-y-auto">
            {usersQuery.isLoading ? (
              <p className="px-4 py-6 text-center text-xs text-stone-500">Loading staff…</p>
            ) : users.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-stone-500">No staff found.</p>
            ) : (
              users.map((user) => {
                const isSelected = Number(selectedUserId) === Number(user.id);
                return (
                  <button
                    key={user.id}
                    type="button"
                    onClick={() => setSelectedUserId(user.id)}
                    className={`block w-full px-4 py-3 text-left text-xs hover:bg-stone-50 ${isSelected ? 'bg-brand-tint/70' : ''}`}
                  >
                    <span className="block font-semibold text-stone-900">{formatStaffName(user)}</span>
                    <span className="mt-0.5 block truncate text-stone-500">{user.email || user.phone || user.staff_number || ''}</span>
                  </button>
                );
              })
            )}
          </div>
        </section>

        <section className="rounded-lg border border-stone-200 bg-white p-4">
          {!selectedUser ? (
            <p className="py-6 text-center text-xs text-stone-500">
              Select a staff member to manage their permissions.
            </p>
          ) : (
            <div className="space-y-3 text-xs">
              <div>
                <h3 className="text-xs font-semibold text-stone-800">
                  Permissions for {formatStaffName(selectedUser)}
                </h3>
                <p className="mt-0.5 text-stone-500">
                  {[selectedUser.email, selectedUser.phone, selectedUser.staff_number].filter(Boolean).join(' · ') || '—'}
                </p>
              </div>

              <label className="relative block">
                <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
                <input
                  type="search"
                  value={panelSearch}
                  onChange={(e) => setPanelSearch(e.target.value)}
                  placeholder="Filter permissions…"
                  className="w-full rounded-md border border-stone-300 bg-white py-1.5 pl-8 pr-2.5 focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15 focus:outline-none"
                />
              </label>

              <div className="max-h-96 space-y-4 overflow-y-auto pr-1">
                {permsQuery.isLoading ? (
                  <p className="py-6 text-center text-stone-500">Loading permissions…</p>
                ) : Object.keys(groupedPanelPermissions).length === 0 ? (
                  <p className="py-6 text-center text-stone-500">No permissions match your filter.</p>
                ) : (
                  Object.entries(groupedPanelPermissions).map(([group, items]) => (
                    <div key={group}>
                      <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-stone-500">
                        {group.replace(/_/g, ' ')}
                      </h4>
                      <div className="space-y-1.5">
                        {items.map((perm) => {
                          const override = overrideById.get(Number(perm.id));
                          return (
                            <label
                              key={perm.id}
                              className={`flex items-start gap-2.5 rounded-md border px-3 py-2 ${
                                checkedPermIds.map(Number).includes(Number(perm.id))
                                  ? 'border-brand-200 bg-brand-tint/50'
                                  : 'border-stone-200 bg-white hover:bg-stone-50'
                              } ${canManage ? 'cursor-pointer' : ''}`}
                            >
                              <input
                                type="checkbox"
                                checked={checkedPermIds.map(Number).includes(Number(perm.id))}
                                disabled={!canManage || savePermissionsMutation.isPending}
                                onChange={() => toggleCheckedPermission(perm.id)}
                                className="mt-0.5 rounded text-brand-primary focus:ring-brand-700"
                              />
                              <span className="min-w-0">
                                <span className="block font-medium text-stone-900">{perm.code}</span>
                                {perm.description && (
                                  <span className="mt-0.5 block text-[11px] text-stone-500">{perm.description}</span>
                                )}
                                {override?.reason && (
                                  <span className="mt-0.5 block text-[11px] text-stone-400">
                                    {override.effect} override — {override.reason}
                                  </span>
                                )}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {canManage ? (
                <>
                  <input
                    type="text"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Reason for changes (optional)"
                    className="w-full rounded-md border border-stone-300 px-2.5 py-2 focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={!hasChanges || savePermissionsMutation.isPending}
                    onClick={async () => {
                      const checked = new Set(checkedPermIds.map(Number));
                      let deleteCount = 0;
                      permissions.forEach((perm) => {
                        const permissionId = Number(perm.id);
                        const desired = checked.has(permissionId);
                        const inBase = basePermIds.has(permissionId);
                        const existingEffect = overrideById.get(permissionId)?.effect || null;
                        if ((desired && inBase && existingEffect === 'DENY') || (!desired && !inBase && existingEffect === 'ALLOW')) deleteCount += 1;
                      });
                      if (deleteCount > 0) {
                        const confirmed = await confirmAction({
                          title: 'Save permission changes?',
                          text: `Saving will also remove ${deleteCount} permission override${deleteCount === 1 ? '' : 's'} for this user.`,
                          confirmText: 'Save changes',
                        });
                        if (!confirmed) return;
                      }
                      savePermissionsMutation.mutate();
                    }}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand-primary py-2 text-xs font-medium text-white hover:bg-brand-dark disabled:opacity-50"
                  >
                    {savePermissionsMutation.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Save permissions
                  </button>
                </>
              ) : (
                <p className="text-stone-500">You do not have permission to change this user&apos;s permissions.</p>
              )}
            </div>
          )}
        </section>
      </div>

      <section className="rounded-lg border border-stone-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-stone-200 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-xs font-semibold text-stone-900">Role permissions</h3>
            <p className="mt-0.5 text-[11px] text-stone-500">
              {activeRole?.slug === 'superadmin'
                ? 'SuperAdmin has full access and cannot be restricted'
                : `${activeRolePermIds.size} of ${permissions.length} permissions enabled`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {activeRole?.slug !== 'superadmin' && (
              <label className="relative block w-full sm:w-56">
                <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
                <input
                  type="search"
                  value={permSearch}
                  onChange={(e) => setPermSearch(e.target.value)}
                  placeholder="Filter permissions…"
                  className="w-full rounded-md border border-stone-300 bg-white py-1.5 pl-8 pr-2.5 text-xs focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15 focus:outline-none"
                />
              </label>
            )}
            <select
              value={activeRole?.id ?? ''}
              onChange={(e) => {
                const roleId = Number(e.target.value);
                setSelectedRoleId(roleId);
                goTo('role', roleId);
              }}
              aria-label="Select role"
              className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-800 focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15 focus:outline-none"
            >
              {visibleRoles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="p-4">
          {permsQuery.isLoading ? (
            <p className="py-6 text-center text-xs text-stone-500">Loading permissions…</p>
          ) : activeRole?.slug === 'superadmin' ? (
            <p className="py-4 text-xs text-stone-600">
              SuperAdmin has full access and cannot be restricted.
            </p>
          ) : Object.keys(groupedEditorPermissions).length === 0 ? (
            <p className="py-6 text-center text-xs text-stone-500">No permissions match your filter.</p>
          ) : (
            <div className="space-y-5">
              {Object.entries(groupedEditorPermissions).map(([group, items]) => (
                <div key={group}>
                  <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-stone-500">
                    {group.replace(/_/g, ' ')}
                  </h4>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {items.map((perm) => {
                      const checked = activeRolePermIds.has(perm.id);
                      return (
                        <label
                          key={perm.id}
                          className={`flex items-start gap-2.5 rounded-md border px-3 py-2 text-xs ${
                            checked
                              ? 'border-brand-200 bg-brand-tint/50'
                              : 'border-stone-200 bg-white hover:bg-stone-50'
                          } ${canManage ? 'cursor-pointer' : ''}`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={updateRolePermsMutation.isPending || !canManage}
                            onChange={() => toggleRolePermission(perm.id)}
                            className="mt-0.5 rounded text-brand-primary focus:ring-brand-700"
                          />
                          <div className="min-w-0">
                            <div className="truncate font-medium text-stone-900">{perm.code}</div>
                            {perm.description && (
                              <div className="mt-0.5 text-[11px] text-stone-500">{perm.description}</div>
                            )}
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
