import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Eye, Loader2, Search, Trash2, UserPlus, X, ChevronLeft, ChevronRight, CheckSquare, Square } from 'lucide-react';
import { api } from '../../lib/api';
import { formatDate } from '../../lib/dateTime';
import { formatStaffName } from '../../lib/staffName';
import { queryKeys } from '../../lib/queryClient';
import { useAppContext } from '../../context/AppContext';
import { useAuth } from '../auth/useAuth';
import { useModuleRoute } from '../dashboards/DashboardRouteContext';
import { Modal } from '../../components/Modal';
import { confirmAction } from '../../lib/notifications';
import { DownloadButtons } from '../../lib/downloads';

const PAGE_SIZE = 10;

const emptyForm = () => ({
  fullName: '',
  userType: 'STAFF',
  email: '',
  phone: '',
  staffNumber: '',
  gender: 'MALE',
  roleIds: [],
  sectionIds: [],
});

export function UsersPage() {
  const qc = useQueryClient();
  const { selectedSectionId, selectedYearId, sections } = useAppContext();
  const { user: currentUser } = useAuth();
  const { action, id, goTo, back } = useModuleRoute('users');
  const userType = 'STAFF';
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [form, setForm] = useState(emptyForm());
  const showForm = action === 'create';

  // Fetch available sections for the section checkboxes
  const sectionsQuery = useQuery({
    queryKey: ['admin', 'sections', 'all'],
    queryFn: async () => (await api.get('/academics/reference')).data.data.sections,
    enabled: showForm,
  });

  // Fetch available roles for role selection
  const rolesQuery = useQuery({
    queryKey: ['admin', 'roles', 'all'],
    queryFn: async () => (await api.get('/admin/roles')).data.data,
    enabled: showForm,
  });

  const usersQuery = useQuery({
    queryKey: [
      ...queryKeys.adminUsers(selectedSectionId, currentUser?.activeRole, currentUser?.id),
      userType,
      page,
      search,
      selectedYearId,
    ],
    queryFn: async () => {
      const res = await api.get('/admin/users', {
        params: { userType, page, limit: PAGE_SIZE, search: search.trim() || undefined },
      });
      return res.data.data;
    },
  });
  const profileQuery = useQuery({
    queryKey: ['admin', 'users', 'profile', id, currentUser?.id, currentUser?.activeRole],
    queryFn: async () => (await api.get(`/admin/users/${id}`)).data.data.user,
    enabled: action === 'profile' && Boolean(id),
  });

  const createMutation = useMutation({
    mutationFn: async (payload) => {
      const res = await api.post('/admin/users', payload);
      return res.data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'users'] });
      back();
      setForm(emptyForm());
      setPage(1);
    },
  });
  const deleteMutation = useMutation({
    meta: { successMessage: 'Staff account deleted.' },
    mutationFn: async (userId) => {
      const res = await api.delete(`/admin/users/${userId}`);
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'users'] });
      back();
    },
  });

  const handleSubmit = (e) => {
    e.preventDefault();
    createMutation.mutate({
      ...form,
      sectionIds: pulledSection ? [Number(pulledSection.id)] : form.sectionIds,
    });
  };

  const users = usersQuery.data?.users || [];
  const profileUser = action === 'profile'
    ? users.find((user) => Number(user.id) === Number(id)) || profileQuery.data || null
    : null;
  const pagination = usersQuery.data?.pagination;
  const allSections = sectionsQuery.data || sections || [];
  const pulledSection = selectedSectionId
    ? allSections.find((section) => Number(section.id) === Number(selectedSectionId)) || null
    : (allSections.length === 1 ? allSections[0] : null);
  const showSectionField = !pulledSection;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-bold text-stone-900">Staff Profiles</h2>
          <p className="text-xs text-stone-500">
            {pagination ? `${pagination.total} ${userType.toLowerCase()} accounts` : 'Manage accounts'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <DownloadButtons
            title="Staff accounts"
            filename="staff"
            rows={users}
            columns={[
              { label: 'Name', value: (u) => formatStaffName(u) || '' },
              { key: 'email', label: 'Email' },
              { key: 'phone', label: 'Phone' },
              { key: 'staff_number', label: 'Staff number' },
            ]}
          />
        <button
          type="button"
          onClick={() => (showForm ? back() : goTo('create'))}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand-primary hover:bg-brand-dark px-3.5 py-2 text-xs font-medium text-white cursor-pointer"
        >
          {showForm ? <X className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
          {showForm ? 'Close Form' : 'Create Staff'}
        </button>
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-end">
        <label className="relative block w-full sm:max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-stone-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search name, email, phone or staff number"
            aria-label="Search users by name, email, phone or staff number"
            className="w-full rounded-lg border border-stone-300 bg-white pl-9 pr-3 py-2 text-xs focus:outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15"
          />
        </label>
      </div>

      {showForm && (
        <Modal open={showForm} onClose={back} title="New Staff Account" wide>
        <form onSubmit={handleSubmit} className="space-y-4" aria-label="New staff account form">
          <div>
            <div className="text-sm font-semibold text-stone-900">New Staff Account</div>
            <p className="mt-1 text-xs text-stone-500">
              The normalized phone number will be the temporary password. The user must change it at first sign-in.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 max-w-xl text-xs">
            <div>
              <label className="block font-medium text-stone-700 mb-1">Full Name *</label>
              <input
                type="text"
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 focus:outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15"
              />
            </div>
            <div>
              <label className="block font-medium text-stone-700 mb-1">Email *</label>
              <input
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="name@school.ac.ke"
                className="w-full rounded-lg border border-stone-300 px-3 py-2 focus:outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15"
              />
            </div>
            <div>
              <label className="block font-medium text-stone-700 mb-1">Phone *</label>
              <input
                type="tel"
                required
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="0712345678 or +254712345678"
                className="w-full rounded-lg border border-stone-300 px-3 py-2 focus:outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15"
              />
              <p className="mt-1 text-[11px] text-stone-500">Saved in Kenya format (2547…); this normalized number is the temporary password.</p>
            </div>
            <div>
              <label className="block font-medium text-stone-700 mb-1">Staff Number</label>
              <input
                type="text"
                value={form.staffNumber}
                onChange={(e) => setForm({ ...form, staffNumber: e.target.value })}
                placeholder="STAFF-100099"
                className="w-full rounded-lg border border-stone-300 px-3 py-2 focus:outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15"
              />
            </div>
            <div>
              <label className="block font-medium text-stone-700 mb-1">Gender *</label>
              <select
                required
                value={form.gender || 'MALE'}
                onChange={(e) => setForm({ ...form, gender: e.target.value })}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 focus:outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15"
              >
                <option value="MALE">Male (Mr.)</option>
                <option value="FEMALE">Female (Mrs.)</option>
              </select>
            </div>
          </div>

          {/* Role Selection */}
          <div>
            <label className="block font-medium text-stone-700 mb-2">Roles *</label>
            <p className="text-[11px] text-stone-500 mb-2">Select at least one role. Tick several roles to assign more than one.</p>
            {rolesQuery.isLoading ? (
              <p className="text-xs text-stone-500">Loading roles…</p>
            ) : rolesQuery.isError ? (
              <p className="text-xs text-red-700">Roles could not be loaded.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {(rolesQuery.data || []).filter((role) => currentUser?.activeRole === 'superadmin' || role.slug !== 'superadmin').map((role) => (
                  <label
                    key={role.id}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs cursor-pointer hover:border-brand-400 transition-colors"
                  >
                    <input
                      type="checkbox"
                      value={role.id}
                      checked={form.roleIds?.includes(role.id)}
                      onChange={(e) => {
                        const newRoleIds = form.roleIds || [];
                        if (e.target.checked) {
                          setForm({ ...form, roleIds: [...newRoleIds, role.id] });
                        } else {
                          setForm({ ...form, roleIds: newRoleIds.filter((id) => id !== role.id) });
                        }
                      }}
                      className="rounded border-stone-300 text-brand-primary focus:ring-brand-500"
                    />
                    <span className="font-medium text-stone-900">{role.name}</span>
                    <span className="text-[10px] text-stone-500">{role.slug}</span>
                  </label>
                ))}
              </div>
            )}
            {!form.roleIds?.length && <p className="mt-1 text-[11px] text-red-700">At least one role is required.</p>}
          </div>

          {/* Section Assignment */}
          <div className="max-w-xl">
            <label className="block font-medium text-stone-700 mb-2">Section Access *</label>
            {pulledSection ? (
              <p className="rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-xs font-medium text-stone-800">
                {pulledSection.name} ({pulledSection.code})
              </p>
            ) : (
              <>
                <p className="text-[11px] text-stone-500 mb-2">Assign this staff member to one or more sections. They can be assigned to both Primary and JSS sections.</p>
                {sectionsQuery.isLoading ? (
                  <p className="text-xs text-stone-500">Loading sections…</p>
                ) : sectionsQuery.isError ? (
                  <p className="text-xs text-red-700">Sections could not be loaded.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {allSections.map((section) => (
                      <label
                        key={section.id}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs cursor-pointer hover:border-brand-400 transition-colors"
                      >
                        <input
                          type="checkbox"
                          value={section.id}
                          checked={form.sectionIds?.includes(section.id)}
                          onChange={(e) => {
                            const newSectionIds = form.sectionIds || [];
                            if (e.target.checked) {
                              setForm({ ...form, sectionIds: [...newSectionIds, section.id] });
                            } else {
                              setForm({ ...form, sectionIds: newSectionIds.filter((id) => id !== section.id) });
                            }
                          }}
                          className="rounded border-stone-300 text-brand-primary focus:ring-brand-500"
                        />
                        <span className="font-medium text-stone-900">{section.name}</span>
                        <span className="text-[10px] text-stone-500">{section.code}</span>
                      </label>
                    ))}
                  </div>
                )}
                {!form.sectionIds?.length && <p className="mt-1 text-[11px] text-red-700">At least one section is required.</p>}
              </>
            )}
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={createMutation.isPending || !form.roleIds?.length || (!pulledSection && !form.sectionIds?.length)}
              className="inline-flex items-center gap-2 rounded-lg bg-brand-primary hover:bg-brand-dark disabled:opacity-60 px-4 py-2 text-xs font-medium text-white cursor-pointer"
            >
              {createMutation.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Save User
            </button>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={back}
              className="inline-flex items-center gap-2 rounded-lg border border-stone-300 px-4 py-2 text-xs font-medium text-stone-700 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
        </Modal>
      )}

      <div className="bg-white rounded-lg border border-stone-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[640px]">
            <thead className="bg-stone-50 text-stone-500 border-b border-stone-200">
              <tr>
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-4 py-3 font-medium">Contact / Staff number</th>
                <th className="px-4 py-3 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {usersQuery.isLoading ? (
                <tr><td colSpan={3} className="px-4 py-8 text-center text-stone-400">Loading staff profiles...</td></tr>
              ) : users.length === 0 ? (
                <tr><td colSpan={3} className="px-4 py-8 text-center text-stone-400">No staff accounts found.</td></tr>
              ) : users.map((user) => {
                const isSuperAdmin = (user.userRoles || []).some((item) => item.role?.slug === 'superadmin');
                const canDelete = user.id !== currentUser?.id &&
                  (!isSuperAdmin || currentUser?.activeRole === 'superadmin');
                return (
                  <tr key={user.id} className="hover:bg-stone-50/70">
                  <td className="px-4 py-3 font-semibold text-stone-900">{formatStaffName(user)}</td>
                  <td className="px-4 py-3 text-stone-600">
                    <div>{user.email || user.phone || '—'}</div>
                    {user.phone && user.email && <div className="text-[11px] text-stone-500">{user.phone}</div>}
                    {user.staff_number && <div className="text-[11px] text-stone-400">{user.staff_number}</div>}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => goTo('profile', user.id)}
                        className="inline-flex items-center gap-1 text-brand-primary hover:underline"
                      >
                        <Eye className="h-3.5 w-3.5" /> View
                      </button>
                      {canDelete && (
                          <button
                            type="button"
                            disabled={deleteMutation.isPending}
                            onClick={async () => {
                              const confirmed = await confirmAction({
                                title: 'Delete staff account?',
                                text: `This permanently deletes ${formatStaffName(user) || 'this account'} and its role, section, and assignment links. Accounts with attendance or payment records cannot be deleted. This cannot be undone.`,
                                confirmText: 'Delete account',
                              });
                              if (confirmed) deleteMutation.mutate(Number(user.id));
                            }}
                            className="inline-flex items-center gap-1 text-red-700 hover:underline disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" /> Delete
                          </button>
                        )}
                    </div>
                  </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex flex-col gap-2 border-t border-stone-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-xs text-stone-500">
            {pagination ? `Page ${pagination.page} of ${pagination.totalPages}` : ''}
          </span>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={!pagination || page <= 1 || usersQuery.isFetching}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              className="inline-flex items-center gap-1 rounded-md border border-stone-200 px-2.5 py-1.5 text-xs text-stone-700 disabled:opacity-40"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Previous
            </button>
            <button
              type="button"
              disabled={!pagination || page >= pagination.totalPages || usersQuery.isFetching}
              onClick={() => setPage((current) => current + 1)}
              className="inline-flex items-center gap-1 rounded-md border border-stone-200 px-2.5 py-1.5 text-xs text-stone-700 disabled:opacity-40"
            >
              Next <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
      {profileUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/40 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) back();
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="staff-profile-title"
            className="w-full max-w-xl rounded-lg bg-white p-5 shadow-sm shadow-stone-900/5"
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 id="staff-profile-title" className="text-base font-bold text-stone-900">
                  {formatStaffName(profileUser)}
                </h2>
                <p className="text-xs text-stone-500">Staff profile</p>
              </div>
              <button
                type="button"
                onClick={back}
                className="rounded-md p-1 text-stone-500 hover:bg-stone-100"
                aria-label="Close staff profile"
              ><X className="h-4 w-4" /></button>
            </div>
            <dl className="grid gap-3 text-xs sm:grid-cols-2">
              <div><dt className="text-stone-500">Email</dt><dd className="mt-1 font-medium text-stone-900">{profileUser.email || '—'}</dd></div>
              <div><dt className="text-stone-500">Phone</dt><dd className="mt-1 font-medium text-stone-900">{profileUser.phone || '—'}</dd></div>
              <div><dt className="text-stone-500">Staff number</dt><dd className="mt-1 font-medium text-stone-900">{profileUser.staff_number || '—'}</dd></div>
              <div><dt className="text-stone-500">Status</dt><dd className="mt-1 font-medium text-stone-900">{profileUser.is_active ? 'Active' : 'Inactive'}</dd></div>
              <div><dt className="text-stone-500">Password change</dt><dd className="mt-1 font-medium text-stone-900">{profileUser.must_change_password ? 'Required at next sign-in' : 'Complete'}</dd></div>
              <div><dt className="text-stone-500">Created</dt><dd className="mt-1 font-medium text-stone-900">{formatDate(profileUser.created_at)}</dd></div>
              <div className="sm:col-span-2"><dt className="text-stone-500">Roles</dt><dd className="mt-1 font-medium text-stone-900">
                {(profileUser.userRoles || []).map((ur) => ur.role?.name).filter(Boolean).join(', ') || '—'}
              </dd></div>
              <div className="sm:col-span-2"><dt className="text-stone-500">Section Access</dt><dd className="mt-1 font-medium text-stone-900">
                {(profileUser.userSections || []).map((us) => us.section?.name).filter(Boolean).join(', ') || '—'}
              </dd></div>
            </dl>
          </section>
        </div>
      )}
      {action === 'profile' && !profileUser && (
        <div className="rounded-lg border border-stone-200 bg-white p-4 text-xs text-stone-600">
          {profileQuery.isLoading
            ? 'Loading staff profile…'
            : 'This staff profile is unavailable or outside your permitted scope.'}
        </div>
      )}
    </div>
  );
}
