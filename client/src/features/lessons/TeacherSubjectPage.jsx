import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2, X } from 'lucide-react';
import { api } from '../../lib/api';
import { confirmAction, notifySuccess } from '../../lib/notifications';
import { formatStaffName } from '../../lib/staffName';
import { useAppContext } from '../../context/AppContext';
import { useAuth } from '../auth/useAuth';
import { useDashboardRoute, useModuleRoute } from '../dashboards/DashboardRouteContext';
import { PaginationBar } from '../../components/PaginationBar';

const EMPTY_ASSIGN_FORM = { teacherId: '', subjectId: '', sectionId: '', gradeLevelId: '', streamId: '' };
const EMPTY_ASSIGNMENTS = [];
const PAGE_SIZE = 10;

function AssignmentScopeFields({ form, setForm, sections, grades, streams, subjects, compact = false }) {
  const fieldClass = compact
    ? 'mt-1 w-full rounded border border-stone-300 bg-white px-2 py-1.5 text-[10px]'
    : 'mt-1 w-full rounded border border-stone-300 bg-white px-2 py-2 text-xs';
  const scopedSubjects = subjects.filter((subject) =>
    !form.sectionId || !subject.section_id || Number(subject.section_id) === Number(form.sectionId)
  );
  const scopedGrades = grades.filter((grade) =>
    !form.sectionId || Number(grade.section_id) === Number(form.sectionId)
  );
  const scopedStreams = streams.filter((stream) =>
    !form.gradeLevelId || Number(stream.grade_level_id) === Number(form.gradeLevelId)
  );
  const setField = (field, value) => setForm((current) => ({ ...current, [field]: value }));

  useEffect(() => {
    if (sections.length !== 1 || form.sectionId === String(sections[0].id)) return;
    const sectionId = String(sections[0].id);
    setForm((current) => {
      const currentSubject = subjects.find((subject) => String(subject.id) === current.subjectId);
      return {
        ...current,
        sectionId,
        subjectId: currentSubject?.section_id && Number(currentSubject.section_id) !== Number(sectionId)
          ? ''
          : current.subjectId,
        gradeLevelId: '',
        streamId: '',
      };
    });
  }, [sections, form.sectionId, setForm, subjects]);

  return (
    <>
      {sections.length === 1 ? (
        <div className="block text-[10px] text-stone-600">
          Section
          <p className={`${fieldClass} mt-1 text-stone-700`}>{sections[0].name}</p>
        </div>
      ) : (
        <label className="block text-[10px] text-stone-600">
          Section
          <select
            required
            value={form.sectionId}
            onChange={(event) => setForm((current) => ({
              ...current,
              sectionId: event.target.value,
              subjectId: scopedSubjects.some((subject) =>
                String(subject.id) === current.subjectId &&
                (!subject.section_id || Number(subject.section_id) === Number(event.target.value))
              ) ? current.subjectId : '',
              gradeLevelId: '',
              streamId: '',
            }))}
            className={fieldClass}
          >
            <option value="">Select section</option>
            {sections.map((section) => <option key={section.id} value={section.id}>{section.name}</option>)}
          </select>
        </label>
      )}
      <label className="block text-[10px] text-stone-600">
        Class
        <select
          required
          value={form.gradeLevelId}
          onChange={(event) => setForm((current) => ({
            ...current,
            gradeLevelId: event.target.value,
            streamId: '',
          }))}
          className={fieldClass}
        >
          <option value="">Select class</option>
          {scopedGrades.map((grade) => <option key={grade.id} value={grade.id}>{grade.name}</option>)}
        </select>
      </label>
      <label className="block text-[10px] text-stone-600">
        Subject
        <select
          required
          value={form.subjectId}
          onChange={(event) => {
            const subject = subjects.find((item) => String(item.id) === event.target.value);
            setForm((current) => ({
              ...current,
              subjectId: event.target.value,
              sectionId: subject?.section_id ? String(subject.section_id) : current.sectionId,
              gradeLevelId: grades.some((grade) =>
                String(grade.id) === current.gradeLevelId &&
                (!subject?.section_id || Number(grade.section_id) === Number(subject.section_id))
              ) ? current.gradeLevelId : '',
              streamId: grades.some((grade) =>
                String(grade.id) === current.gradeLevelId &&
                (!subject?.section_id || Number(grade.section_id) === Number(subject.section_id))
              ) ? current.streamId : '',
            }));
          }}
          className={fieldClass}
        >
          <option value="">Select subject</option>
          {scopedSubjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
        </select>
      </label>
      <label className="block text-[10px] text-stone-600">
        Stream <span className="text-stone-400">(optional)</span>
        <select
          value={form.streamId}
          onChange={(event) => setField('streamId', event.target.value)}
          className={fieldClass}
        >
          <option value="">All streams in class</option>
          {scopedStreams.map((stream) => (
            <option key={stream.id} value={stream.id}>
              {stream.gradeLevel?.name ? `${stream.gradeLevel.name} · ` : ''}{stream.name}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}

export function TeacherSubjectPage() {
  const queryClient = useQueryClient();
  const {
    selectedYearId,
    selectedTermId,
    selectedSectionId,
    selectedYear,
    isCurrentPeriod,
    isUpcoming,
    isNextTerm,
  } = useAppContext();
  const { hasPermission, user } = useAuth();
  const { action, id, goTo, back } = useModuleRoute('teachers');
  const { navigateTo } = useDashboardRoute();
  const [assigningTeacherId, setAssigningTeacherId] = useState(null);
  const [assignForm, setAssignForm] = useState(EMPTY_ASSIGN_FORM);
  const [editingId, setEditingId] = useState(null);
  const [replacementTeacherId, setReplacementTeacherId] = useState('');
  const [subjectFilterId, setSubjectFilterId] = useState('');
  const [modalTeacherId, setModalTeacherId] = useState(null);
  const [page, setPage] = useState(1);

  const canPrepareNextTerm = ['admin', 'superadmin'].includes(user?.activeRole) &&
    isUpcoming && isNextTerm;
  const canManage = hasPermission('teacher_subjects.manage') &&
    (isCurrentPeriod || canPrepareNextTerm);
  const canView = hasPermission('teacher_subjects.view');

  const assignmentsQuery = useQuery({
    queryKey: ['lessons', 'teacher-subjects', selectedYearId, selectedTermId, selectedSectionId],
    queryFn: async () => (await api.get('/lessons/teacher-subjects')).data.data,
    enabled: Boolean(selectedYearId && canView),
  });

  useEffect(() => {
    setAssigningTeacherId(null);
    setAssignForm(EMPTY_ASSIGN_FORM);
    setEditingId(null);
    setReplacementTeacherId('');
    setSubjectFilterId('');
  }, [selectedYearId, selectedTermId, selectedSectionId]);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['lessons', 'teacher-subjects'] });
    queryClient.invalidateQueries({ queryKey: ['lessons', 'teachers'] });
    queryClient.invalidateQueries({ queryKey: ['lessons'] });
  };

  const createAssignment = useMutation({
    meta: { silentSuccess: true },
    mutationFn: async (payload) => api.post('/lessons/teacher-subjects', payload),
    onSuccess: (result) => {
      notifySuccess(result, 'Teacher assignment created.');
      back();
      setAssignForm(EMPTY_ASSIGN_FORM);
      refresh();
    },
  });

  const updateAssignment = useMutation({
    meta: { silentSuccess: true },
    mutationFn: async ({ id, nextTeacherId }) =>
      api.put(`/lessons/teacher-subjects/${id}`, { teacherId: Number(nextTeacherId) }),
    onSuccess: (result) => {
      notifySuccess(result, 'Teacher assignment updated.');
      back();
      setReplacementTeacherId('');
      refresh();
    },
  });

  const deleteAssignment = useMutation({
    meta: { silentSuccess: true },
    mutationFn: async (id) => api.delete(`/lessons/teacher-subjects/${id}`),
    onSuccess: (result) => {
      notifySuccess(result, 'Teacher assignment removed.');
      if (action === 'delete') back();
      refresh();
    },
  });

  const data = assignmentsQuery.data;
  const assignments = data?.assignments || EMPTY_ASSIGNMENTS;
  const subjects = data?.subjects || [];
  const grades = data?.grades || [];
  const streams = data?.streams || [];
  const sections = data?.sections || [];
  const teachers = data?.teachers || [];

  const visibleSections = useMemo(
    () => sections.filter((section) =>
      !selectedSectionId || Number(section.id) === Number(selectedSectionId)
    ),
    [sections, selectedSectionId]
  );
  const subjectsInScope = useMemo(
    () => subjects.filter((subject) =>
      !subject.section_id || visibleSections.some((section) => Number(section.id) === Number(subject.section_id))
    ),
    [subjects, visibleSections]
  );
  const teachersForAssignment = teachers.filter((teacher) =>
    !assignForm.sectionId ||
    (teacher.sectionIds || []).some((sectionId) => Number(sectionId) === Number(assignForm.sectionId))
  );

  useEffect(() => {
    if (!assignForm.teacherId || !assignForm.sectionId) return;
    const teacherMatchesSection = teachers.some((teacher) =>
      Number(teacher.id) === Number(assignForm.teacherId) &&
      (teacher.sectionIds || []).some((sectionId) => Number(sectionId) === Number(assignForm.sectionId))
    );
    if (!teacherMatchesSection) {
      setAssignForm((current) => ({ ...current, teacherId: '' }));
    }
  }, [assignForm.sectionId, assignForm.teacherId, teachers]);
  const openAssignmentForm = (teacherId) => {
    if (assigningTeacherId === teacherId) {
      back();
      return;
    }
    goTo('assign', teacherId === 'all' ? undefined : teacherId);
  };

  const submitAssignment = () => {
    const teacherId = assigningTeacherId === 'all' ? assignForm.teacherId : assigningTeacherId;
    if (!teacherId || !assignForm.subjectId || !assignForm.sectionId || !assignForm.gradeLevelId) return;
    createAssignment.mutate({
      teacherId: Number(teacherId),
      subjectId: Number(assignForm.subjectId),
      sectionId: Number(assignForm.sectionId),
      gradeLevelId: Number(assignForm.gradeLevelId),
      streamId: assignForm.streamId ? Number(assignForm.streamId) : null,
    });
  };

  const routeSyncKeyRef = useRef('');
  useEffect(() => {
    const key = `${action}:${id}`;
    if (routeSyncKeyRef.current === key) return;
    if (action === 'replace' && id) {
      const assignment = assignments.find((item) => Number(item.id) === Number(id));
      if (!assignment) return;
    }
    routeSyncKeyRef.current = key;
    if (action === 'assign') {
      const teacherId = id ? Number(id) : 'all';
      setAssigningTeacherId(teacherId);
      setModalTeacherId(id ? Number(id) : null);
      setAssignForm({ ...EMPTY_ASSIGN_FORM, teacherId: id || '' });
      setEditingId(null);
    } else if (action === 'replace' && id) {
      const assignment = assignments.find((item) => Number(item.id) === Number(id));
      setAssigningTeacherId(null);
      setEditingId(Number(id));
      if (assignment) {
        setReplacementTeacherId(String(assignment.teacher_id));
        setModalTeacherId(Number(assignment.teacher_id));
      }
    } else {
      setAssigningTeacherId(null);
      setEditingId(null);
      setReplacementTeacherId('');
    }
  }, [action, id, assignments]);

  useEffect(() => {
    if (!modalTeacherId && !assigningTeacherId && !editingId) return undefined;
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      if (assigningTeacherId === 'all') {
        openAssignmentForm('all');
      } else if (editingId) {
        setEditingId(null);
        setReplacementTeacherId('');
        back();
      } else if (assigningTeacherId) {
        openAssignmentForm(assigningTeacherId);
      } else {
        setModalTeacherId(null);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modalTeacherId, assigningTeacherId, editingId]);

  const removeAssignment = async (assignment) => {
    const confirmed = await confirmAction({
      title: 'Remove teacher assignment?',
      text: `Remove ${assignment.subject?.name || 'this subject'} from ${formatStaffName(assignment.teacher) || 'this teacher'}? Attendance history is not deleted.`,
      confirmText: 'Remove assignment',
    });
    if (confirmed) deleteAssignment.mutate(Number(assignment.id));
  };
  const deletingAssignment = action === 'delete'
    ? assignments.find((assignment) => Number(assignment.id) === Number(id))
    : null;

  return (
    <section className="space-y-4">
      <header>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-stone-900">
              {assigningTeacherId && assigningTeacherId !== 'all'
                ? formatStaffName(teachers.find((teacher) => Number(teacher.id) === Number(assigningTeacherId))) || 'Teachers'
                : 'Teachers'}
            </h2>
            <p className="mt-1 text-xs text-stone-500">
              {assigningTeacherId && assigningTeacherId !== 'all'
                ? 'Subjects and classes for this teacher'
                : <>Manage teacher assignments to subjects, classes, and streams{selectedYear?.name ? ` for ${selectedYear.name}` : ''}.</>}
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            {hasPermission('users.manage') && (
              <button
                type="button"
                onClick={() => navigateTo('users', 'create')}
                className="rounded-md border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
              >
                Add teacher
              </button>
            )}
            {canManage && (
              <button
                type="button"
                onClick={() => openAssignmentForm('all')}
                className="rounded-md bg-brand-primary px-3 py-2 text-xs font-semibold text-white hover:bg-brand-dark"
              >
                Assign
              </button>
            )}
          </div>
        </div>
      </header>

      {!selectedYearId ? (
        <div className="rounded-lg border border-stone-200 bg-white p-8 text-center text-xs text-stone-500">
          Select an academic year to manage teacher assignments.
        </div>
      ) : assignmentsQuery.isLoading ? (
        <div className="rounded-lg border border-stone-200 bg-white p-8 text-center text-xs text-stone-500">
          Loading teacher assignments…
        </div>
      ) : assignmentsQuery.isError ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-8 text-center text-xs text-red-700">
          Teacher assignments could not be loaded.
        </div>
      ) : teachers.length === 0 ? (
        <div className="rounded-lg border border-stone-200 bg-white p-8 text-center text-xs text-stone-500">
          No teachers are available in your permitted scope.
        </div>
      ) : (
        <>
          {canManage && assigningTeacherId === 'all' && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 p-4"
              onClick={() => openAssignmentForm('all')}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Assign teacher to a subject"
                className="max-h-[85vh] w-full max-w-2xl space-y-3 overflow-y-auto rounded-lg border border-stone-200 bg-white p-5"
                onClick={(event) => event.stopPropagation()}
              >
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-sm font-semibold text-stone-900">Assign teacher</h3>
                  <button
                    type="button"
                    aria-label="Close assign teacher form"
                    onClick={() => openAssignmentForm('all')}
                    className="rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-[10px] text-stone-600">
                    Teacher
                    <select
                      required
                      value={assignForm.teacherId}
                      onChange={(event) => setAssignForm({ ...assignForm, teacherId: event.target.value })}
                      className="mt-1 w-full rounded border border-stone-300 bg-white px-2 py-2 text-xs"
                    >
                      <option value="">Select teacher</option>
                      {teachersForAssignment.map((teacher) => (
                        <option key={teacher.id} value={teacher.id}>{formatStaffName(teacher)}</option>
                      ))}
                    </select>
                  </label>
                  <AssignmentScopeFields
                    form={assignForm}
                    setForm={setAssignForm}
                    sections={visibleSections}
                    grades={grades}
                    streams={streams}
                    subjects={subjectsInScope}
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => openAssignmentForm('all')}
                    className="rounded border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={
                      createAssignment.isPending ||
                      !assignForm.teacherId ||
                      !assignForm.subjectId ||
                      !assignForm.sectionId ||
                      !assignForm.gradeLevelId
                    }
                    onClick={submitAssignment}
                    className="rounded bg-brand-primary px-3 py-2 text-xs font-semibold text-white hover:bg-brand-dark disabled:opacity-40"
                  >
                    {createAssignment.isPending ? 'Saving…' : 'Assign teacher'}
                  </button>
                </div>
              </div>
            </div>
          )}
          {canView && (
            <label className="flex max-w-sm items-center gap-2 text-xs text-stone-600">
              Filter by subject
              <select
                value={subjectFilterId}
                onChange={(event) => {
                  setSubjectFilterId(event.target.value);
                  setPage(1);
                }}
                className="min-w-0 flex-1 rounded-md border border-stone-300 bg-white px-2.5 py-2 text-xs"
              >
                <option value="">All subjects</option>
                {subjectsInScope.map((subject) => (
                  <option key={subject.id} value={subject.id}>{subject.name}</option>
                ))}
              </select>
            </label>
          )}
          {(() => {
            const filteredTeachers = teachers.filter((teacher) => (
              !subjectFilterId || assignments.some((assignment) =>
                Number(assignment.teacher_id) === Number(teacher.id) &&
                Number(assignment.subject_id) === Number(subjectFilterId)
              )
            ));
            const totalPages = Math.max(1, Math.ceil(filteredTeachers.length / PAGE_SIZE));
            const safePage = Math.min(page, totalPages);
            const pagedTeachers = filteredTeachers.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
            const modalTeacher = teachers.find((item) => Number(item.id) === Number(modalTeacherId)) || null;
            const modalAssignments = modalTeacher
              ? assignments.filter((assignment) => Number(assignment.teacher_id) === Number(modalTeacher.id))
              : [];
            const modalIsAssigning = modalTeacher && assigningTeacherId === modalTeacher.id;
            const editingAssignment = editingId
              ? assignments.find((item) => Number(item.id) === Number(editingId)) || null
              : null;

            return (
              <>
                <div className="overflow-hidden rounded-lg border border-stone-200 bg-white">
                  {filteredTeachers.length === 0 ? (
                    <p className="p-8 text-center text-xs text-stone-500">No teachers match the selected subject filter.</p>
                  ) : (
                    <>
                      <div className="divide-y divide-stone-100">
                        {pagedTeachers.map((teacher) => {
                          const teacherAssignments = assignments.filter((assignment) =>
                            Number(assignment.teacher_id) === Number(teacher.id)
                          );
                          return (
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
                                {teacherAssignments.length} {teacherAssignments.length === 1 ? 'assignment' : 'assignments'}
                              </span>
                            </button>
                          );
                        })}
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
                    onClick={() => {
                      setModalTeacherId(null);
                      if (assigningTeacherId === modalTeacher.id || editingId) back();
                    }}
                  >
                    <div
                      role="dialog"
                      aria-modal="true"
                      aria-labelledby="teacher-modal-title"
                      className="max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-lg border border-stone-200 bg-white shadow-sm shadow-stone-900/5"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <header className="flex items-center justify-between border-b border-stone-200 px-5 py-3.5">
                        <div>
                          <h3 id="teacher-modal-title" className="text-sm font-bold text-stone-900">
                            {formatStaffName(modalTeacher)}
                          </h3>
                          {modalTeacher.staff_number && (
                            <p className="mt-0.5 text-xs text-stone-500">{modalTeacher.staff_number}</p>
                          )}
                        </div>
                        <button
                          type="button"
                          aria-label="Close teacher details"
                          onClick={() => {
                            setModalTeacherId(null);
                            if (assigningTeacherId === modalTeacher.id || editingId) back();
                          }}
                          className="rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700 cursor-pointer"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </header>

                      <div className="space-y-4 p-5">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-xs font-semibold text-stone-700">
                            Subject assignments ({modalAssignments.length})
                          </h4>
                          {canManage && !modalIsAssigning && (
                            <button
                              type="button"
                              onClick={() => openAssignmentForm(modalTeacher.id)}
                              className="inline-flex items-center gap-1 rounded-md bg-brand-primary px-2.5 py-1.5 text-xs font-medium text-white hover:bg-brand-dark cursor-pointer"
                            >
                              <Plus className="h-3.5 w-3.5" /> Assign subject
                            </button>
                          )}
                        </div>

                        {modalAssignments.length > 0 ? (
                          <div className="divide-y divide-stone-100 rounded-md border border-stone-200">
                            {modalAssignments.map((assignment) => (
                              <div key={assignment.id} className="px-3.5 py-2.5">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="min-w-0 text-xs text-stone-800">
                                    <span className="font-semibold">{assignment.subject?.name || 'Subject'}</span>
                                    <span className="text-stone-400"> · </span>
                                    <span>
                                      {assignment.gradeLevel?.name || assignment.stream?.gradeLevel?.name || 'Class'} · {assignment.stream?.name || 'All streams'}
                                    </span>
                                  </div>
                                  {canManage && (
                                    <div className="flex shrink-0 gap-1">
                                      <button
                                        type="button"
                                        onClick={() => goTo('replace', assignment.id)}
                                        className="rounded p-1.5 text-brand-primary hover:bg-brand-tint cursor-pointer"
                                        aria-label={`Change teacher for ${assignment.subject?.name || 'assignment'}`}
                                      >
                                        <Pencil className="h-3.5 w-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={deleteAssignment.isPending}
                                        onClick={() => {
                                          setModalTeacherId(null);
                                          removeAssignment(assignment);
                                        }}
                                        className="rounded p-1.5 text-red-600 hover:bg-red-50 disabled:opacity-40 cursor-pointer"
                                        aria-label={`Remove ${assignment.subject?.name || 'assignment'}`}
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  )}
                                </div>

                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-stone-500">No subjects assigned in this scope.</p>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {canManage && modalIsAssigning && modalTeacher && (
                  <div
                    className="fixed inset-0 z-[60] flex items-center justify-center bg-stone-950/50 p-4"
                    onClick={() => openAssignmentForm(modalTeacher.id)}
                  >
                    <div
                      role="dialog"
                      aria-modal="true"
                      aria-label={`Assign a subject to ${formatStaffName(modalTeacher)}`}
                      className="max-h-[85vh] w-full max-w-lg space-y-3 overflow-y-auto rounded-lg border border-stone-200 bg-white p-5"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="text-sm font-semibold text-stone-900">Assign subject</h3>
                          <p className="mt-0.5 text-xs text-stone-500">{formatStaffName(modalTeacher)}</p>
                        </div>
                        <button
                          type="button"
                          aria-label="Close assign subject form"
                          onClick={() => openAssignmentForm(modalTeacher.id)}
                          className="rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                      <AssignmentScopeFields
                        form={assignForm}
                        setForm={setAssignForm}
                        sections={visibleSections}
                        grades={grades}
                        streams={streams}
                        subjects={subjectsInScope}
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => openAssignmentForm(modalTeacher.id)}
                          className="rounded border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={
                            createAssignment.isPending ||
                            !assignForm.subjectId ||
                            !assignForm.sectionId ||
                            !assignForm.gradeLevelId
                          }
                          onClick={submitAssignment}
                          className="rounded bg-brand-primary px-3 py-2 text-xs font-semibold text-white hover:bg-brand-dark disabled:opacity-40"
                        >
                          {createAssignment.isPending ? 'Saving…' : 'Assign'}
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {canManage && editingAssignment && (
                  <div
                    className="fixed inset-0 z-[60] flex items-center justify-center bg-stone-950/50 p-4"
                    onClick={() => {
                      setEditingId(null);
                      setReplacementTeacherId('');
                      back();
                    }}
                  >
                    <div
                      role="dialog"
                      aria-modal="true"
                      aria-label="Change teacher for assignment"
                      className="w-full max-w-lg space-y-3 rounded-lg border border-stone-200 bg-white p-5"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="text-sm font-semibold text-stone-900">Change teacher</h3>
                          <p className="mt-0.5 text-xs text-stone-500">
                            {editingAssignment.subject?.name || 'Subject'} ·{' '}
                            {editingAssignment.gradeLevel?.name || editingAssignment.stream?.gradeLevel?.name || 'Class'} ·{' '}
                            {editingAssignment.stream?.name || 'All streams'}
                          </p>
                        </div>
                        <button
                          type="button"
                          aria-label="Close change teacher form"
                          onClick={() => {
                            setEditingId(null);
                            setReplacementTeacherId('');
                            back();
                          }}
                          className="rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                      <label className="block text-xs font-medium text-stone-700">
                        Replacement teacher
                        <select
                          value={replacementTeacherId}
                          onChange={(event) => setReplacementTeacherId(event.target.value)}
                          className="mt-1 w-full rounded border border-stone-300 bg-white px-2.5 py-2 text-xs"
                        >
                          <option value="">Select teacher</option>
                          {teachers.filter((option) =>
                            (option.sectionIds || []).some((sectionId) =>
                              Number(sectionId) === Number(editingAssignment.section_id)
                            )
                          ).map((option) => (
                            <option key={option.id} value={option.id}>{formatStaffName(option)}</option>
                          ))}
                        </select>
                      </label>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(null);
                            setReplacementTeacherId('');
                            back();
                          }}
                          className="rounded border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={updateAssignment.isPending || !replacementTeacherId}
                          onClick={() => updateAssignment.mutate({
                            id: editingAssignment.id,
                            nextTeacherId: replacementTeacherId,
                          })}
                          className="rounded bg-brand-primary px-3 py-2 text-xs font-semibold text-white hover:bg-brand-dark disabled:opacity-40"
                        >
                          {updateAssignment.isPending ? 'Saving…' : 'Save'}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </>
            );
          })()}
        </>
      )}
    </section>
  );
}
