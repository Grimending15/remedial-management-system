import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search, X } from 'lucide-react';
import { api } from '../../lib/api';
import { formatStaffName } from '../../lib/staffName';
import { useAppContext } from '../../context/AppContext';
import { useAuth } from '../auth/useAuth';
import { useDashboardRoute } from '../dashboards/DashboardRouteContext';
import { PaginationBar } from '../../components/PaginationBar';

const PAGE_SIZE = 10;

export function ScopedTeachersPage() {
  const { selectedYearId, selectedSectionId, selectedYear } = useAppContext();
  const { user, hasPermission } = useAuth();
  const { navigateTo } = useDashboardRoute();
  const isPanelHead = user?.activeRole === 'panel_head';
  const [modalTeacherId, setModalTeacherId] = useState(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');

  const teachersQuery = useQuery({
    queryKey: ['lessons', 'scoped-teachers', selectedYearId, selectedSectionId],
    queryFn: async () => (await api.get('/lessons/teachers')).data.data,
    enabled: Boolean(selectedYearId),
  });

  useEffect(() => {
    setPage(1);
    setModalTeacherId(null);
    setSearch('');
  }, [selectedYearId, selectedSectionId]);

  const teachers = (teachersQuery.data?.teachers || []).map((teacher) => ({
    ...teacher,
    subjects: teacher.subjects || [],
    classes: teacher.classes || [],
  }));
  const searchTerm = search.trim().toLowerCase();
  const filteredTeachers = searchTerm
    ? teachers.filter((teacher) => (
        teacher.full_name?.toLowerCase().includes(searchTerm) ||
        teacher.staff_number?.toLowerCase().includes(searchTerm) ||
        teacher.subjects.some((subject) => subject.name?.toLowerCase().includes(searchTerm))
      ))
    : teachers;
  const totalPages = Math.max(1, Math.ceil(filteredTeachers.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedTeachers = filteredTeachers.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const modalTeacher = teachers.find((item) => Number(item.id) === Number(modalTeacherId)) || null;

  return (
    <section className="space-y-4">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-stone-900">Teachers</h2>
        <p className="mt-1 text-xs text-stone-500">
          {isPanelHead
            ? 'Teachers and classes where your assigned subjects are taught'
            : 'Teachers and subjects for your assigned classes and streams'}
          {selectedYear?.name ? ` · ${selectedYear.name}` : ''}.
        </p>
        </div>
        {hasPermission('users.manage') && (
          <button
            type="button"
            onClick={() => navigateTo('users', 'create')}
            className="shrink-0 rounded-md border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
          >
            Add teacher
          </button>
        )}
      </header>

      <label className="relative block w-full sm:max-w-xs">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-stone-400" />
        <input
          type="search"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          placeholder="Search teacher, staff number or subject"
          aria-label="Search teachers"
          className="w-full rounded-lg border border-stone-300 bg-white pl-9 pr-3 py-2 text-xs focus:outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15"
        />
      </label>

      <div className="overflow-hidden rounded-lg border border-stone-200 bg-white">
        {teachersQuery.isLoading ? (
          <div className="p-8 text-center text-xs text-stone-500">Loading teachers…</div>
        ) : teachersQuery.isError ? (
          <div className="p-8 text-center text-xs text-red-700">Teachers could not be loaded.</div>
        ) : filteredTeachers.length === 0 ? (
          <div className="p-8 text-center text-xs text-stone-500">No teachers match your search in your current scope.</div>
        ) : (
          <>
            <div className="divide-y divide-stone-100">
              {pagedTeachers.map((teacher) => (
                <button
                  key={teacher.id}
                  type="button"
                  onClick={() => setModalTeacherId(teacher.id)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-stone-50 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-stone-900">{formatStaffName(teacher)}</div>
                    {teacher.staff_number && (
                      <div className="mt-0.5 text-[11px] text-stone-500">{teacher.staff_number}</div>
                    )}
                  </div>
                  <span className="shrink-0 text-xs text-stone-500">
                    {teacher.subjects.length} {teacher.subjects.length === 1 ? 'subject' : 'subjects'}
                  </span>
                </button>
              ))}
            </div>
            <PaginationBar
              page={safePage}
              totalPages={totalPages}
              totalItems={filteredTeachers.length}
              onPageChange={setPage}
            />
          </>
        )}
      </div>

      {modalTeacher && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/45 p-4"
          onClick={() => setModalTeacherId(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="scoped-teacher-modal-title"
            className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-lg border border-stone-200 bg-white shadow-sm shadow-stone-900/5"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="flex items-center justify-between border-b border-stone-200 px-5 py-3.5">
              <div>
                <h3 id="scoped-teacher-modal-title" className="text-sm font-bold text-stone-900">
                  {formatStaffName(modalTeacher)}
                </h3>
                {modalTeacher.staff_number && (
                  <p className="mt-0.5 text-xs text-stone-500">{modalTeacher.staff_number}</p>
                )}
              </div>
              <button
                type="button"
                aria-label="Close teacher details"
                onClick={() => setModalTeacherId(null)}
                className="rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </header>
            <div className="space-y-4 p-5 text-xs">
              <div>
                <h4 className="mb-2 font-semibold text-stone-700">Subjects taught</h4>
                {modalTeacher.subjects.length ? (
                  <div className="flex flex-wrap gap-1.5">
                    {modalTeacher.subjects.map((subject) => (
                      <span key={subject.id} className="rounded-md bg-stone-100 px-2.5 py-1 text-xs font-medium text-stone-800">
                        {subject.name}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-stone-500">No subjects are scheduled.</p>
                )}
              </div>
              <div>
                <h4 className="mb-2 font-semibold text-stone-700">Classes &amp; streams</h4>
                {modalTeacher.classes.length ? (
                  <div className="divide-y divide-stone-100 rounded-md border border-stone-200">
                    {modalTeacher.classes.map((schoolClass) => (
                      <div key={schoolClass.id} className="flex items-center justify-between px-3 py-2">
                        <span className="font-medium text-stone-800">{schoolClass.name || schoolClass.sectionCode}</span>
                        {schoolClass.sectionCode && (
                          <span className="text-[11px] text-stone-500">{schoolClass.sectionCode}</span>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-stone-500">No classes assigned.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
