import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Mail, Phone, Search, UserPlus, X } from 'lucide-react';
import { api } from '../../lib/api';
import { useModuleRoute } from '../dashboards/DashboardRouteContext';
import { PaginationBar } from '../../components/PaginationBar';
import { Modal } from '../../components/Modal';

const pageSize = 10;
const fieldClass =
  'w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-xs focus:outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15';
const buttonClass =
  'rounded-md bg-brand-primary px-3.5 py-2 text-xs font-medium text-white hover:bg-brand-dark disabled:opacity-50 cursor-pointer';
const secondaryButtonClass =
  'rounded-md border border-stone-300 bg-white px-3.5 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50 cursor-pointer';
const relationshipOptions = [
  ['MOTHER', 'Mother'],
  ['FATHER', 'Father'],
  ['GUARDIAN', 'Guardian'],
];

export function ParentManagementPage() {
  const queryClient = useQueryClient();
  const { goTo, back } = useModuleRoute('parents');
  const [parentSearch, setParentSearch] = useState('');
  const [parentPage, setParentPage] = useState(1);
  const [studentSearch, setStudentSearch] = useState('');
  const [studentPage, setStudentPage] = useState(1);
  const [showForm, setShowForm] = useState(false);
  const [modalParentId, setModalParentId] = useState(null);
  const [parent, setParent] = useState({ fullName: '', email: '', phone: '' });
  const [selectedStudents, setSelectedStudents] = useState([]);

  const parentsQuery = useQuery({
    queryKey: ['parent-directory', parentSearch, parentPage],
    queryFn: async () => {
      const response = await api.get('/admin/parents', {
        params: {
          search: parentSearch.trim() || undefined,
          page: parentPage,
          limit: pageSize,
        },
      });
      return response.data.data;
    },
  });
  const studentsQuery = useQuery({
    queryKey: ['parent-student-search', studentSearch, studentPage],
    queryFn: async () => {
      const response = await api.get('/admin/parents/students', {
        params: {
          search: studentSearch.trim() || undefined,
          page: studentPage,
          limit: pageSize,
        },
      });
      return response.data.data;
    },
    enabled: studentSearch.trim().length >= 2,
  });
  const createMutation = useMutation({
    mutationFn: async (payload) => {
      const response = await api.post('/admin/parents', payload);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['parent-directory'] });
      queryClient.invalidateQueries({ queryKey: ['parent-student-search'] });
      setParent({ fullName: '', email: '', phone: '' });
      setSelectedStudents([]);
      setStudentSearch('');
      setShowForm(false);
      back();
    },
  });

  const parents = parentsQuery.data?.parents || [];
  const parentPagination = parentsQuery.data?.pagination;
  const students = studentsQuery.data?.students || [];
  const studentPagination = studentsQuery.data?.pagination;
  const selectedIds = new Set(selectedStudents.map((student) => student.id));
  const modalParent = parents.find((item) => Number(item.id) === Number(modalParentId)) || null;

  const toggleStudent = (student) => {
    setSelectedStudents((current) => (
      current.some((selected) => selected.id === student.id)
        ? current.filter((selected) => selected.id !== student.id)
        : [...current, { ...student, relationship: 'GUARDIAN' }]
    ));
  };
  const updateRelationship = (studentId, relationship) => {
    setSelectedStudents((current) => current.map((student) => (
      student.id === studentId ? { ...student, relationship } : student
    )));
  };
  const submit = (event) => {
    event.preventDefault();
    goTo('create');
    createMutation.mutate({
      ...parent,
      studentLinks: selectedStudents.map(({ id, relationship }) => ({
        studentId: id,
        relationship,
      })),
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-bold text-stone-900">Parents &amp; Guardians</h2>
          <p className="text-xs text-stone-500">
            {parentPagination ? `${parentPagination.total} accounts` : 'Manage parent accounts and student links.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <label className="relative block w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
            <input
              type="search"
              value={parentSearch}
              onChange={(event) => {
                setParentSearch(event.target.value);
                setParentPage(1);
              }}
              placeholder="Search name, email, or phone"
              aria-label="Search parents"
              className={`${fieldClass} pl-9`}
            />
          </label>
          <button
            type="button"
            onClick={() => setShowForm((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-md bg-brand-primary px-3.5 py-2 text-xs font-medium text-white hover:bg-brand-dark cursor-pointer"
          >
            {showForm ? <X className="h-3.5 w-3.5" /> : <UserPlus className="h-3.5 w-3.5" />}
            {showForm ? 'Close' : 'Add parent'}
          </button>
        </div>
      </div>

      {showForm && (
        <Modal open={showForm} onClose={() => setShowForm(false)} title="New parent or guardian" wide>
        <section aria-label="New parent or guardian form">
          <div className="mb-4 flex items-center justify-between border-b border-stone-100 pb-3">
            <div>
              <h3 className="text-sm font-semibold text-stone-900">New parent or guardian</h3>
              <p className="mt-0.5 text-xs text-stone-500">
                Existing accounts are reused when email or phone matches. Up to two parents per student.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
              aria-label="Close add parent form"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <form onSubmit={submit} className="space-y-4">
            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-stone-800">1. Link students *</label>
                {selectedStudents.length > 0 && (
                  <span className="text-xs text-stone-500">{selectedStudents.length} selected</span>
                )}
              </div>
              <label className="relative block max-w-md">
                <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
                <input
                  type="search"
                  value={studentSearch}
                  onChange={(event) => {
                    setStudentSearch(event.target.value);
                    setStudentPage(1);
                  }}
                  placeholder="Search student name or admission number"
                  className={`${fieldClass} pl-9`}
                />
              </label>
              <div className="mt-2.5 overflow-hidden rounded-md border border-stone-200">
                <div className="max-h-52 divide-y divide-stone-100 overflow-y-auto">
                  {studentSearch.trim().length < 2 ? (
                    <p className="p-3.5 text-xs text-stone-500">Type at least 2 characters to search for a student.</p>
                  ) : studentsQuery.isLoading ? (
                    <p className="p-3.5 text-xs text-stone-500">Searching students…</p>
                  ) : studentsQuery.isError ? (
                    <p role="alert" className="p-3.5 text-xs text-red-700">Student search failed. Try again.</p>
                  ) : students.length === 0 ? (
                    <p className="p-3.5 text-xs text-stone-500">No students found.</p>
                  ) : students.map((student) => {
                    const isSelected = selectedIds.has(student.id);
                    const linkedParents = student.parentLinks || [];
                    const isFull = linkedParents.length >= 2 && !isSelected;
                    return (
                      <label
                        key={student.id}
                        className={`flex items-center gap-3 px-3.5 py-2 text-xs ${isFull ? 'cursor-not-allowed bg-stone-50 opacity-60' : 'cursor-pointer hover:bg-stone-50'}`}
                      >
                        <input
                          type="checkbox"
                          checked={isSelected}
                          disabled={isFull}
                          onChange={() => toggleStudent(student)}
                          className="rounded text-brand-primary focus:ring-brand-700"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium text-stone-800">{student.full_name}</span>
                          <span className="text-[11px] text-stone-500">
                            {student.admission_number} · {linkedParents.length}/2 parents linked
                          </span>
                        </span>
                        {isFull && <span className="text-[11px] text-stone-500">Limit reached</span>}
                      </label>
                    );
                  })}
                </div>
                {studentPagination && studentPagination.totalPages > 1 && (
                  <div className="flex items-center justify-between border-t border-stone-100 bg-stone-50 px-3.5 py-2">
                    <span className="text-[11px] text-stone-500">
                      Page {studentPagination.page} of {studentPagination.totalPages}
                    </span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        disabled={studentPage <= 1 || studentsQuery.isFetching}
                        onClick={() => setStudentPage((page) => page - 1)}
                        className="rounded border border-stone-200 bg-white p-1 text-stone-600 disabled:opacity-40"
                        aria-label="Previous students"
                      ><ChevronLeft className="h-3.5 w-3.5" /></button>
                      <button
                        type="button"
                        disabled={studentPage >= studentPagination.totalPages || studentsQuery.isFetching}
                        onClick={() => setStudentPage((page) => page + 1)}
                        className="rounded border border-stone-200 bg-white p-1 text-stone-600 disabled:opacity-40"
                        aria-label="Next students"
                      ><ChevronRight className="h-3.5 w-3.5" /></button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {selectedStudents.length > 0 && (
              <div className="divide-y divide-stone-200 overflow-hidden rounded-md border border-stone-200">
                {selectedStudents.map((student) => (
                  <div key={student.id} className="grid grid-cols-1 items-center gap-2 bg-stone-50 px-3.5 py-2 sm:grid-cols-[1fr_11rem]">
                    <div className="text-xs font-medium text-stone-800">
                      {student.full_name} <span className="font-normal text-stone-500">({student.admission_number})</span>
                    </div>
                    <select
                      value={student.relationship}
                      onChange={(event) => updateRelationship(student.id, event.target.value)}
                      aria-label={`Relationship to ${student.full_name}`}
                      className={fieldClass}
                    >
                      {relationshipOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  </div>
                ))}
              </div>
            )}

            <div className="border-t border-stone-100 pt-4">
              <h4 className="mb-2 text-xs font-semibold text-stone-800">2. Parent details</h4>
            <div className="grid grid-cols-1 gap-3 max-w-md">
              <label className="space-y-1 text-xs font-medium text-stone-700">
                Full name *
                <input
                  required
                  value={parent.fullName}
                  onChange={(event) => setParent({ ...parent, fullName: event.target.value })}
                  className={fieldClass}
                />
              </label>
              <label className="space-y-1 text-xs font-medium text-stone-700">
                Phone *
                <input
                  required
                  type="tel"
                  value={parent.phone}
                  onChange={(event) => setParent({ ...parent, phone: event.target.value })}
                  placeholder="0712345678 or +254712345678"
                  className={fieldClass}
                />
              </label>
              <label className="space-y-1 text-xs font-medium text-stone-700">
                Email (optional)
                <input
                  type="email"
                  value={parent.email}
                  onChange={(event) => setParent({ ...parent, email: event.target.value })}
                  className={fieldClass}
                />
              </label>
            </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-stone-100 pt-3">
              {createMutation.isError && (
                <p role="alert" className="mr-auto self-center text-xs text-red-700">
                  {createMutation.error?.response?.data?.message || 'Parent account could not be saved.'}
                </p>
              )}
              {selectedStudents.length === 0 && !createMutation.isError && (
                <p className="mr-auto self-center text-xs text-stone-500">
                  Select at least one student to link this parent.
                </p>
              )}
              <button type="button" className={secondaryButtonClass} onClick={() => setShowForm(false)}>
                Cancel
              </button>
              <button type="submit" className={buttonClass} disabled={createMutation.isPending || selectedStudents.length === 0}>
                {createMutation.isPending ? 'Saving…' : 'Save parent'}
              </button>
            </div>
          </form>
        </section>
        </Modal>
      )}

      <section className="overflow-hidden rounded-lg border border-stone-200 bg-white">
        {parentsQuery.isLoading ? (
          <p className="p-8 text-center text-xs text-stone-500">Loading parents…</p>
        ) : parentsQuery.isError ? (
          <p role="alert" className="p-8 text-center text-xs text-red-700">Parent accounts could not be loaded.</p>
        ) : parents.length === 0 ? (
          <p className="p-8 text-center text-xs text-stone-500">No parent accounts found.</p>
        ) : (
          <>
            <div className="divide-y divide-stone-100">
              {parents.map((item) => {
                const links = item.parentLinks || [];
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setModalParentId(item.id)}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-stone-50 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-stone-900">{item.full_name}</div>
                      <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-stone-500">
                        <span className="inline-flex items-center gap-1"><Phone className="h-3 w-3" />{item.phone || 'No phone'}</span>
                        {item.email && <span className="inline-flex items-center gap-1"><Mail className="h-3 w-3" />{item.email}</span>}
                      </div>
                    </div>
                    <span className={`shrink-0 text-xs ${links.length === 0 ? 'font-medium text-red-700' : 'text-stone-500'}`}>
                      {links.length === 0
                        ? 'No linked student'
                        : `${links.length} ${links.length === 1 ? 'student' : 'students'}`}
                    </span>
                  </button>
                );
              })}
            </div>
            <PaginationBar
              page={parentPagination?.page || 1}
              totalPages={parentPagination?.totalPages || 1}
              totalItems={parentPagination?.total}
              onPageChange={setParentPage}
              busy={parentsQuery.isFetching}
            />
          </>
        )}
      </section>

      {modalParent && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/45 p-4"
          onClick={() => setModalParentId(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="parent-modal-title"
            className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-lg border border-stone-200 bg-white shadow-sm shadow-stone-900/5"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="flex items-center justify-between border-b border-stone-200 px-5 py-3.5">
              <div>
                <h3 id="parent-modal-title" className="text-sm font-bold text-stone-900">
                  {modalParent.full_name}
                </h3>
                <p className="mt-0.5 text-xs text-stone-500">
                  {[modalParent.phone, modalParent.email].filter(Boolean).join(' · ') || 'No contact details'}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close parent details"
                onClick={() => setModalParentId(null)}
                className="rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </header>
            <div className="p-5">
              <h4 className="mb-2 text-xs font-semibold text-stone-700">Linked students</h4>
              {(modalParent.parentLinks || []).length ? (
                <div className="divide-y divide-stone-100 rounded-md border border-stone-200">
                  {modalParent.parentLinks.map((link) => (
                    <div key={link.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-stone-900">{link.student?.full_name || 'Student'}</div>
                        {link.student?.admission_number && (
                          <div className="text-[11px] text-stone-500">{link.student.admission_number}</div>
                        )}
                      </div>
                      <span className="shrink-0 text-xs capitalize text-stone-600">
                        {String(link.relationship || 'GUARDIAN').toLowerCase()}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-stone-500">No students are linked to this account.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
