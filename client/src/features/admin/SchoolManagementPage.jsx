import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, X } from 'lucide-react';
import { PaginationBar } from '../../components/PaginationBar';
import { Modal } from '../../components/Modal';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/queryClient';
import { confirmAction, confirmWithPasscode, notifyError, notifySuccess } from '../../lib/notifications';
import { computeTermWeeks, formatDate } from '../../lib/dateTime';
import { formatStaffName } from '../../lib/staffName';
import { DateInput } from '../../components/FormattedInputs';
import { useAppContext } from '../../context/AppContext';
import { useAuth } from '../auth/useAuth';
import { useDashboardRoute, useModuleRoute } from '../dashboards/DashboardRouteContext';
import { DownloadButtons } from '../../lib/downloads';

const fieldClass =
  'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs focus:outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15';
const buttonClass =
  'rounded-lg bg-brand-primary px-3 py-2 text-xs font-medium text-white hover:bg-brand-dark disabled:opacity-50';
const secondaryButtonClass =
  'rounded-lg border border-stone-300 px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50';

const emptyParentDetails = () => ({
  fullName: '',
  email: '',
  phone: '',
  relationship: 'GUARDIAN',
});

function getLatestEnrollment(enrollments) {
  return enrollments.reduce((latest, enrollment) => {
    if (!latest) return enrollment;
    const year = Number(enrollment.academicYear?.year_number || 0);
    const latestYear = Number(latest.academicYear?.year_number || 0);
    const term = Number(enrollment.term?.term_number || 0);
    const latestTerm = Number(latest.term?.term_number || 0);
    return year > latestYear ||
      (year === latestYear && term > latestTerm) ||
      (year === latestYear && term === latestTerm && enrollment.id > latest.id)
      ? enrollment
      : latest;
  }, null);
}

export function SchoolManagementPage({ section, streamFilter = null, readOnly = false }) {
  if (section === 'students') {
    return <StudentsManager streamFilter={streamFilter} />;
  }
  if (section === 'calendar') return <CalendarManager />;
  if (section === 'subjects') return <SubjectsManager readOnly={readOnly} />;
  return <AcademicsManager />;
}

function StudentsManager({ streamFilter, embedded = false }) {
  const qc = useQueryClient();
  const { selectedYearId, selectedTermId, selectedSectionId } = useAppContext();
  const { user, hasPermission } = useAuth();
  const studentsRoute = useModuleRoute('students');
  const academicsRoute = useModuleRoute('academics');
  const academicsRouteRoot = academicsRoute.route.slice(0, 5);
  const action = embedded ? academicsRoute.route[5] || null : studentsRoute.action;
  const id = embedded ? academicsRoute.route[6] || null : studentsRoute.id;
  const goTo = embedded
    ? (...parts) => academicsRoute.goTo(...academicsRouteRoot, ...parts)
    : studentsRoute.goTo;
  const back = embedded
    ? () => academicsRoute.goTo(...academicsRouteRoot)
    : studentsRoute.back;
  const isClassTeacher = user?.activeRole === 'class_teacher';
  const isAcademicChair = user?.activeRole === 'academic_chair';
  const canManageLearners = hasPermission('learners.manage');
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState({
    admissionNumber: '',
    fullName: '',
    notes: '',
    academicYearId: selectedYearId ? String(selectedYearId) : '',
    termId: selectedTermId ? String(selectedTermId) : '',
    gradeLevelId: streamFilter ? String(streamFilter.gradeId) : '',
    streamId: streamFilter ? String(streamFilter.id) : '',
    parents: [emptyParentDetails(), emptyParentDetails()],
  });
  const [syncOpen, setSyncOpen] = useState(false);
  const [syncTargetYearId, setSyncTargetYearId] = useState('');
  const [syncTargetTermId, setSyncTargetTermId] = useState('');
  const [syncPreview, setSyncPreview] = useState(null);
  const [syncSelections, setSyncSelections] = useState({});

  const studentsQuery = useQuery({
    queryKey: [
      'learners',
      'manage',
      streamFilter?.id ?? 'all',
      user?.id,
      user?.activeRole,
      selectedYearId,
      selectedTermId,
      selectedSectionId,
    ],
    queryFn: async () => {
      const res = await api.get('/learners/manage', {
        params: streamFilter ? { streamId: streamFilter.id } : {},
      });
      return res.data.data || [];
    },
  });
  const calendarQuery = useQuery({
    queryKey: queryKeys.calendarContext(selectedSectionId),
    queryFn: async () => {
      const res = await api.get('/academic-calendar/context');
      return res.data.data;
    },
  });
  const academicsQuery = useQuery({
    queryKey: queryKeys.academicsReference({
      academicYearId: selectedYearId,
      termId: selectedTermId,
      sectionId: selectedSectionId,
      userId: user?.id,
      activeRole: user?.activeRole,
    }),
    queryFn: async () => {
      const res = await api.get('/academics/reference');
      return res.data.data;
    },
  });
  const saveMutation = useMutation({
    mutationFn: async (payload) => {
      const { studentId, ...body } = payload;
      const res = studentId
        ? await api.put(`/learners/${studentId}`, body)
        : await api.post('/learners', body);
      return res.data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['learners'] });
      qc.invalidateQueries({ queryKey: ['parent-directory'] });
      qc.invalidateQueries({ queryKey: ['parent-student-search'] });
      back();
      setFormOpen(false);
      setEditingId(null);
    },
  });
  const deleteMutation = useMutation({
    mutationFn: async ({ studentId, passcode }) =>
      api.delete(`/learners/${studentId}`, { data: { passcode } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['learners'] });
      qc.invalidateQueries({ queryKey: ['parent-directory'] });
      qc.invalidateQueries({ queryKey: ['parent-student-search'] });
      back();
    },
  });
  const syncPreviewQuery = useQuery({
    queryKey: ['learners', 'sync-preview', syncTargetYearId, syncTargetTermId, user?.id, user?.activeRole, selectedYearId, selectedTermId, selectedSectionId],
    queryFn: async () => {
      const res = await api.get('/learners/sync-preview', {
        params: { targetAcademicYearId: syncTargetYearId, targetTermId: syncTargetTermId },
      });
      return res.data.data;
    },
    enabled: Boolean(syncTargetYearId && syncTargetTermId),
  });
  const syncConfirmMutation = useMutation({
    mutationFn: async () => {
      const selections = Object.entries(syncSelections).map(([studentId, sel]) => ({
        studentId: Number(studentId),
        fromEnrollmentId: Number(sel.fromEnrollmentId),
        promote: Boolean(sel.promote),
        targetGradeLevelId: sel.targetGradeLevelId ? Number(sel.targetGradeLevelId) : null,
        targetStreamId: sel.targetStreamId ? Number(sel.targetStreamId) : null,
      }));
      const res = await api.post('/learners/sync-confirm', {
        targetAcademicYearId: Number(syncTargetYearId),
        targetTermId: Number(syncTargetTermId),
        selections,
      });
      return res.data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['learners'] });
      setSyncOpen(false);
      setSyncPreview(null);
      setSyncSelections({});
      setSyncTargetYearId('');
      setSyncTargetTermId('');
    },
  });

  const years = calendarQuery.data?.academicYears || [];
  const selectedYear = years.find((year) => String(year.id) === form.academicYearId);
  const grades = academicsQuery.data?.grades || [];
  const permittedStreamIds = (user?.authScope?.streamIds || []).map(Number);
  const assignedStream = isClassTeacher
    ? grades
        .flatMap((grade) => grade.streams.map((stream) => ({ ...stream, grade })))
        .find((stream) =>
          permittedStreamIds.includes(Number(stream.id)) &&
          (!selectedSectionId || Number(stream.grade.section_id) === Number(selectedSectionId))
        )
    : null;
  const assignedGradeId =
    assignedStream?.grade_level_id ?? (Number(user?.authScope?.gradeLevelIds?.[0]) || null);
  const allowedGradeIds = isClassTeacher
    ? assignedGradeId ? [assignedGradeId] : []
    : isAcademicChair
      ? user?.authScope?.gradeLevelIds || []
      : null;
  const availableGrades = allowedGradeIds
    ? grades.filter((grade) => allowedGradeIds.map(Number).includes(grade.id))
    : grades;
  const firstAvailableGradeId = availableGrades[0]?.id;
  const selectedGrade = availableGrades.find((grade) => String(grade.id) === form.gradeLevelId);
  const streams = selectedGrade?.streams || [];

  useEffect(() => {
    if (editingId || streamFilter) return;
    if (isClassTeacher && assignedStream && form.streamId !== String(assignedStream.id)) {
      setForm((current) => ({
        ...current,
        gradeLevelId: String(assignedStream.grade_level_id),
        streamId: String(assignedStream.id),
      }));
      return;
    }
    if (
      isAcademicChair &&
      firstAvailableGradeId &&
      !availableGrades.some((grade) => String(grade.id) === form.gradeLevelId)
    ) {
      setForm((current) => ({
        ...current,
        gradeLevelId: String(firstAvailableGradeId),
        streamId: '',
      }));
    }
  }, [
    editingId,
    streamFilter,
    isClassTeacher,
    assignedStream?.id,
    assignedStream?.grade_level_id,
    isAcademicChair,
    firstAvailableGradeId,
    form.gradeLevelId,
    form.streamId,
  ]);

  const resetForm = () => {
    setEditingId(null);
    setForm({
      admissionNumber: '',
      fullName: '',
      notes: '',
      academicYearId: selectedYearId ? String(selectedYearId) : String(years.find((year) => year.is_current)?.id || ''),
      termId: selectedTermId ? String(selectedTermId) : '',
      gradeLevelId: streamFilter
        ? String(streamFilter.gradeId)
        : isClassTeacher && assignedStream
          ? String(assignedStream.grade_level_id)
          : isAcademicChair
            ? String(availableGrades[0]?.id || '')
            : '',
      streamId: streamFilter
        ? String(streamFilter.id)
        : isClassTeacher && assignedStream
          ? String(assignedStream.id)
          : '',
      parents: [emptyParentDetails(), emptyParentDetails()],
    });
  };

  const beginEdit = (student) => {
    setEditingId(student.id);
    setForm({
      admissionNumber: student.admission_number,
      fullName: student.full_name,
      notes: student.notes || '',
      academicYearId: '',
      termId: '',
      gradeLevelId: '',
      streamId: '',
      parents: [emptyParentDetails(), emptyParentDetails()],
    });
    setFormOpen(true);
    goTo('edit', student.id);
  };

  useEffect(() => {
    if (action === 'create') {
      resetForm();
      setFormOpen(true);
      return;
    }
    if (action === 'edit' && id) {
      const student = (studentsQuery.data || []).find((item) => Number(item.id) === Number(id));
      if (student && Number(editingId) !== Number(student.id)) beginEdit(student);
      return;
    }
    setFormOpen(false);
    setEditingId(null);
  }, [action, id, editingId, selectedYearId, selectedTermId, action === 'edit' ? studentsQuery.data : null]);

  const submit = (event) => {
    event.preventDefault();
    const payload = {
      studentId: editingId,
      admissionNumber: form.admissionNumber,
      fullName: form.fullName,
      notes: form.notes,
    };
    if (!editingId) {
      const selectedGradeId = streamFilter
        ? Number(streamFilter.gradeId)
        : isClassTeacher
          ? assignedStream?.grade_level_id
          : Number(form.gradeLevelId);
      const selectedStreamId = streamFilter
        ? Number(streamFilter.id)
        : isClassTeacher
          ? assignedStream?.id
          : Number(form.streamId);
      payload.enrollment = {
        academicYearId: Number(form.academicYearId),
        termId: Number(form.termId),
        gradeLevelId: selectedGradeId,
        streamId: selectedStreamId,
      };
      payload.parents = form.parents.filter((parent) => (
        parent.fullName.trim() || parent.email.trim() || parent.phone.trim()
      ));
    }
    saveMutation.mutate(payload);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-bold text-stone-900">Students</h2>
          <p className="text-xs text-stone-500">
            {streamFilter
              ? `Showing students enrolled in ${streamFilter.gradeName} ${streamFilter.name}.`
              : isClassTeacher
                ? `Manage students in ${user.assignmentHeading || 'your assigned stream'} only.`
                : isAcademicChair
                  ? `Manage students across the streams in ${user.assignmentHeading || 'your assigned class'}.`
                  : 'Create records with an initial class and term enrollment.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canManageLearners && <button
            type="button"
            className={buttonClass}
            disabled={
              (isClassTeacher && !assignedStream) ||
              (isAcademicChair && availableGrades.length === 0)
            }
            onClick={() => {
              if (formOpen && !editingId) {
                back();
              } else {
                resetForm();
                setFormOpen(true);
                goTo('create');
              }
            }}
          >
            {formOpen && !editingId ? 'Close form' : 'Add student'}
          </button>}
          {(['superadmin', 'admin'].includes(user?.activeRole)) && <button
            type="button"
            className={buttonClass}
            disabled={!selectedYearId || !selectedTermId}
            onClick={() => {
              setSyncOpen(true);
              // default target = next year after current
              const years = calendarQuery.data?.academicYears || [];
              const current = years.find((y) => y.is_current);
              const next = years.find((y) => y.year_number === (current ? current.year_number + 1 : 0));
              setSyncTargetYearId(next ? String(next.id) : '');
              setSyncTargetTermId('');
              setSyncPreview(null);
              setSyncSelections({});
            }}
          >
            {syncOpen ? 'Close sync' : 'Sync to next year'}
          </button>}
        </div>
      </div>

      {((isClassTeacher && !assignedStream) ||
        (isAcademicChair && availableGrades.length === 0)) && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
          {isClassTeacher
            ? 'A stream must be assigned to your account before you can manage students.'
            : 'A class must be assigned to your account before you can manage students.'}
        </p>
      )}

      {canManageLearners && formOpen && (
        <Modal
          open={formOpen}
          onClose={() => { back(); setFormOpen(false); setEditingId(null); }}
          title={editingId ? 'Edit student' : 'New student'}
          wide
        >
        <form onSubmit={submit} className="space-y-4" aria-label={editingId ? 'Edit student form' : 'New student form'}>
          <h3 className="text-sm font-semibold text-stone-900">{editingId ? 'Edit student' : 'New student'}</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-medium text-stone-700">
              Admission number *
              <input required value={form.admissionNumber} onChange={(e) => setForm({ ...form, admissionNumber: e.target.value })} className={fieldClass} />
            </label>
            <label className="space-y-1 text-xs font-medium text-stone-700">
              Full name *
              <input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className={fieldClass} />
            </label>
            <label className="space-y-1 text-xs font-medium text-stone-700 sm:col-span-2">
              Notes
              <textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={fieldClass} />
            </label>
          </div>
          {!editingId && (
            <div className="border-t border-stone-100 pt-4">
              <h4 className="mb-3 text-xs font-semibold text-stone-800">Initial enrollment</h4>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className="space-y-1 text-xs font-medium text-stone-700">
                  Academic year *
                  <select
                    required
                    value={form.academicYearId}
                    onChange={(e) => {
                      const year = years.find((item) => String(item.id) === e.target.value);
                      setForm({ ...form, academicYearId: e.target.value, termId: String(year?.terms?.find((term) => term.is_current)?.id || year?.terms?.[0]?.id || '') });
                    }}
                    className={fieldClass}
                  >
                    <option value="">Select year</option>
                    {years.map((year) => <option key={year.id} value={year.id}>{year.name}</option>)}
                  </select>
                </label>
                <label className="space-y-1 text-xs font-medium text-stone-700">
                  Term *
                  <select required value={form.termId} onChange={(e) => setForm({ ...form, termId: e.target.value })} className={fieldClass}>
                    <option value="">Select term</option>
                    {(selectedYear?.terms || []).map((term) => <option key={term.id} value={term.id}>{term.name}</option>)}
                  </select>
                </label>
                {streamFilter || isClassTeacher ? (
                  <>
                    <label className="space-y-1 text-xs font-medium text-stone-700">
                      Class *
                      <input
                        readOnly
                        required
                        value={streamFilter?.gradeName || availableGrades.find((grade) => grade.id === assignedGradeId)?.name || ''}
                        className={`${fieldClass} bg-stone-50`}
                      />
                    </label>
                    <label className="space-y-1 text-xs font-medium text-stone-700">
                      Stream *
                      <input
                        readOnly
                        required
                        value={
                          streamFilter
                            ? `${streamFilter.name} (${streamFilter.code})`
                            : assignedStream
                              ? `${assignedStream.name} (${assignedStream.code})`
                              : ''
                        }
                        className={`${fieldClass} bg-stone-50`}
                      />
                    </label>
                  </>
                ) : (
                  <>
                    <label className="space-y-1 text-xs font-medium text-stone-700">
                      Class *
                      <select required value={form.gradeLevelId} onChange={(e) => setForm({ ...form, gradeLevelId: e.target.value, streamId: '' })} className={fieldClass}>
                        <option value="">Select class</option>
                        {availableGrades.map((grade) => <option key={grade.id} value={grade.id}>{grade.name}</option>)}
                      </select>
                    </label>
                    <label className="space-y-1 text-xs font-medium text-stone-700">
                      Stream *
                      <select required value={form.streamId} onChange={(e) => setForm({ ...form, streamId: e.target.value })} className={fieldClass}>
                        <option value="">Select stream</option>
                        {streams.map((stream) => <option key={stream.id} value={stream.id}>{stream.name} ({stream.code})</option>)}
                      </select>
                    </label>
                  </>
                )}
              </div>
            </div>
          )}
          {!editingId && (
            <div className="border-t border-stone-100 pt-4">
              <h4 className="mb-1 text-xs font-semibold text-stone-800">Parent or guardian details</h4>
              <p className="mb-3 text-[11px] text-stone-500">
                Add at least one parent. A second parent is optional. The normalized phone is the temporary password.
              </p>
              <div className="grid gap-4 lg:grid-cols-2">
                {form.parents.map((parent, index) => {
                  const hasDetails = Boolean(parent.fullName.trim() || parent.email.trim() || parent.phone.trim());
                  return (
                    <fieldset key={index} className="rounded-lg border border-stone-200 p-3">
                      <legend className="px-1 text-xs font-semibold text-stone-700">
                        Parent {index + 1} {index === 0 ? '(required)' : '(optional)'}
                      </legend>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="space-y-1 text-xs font-medium text-stone-700">
                          Full name {index === 0 || hasDetails ? '*' : ''}
                          <input
                            required={index === 0 || hasDetails}
                            value={parent.fullName}
                            onChange={(event) => {
                              const parents = [...form.parents];
                              parents[index] = { ...parent, fullName: event.target.value };
                              setForm({ ...form, parents });
                            }}
                            className={fieldClass}
                          />
                        </label>
                        <label className="space-y-1 text-xs font-medium text-stone-700">
                          Phone {index === 0 || hasDetails ? '*' : ''}
                          <input
                            required={index === 0 || hasDetails}
                            type="tel"
                            value={parent.phone}
                            onChange={(event) => {
                              const parents = [...form.parents];
                              parents[index] = { ...parent, phone: event.target.value };
                              setForm({ ...form, parents });
                            }}
                            placeholder="0712345678 or +254712345678"
                            className={fieldClass}
                          />
                        </label>
                        <label className="space-y-1 text-xs font-medium text-stone-700">
                          Email (optional)
                          <input
                            type="email"
                            value={parent.email}
                            onChange={(event) => {
                              const parents = [...form.parents];
                              parents[index] = { ...parent, email: event.target.value };
                              setForm({ ...form, parents });
                            }}
                            className={fieldClass}
                          />
                        </label>
                        <label className="space-y-1 text-xs font-medium text-stone-700">
                          Relationship *
                          <select
                            value={parent.relationship}
                            onChange={(event) => {
                              const parents = [...form.parents];
                              parents[index] = { ...parent, relationship: event.target.value };
                              setForm({ ...form, parents });
                            }}
                            className={fieldClass}
                          >
                            <option value="MOTHER">Mother</option>
                            <option value="FATHER">Father</option>
                            <option value="GUARDIAN">Guardian</option>
                          </select>
                        </label>
                      </div>
                    </fieldset>
                  );
                })}
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" className={secondaryButtonClass} onClick={() => { back(); setFormOpen(false); setEditingId(null); }}>Cancel</button>
            <button type="submit" className={buttonClass} disabled={saveMutation.isPending}>{saveMutation.isPending ? 'Saving…' : 'Save student'}</button>
          </div>
        </form>
        </Modal>
      )}

      <div className="overflow-hidden rounded-lg border border-stone-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] text-left text-xs">
            <thead className="border-b border-stone-200 bg-stone-50 text-stone-500">
              <tr>
                <th className="px-4 py-3">Admission</th>
                <th className="px-4 py-3">Student</th>
                <th className="px-4 py-3">{streamFilter ? 'Enrollment in stream' : 'Current enrollment'}</th>
                <th className="px-4 py-3">Status</th>
                {canManageLearners && <th className="px-4 py-3">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {studentsQuery.isLoading ? (
                <tr><td colSpan={canManageLearners ? 5 : 4} className="px-4 py-8 text-center text-stone-400">Loading students…</td></tr>
              ) : (studentsQuery.data || []).length === 0 ? (
                <tr><td colSpan={canManageLearners ? 5 : 4} className="px-4 py-8 text-center text-stone-400">
                  {streamFilter
                    ? `No students found in ${streamFilter.gradeName} ${streamFilter.name}.`
                    : isClassTeacher
                      ? `No students found in ${user.assignmentHeading || 'your assigned stream'}.`
                      : isAcademicChair
                        ? `No students found in ${user.assignmentHeading || 'your assigned class'}.`
                        : 'No students found.'}
                </td></tr>
              ) : studentsQuery.data.map((student) => {
                const enrollment = getLatestEnrollment(student.enrollments || []);
                return (
                  <tr key={student.id}>
                    <td className="px-4 py-3 font-medium text-stone-700">{student.admission_number}</td>
                    <td className="px-4 py-3 font-semibold text-stone-900">{student.full_name}</td>
                    <td className="px-4 py-3 text-stone-600">{enrollment ? `${enrollment.gradeLevel?.name || ''} ${enrollment.stream?.name || ''} · ${enrollment.academicYear?.name || ''} ${enrollment.term?.name || ''}` : 'Not enrolled'}</td>
                    <td className="px-4 py-3 text-stone-600">{enrollment?.enrollment_status || student.current_status}</td>
                    {canManageLearners && <td className="px-4 py-3">
                      <div className="flex gap-2">
                        <button type="button" onClick={() => beginEdit(student)} className="text-brand-primary hover:underline">Edit</button>
                        {(['superadmin', 'admin'].includes(user?.activeRole)) && (
                          <button
                            type="button"
                            disabled={deleteMutation.isPending}
                            onClick={async () => {
                              const passcode = await confirmWithPasscode({
                                title: 'Delete student?',
                                text: `Deleting ${student.full_name} (${student.admission_number}) will permanently remove their enrollment, attendance, payment, and parent-link records. This cannot be undone.`,
                                confirmText: 'Delete student',
                              });
                              if (passcode) {
                                deleteMutation.mutate({ studentId: Number(student.id), passcode });
                              }
                            }}
                            className="text-red-700 hover:underline disabled:opacity-50"
                          >Delete</button>
                        )}
                      </div>
                    </td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {syncOpen && (
        <section className="rounded-lg border border-stone-200 bg-white">
          <div className="border-b border-stone-100 px-5 py-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-stone-900">Sync students to next academic year</h3>
            <button type="button" onClick={() => setSyncOpen(false)} className="text-stone-500 hover:text-stone-900">Close</button>
          </div>
          <div className="p-4 space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="space-y-1 text-xs font-medium text-stone-700">
                Target academic year *
                <select
                  required
                  value={syncTargetYearId}
                  onChange={(e) => {
                    setSyncTargetYearId(e.target.value);
                    setSyncTargetTermId('');
                    setSyncPreview(null);
                    setSyncSelections({});
                  }}
                  className={fieldClass}
                >
                  <option value="">Select year</option>
                  {(calendarQuery.data?.academicYears || []).map((year) => (
                    <option key={year.id} value={year.id}>{year.name}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs font-medium text-stone-700">
                Target term *
                <select
                  required
                  value={syncTargetTermId}
                  onChange={(e) => setSyncTargetTermId(e.target.value)}
                  className={fieldClass}
                  disabled={!syncTargetYearId}
                >
                  <option value="">Select term</option>
                  {(calendarQuery.data?.academicYears || [])
                    .find((y) => String(y.id) === syncTargetYearId)
                    ?.terms?.map((term) => (
                      <option key={term.id} value={term.id}>{term.name}</option>
                    )) || []}
                </select>
              </label>
              <button
                type="button"
                onClick={() => {
                  if (!syncTargetYearId || !syncTargetTermId) return;
                }}
                className={buttonClass}
                disabled={!syncTargetYearId || !syncTargetTermId || syncPreviewQuery.isFetching}
              >
                {syncPreviewQuery.isFetching ? 'Loading…' : 'Preview sync'}
              </button>
            </div>

            {syncPreview && (
              <div className="space-y-3">
                <div className="flex items-center justify-between border-b border-stone-100 pb-2">
                  <span className="text-xs font-semibold text-stone-800">
                    {syncPreview.students.length} student(s) in current year
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const all = {};
                        syncPreview.students.forEach((s) => {
                          all[s.studentId] = {
                            fromEnrollmentId: s.fromEnrollmentId,
                            promote: s.promotable,
                            targetGradeLevelId: s.suggestedGrade?.id ?? null,
                            targetStreamId: s.suggestedStream?.id ?? null,
                          };
                        });
                        setSyncSelections(all);
                      }}
                      className="text-xs text-brand-primary hover:underline"
                    >Select all promotable</button>
                    <button
                      type="button"
                      onClick={() => setSyncSelections({})}
                      className="text-xs text-stone-600 hover:underline"
                    >Clear all</button>
                  </div>
                </div>

                <div className="max-h-96 overflow-y-auto border border-stone-200 rounded-lg">
                  <table className="w-full text-left text-xs divide-y divide-stone-100">
                    <thead className="bg-stone-50 text-stone-500 uppercase tracking-wider text-[10px]">
                      <tr>
                        <th className="px-3 py-2 w-10"></th>
                        <th className="px-3 py-2">Student</th>
                        <th className="px-3 py-2">Current class / stream</th>
                        <th className="px-3 py-2">Suggested next class / stream</th>
                        <th className="px-3 py-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {syncPreview.students.map((s) => {
                        const sel = syncSelections[s.studentId] || {};
                        const isPromotable = s.promotable;
                        const selected = sel.promote === true;
                        return (
                          <tr key={s.studentId} className={selected ? 'bg-brand-tint' : ''}>
                            <td className="px-3 py-2">
                              <input
                                type="checkbox"
                                checked={selected}
                                disabled={!isPromotable}
                                onChange={() => {
                                  setSyncSelections((prev) => ({
                                    ...prev,
                                    [s.studentId]: {
                                      fromEnrollmentId: s.fromEnrollmentId,
                                      promote: !selected,
                                      targetGradeLevelId: s.suggestedGrade?.id ?? null,
                                      targetStreamId: s.suggestedStream?.id ?? null,
                                    },
                                  }));
                                }}
                                className="rounded text-brand-primary focus:ring-brand-700"
                              />
                            </td>
                            <td className="px-3 py-2 font-medium text-stone-900">
                              {s.fullName} <span className="font-normal text-stone-500">({s.admissionNumber})</span>
                            </td>
                            <td className="px-3 py-2 text-stone-600">
                              {s.currentSection} • {s.currentGrade} {s.currentStream}
                            </td>
                            <td className="px-3 py-2 text-stone-600">
                              {!isPromotable ? (
                                <span className="text-stone-400 italic">Exit / graduate</span>
                              ) : sel.promote === false ? (
                                <span className="text-amber-700">Will not sync (left)</span>
                              ) : (
                                `${s.suggestedGrade?.name || ''} {s.suggestedStream?.name || ''}`
                              )}
                            </td>
                            <td className="px-3 py-2 text-right">
                              {!isPromotable ? (
                                <span className="text-[10px] text-stone-400">n/a</span>
                              ) : selected ? (
                                <span className="text-[10px] text-brand-700 font-medium">Promote</span>
                              ) : (
                                <span className="text-[10px] text-amber-700">Skip</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setSyncOpen(false)}
                    className={secondaryButtonClass}
                  >Cancel</button>
                  <button
                    type="button"
                    onClick={async () => {
                      const selections = Object.entries(syncSelections).filter(
                        ([, sel]) => sel.promote === true
                      );
                      if (selections.length === 0) {
                        notifyError(new Error('Select at least one student to promote.'));
                        return;
                      }
                      const confirmed = await confirmAction({
                        title: 'Confirm student sync?',
                        text: `${selections.length} student(s) will be promoted to the next year. Unselected students will be marked as having left the school.`,
                        confirmText: 'Confirm sync',
                      });
                      if (confirmed) {
                        syncConfirmMutation.mutate();
                      }
                    }}
                    className={buttonClass}
                    disabled={syncConfirmMutation.isPending}
                  >
                    {syncConfirmMutation.isPending ? 'Syncing…' : 'Confirm sync'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

function CalendarManager() {
  const qc = useQueryClient();
  const { hydrateCalendar, selectedSectionId } = useAppContext();
  const { user } = useAuth();
  const { route, goTo, back } = useModuleRoute('calendar');
  const canSetCurrent = ['admin', 'superadmin'].includes(user?.activeRole);
  const [yearOpen, setYearOpen] = useState(false);
  const [termOpen, setTermOpen] = useState(false);
  const [editingYearId, setEditingYearId] = useState(null);
  const [editingTermId, setEditingTermId] = useState(null);
  const [yearForm, setYearForm] = useState({ yearNumber: '', name: '', startDate: '', endDate: '', status: 'OPEN' });
  const [termForm, setTermForm] = useState({ academicYearId: '', termNumber: '', name: '', startDate: '', endDate: '', status: 'OPEN' });
  const calendarQuery = useQuery({
    queryKey: queryKeys.calendarContext(selectedSectionId),
    queryFn: async () => {
      const res = await api.get('/academic-calendar/context');
      return res.data.data;
    },
  });
  useEffect(() => {
    const data = calendarQuery.data;
    if (data) hydrateCalendar(data.academicYears || [], data.sections || [], data);
  }, [calendarQuery.data, hydrateCalendar]);
  const refreshCalendar = () => qc.invalidateQueries({ queryKey: queryKeys.calendarContext(selectedSectionId) });
  const yearMutation = useMutation({
    mutationFn: async (payload) => {
      const { id, ...body } = payload;
      return id ? api.patch(`/academic-calendar/years/${id}`, body) : api.post('/academic-calendar/years', body);
    },
    onSuccess: () => {
      back();
      setYearOpen(false);
      setEditingYearId(null);
      refreshCalendar();
    },
  });
  const termMutation = useMutation({
    mutationFn: async (payload) => {
      const { id, ...body } = payload;
      return id ? api.patch(`/academic-calendar/terms/${id}`, body) : api.post('/academic-calendar/terms', body);
    },
    onSuccess: () => {
      back();
      setTermOpen(false);
      setEditingTermId(null);
      refreshCalendar();
    },
  });
  const actionMutation = useMutation({
    mutationFn: async ({ type, id, passcode }) =>
      api.delete(`/academic-calendar/${type === 'year' ? 'years' : 'terms'}/${id}`, { data: { passcode } }),
    onSuccess: async () => {
      await refreshCalendar();
      back();
    },
  });
  const activationMutation = useMutation({
    meta: { silentSuccess: true },
    mutationFn: async ({ type, id }) =>
      api.post(`/academic-calendar/${type === 'year' ? `years/${id}` : `terms/${id}`}/set-current`),
    onSuccess: async (response) => {
      await refreshCalendar();
      notifySuccess(response);
    },
  });
  const automaticActivationMutation = useMutation({
    meta: { silentSuccess: true },
    mutationFn: async () => api.post('/academic-calendar/activation/automatic'),
    onSuccess: async (response) => {
      await refreshCalendar();
      notifySuccess(response);
    },
  });
  const activationPending =
    activationMutation.isPending || automaticActivationMutation.isPending;
  const confirmSetCurrent = async (type, item) => {
    const confirmed = await confirmAction({
      title: 'Manually set this period current?',
      text: type === 'year'
        ? `${item.name} and the term covering today, the next upcoming term, or the most recently ended term will become current. Date-based activation will be paused until automatic mode is restored.`
        : `${item.name} and its academic year will become current. Date-based activation will be paused until automatic mode is restored.`,
      confirmText: 'Set current',
      danger: false,
    });
    if (confirmed) activationMutation.mutate({ type, id: item.id });
  };
  const confirmAutomaticActivation = async () => {
    const confirmed = await confirmAction({
      title: 'Return to date-based activation?',
      text: 'The current academic year and term will again be selected from their configured dates.',
      confirmText: 'Use calendar dates',
      danger: false,
    });
    if (confirmed) automaticActivationMutation.mutate();
  };

  const years = calendarQuery.data?.academicYears || [];
  const resetYear = () => setYearForm({ yearNumber: '', name: '', startDate: '', endDate: '', status: 'OPEN' });
  const resetTerm = () => setTermForm({ academicYearId: String(years.find((year) => year.is_current)?.id || years[0]?.id || ''), termNumber: '', name: '', startDate: '', endDate: '', status: 'OPEN' });
  const routeEntity = route[0];
  const routeAction = route[1];
  const routeId = route[2];
  const deletingYear = routeEntity === 'year' ? years.find((year) => Number(year.id) === Number(routeId)) : null;
  const routedTerm = routeEntity === 'term'
    ? years.flatMap((year) => year.terms || []).find((term) => Number(term.id) === Number(routeId))
    : null;

  useEffect(() => {
    if (routeEntity === 'year' && routeAction === 'create') {
      resetYear();
      setEditingYearId(null);
      setYearOpen(true);
      setTermOpen(false);
      return;
    }
    if (routeEntity === 'year' && routeAction === 'edit' && routeId) {
      const year = years.find((item) => Number(item.id) === Number(routeId));
      if (year) {
        setEditingYearId(year.id);
        setYearForm({
          yearNumber: year.year_number,
          name: year.name,
          startDate: year.start_date,
          endDate: year.end_date,
          status: year.status,
        });
        setYearOpen(true);
        setTermOpen(false);
      }
      return;
    }
    if (routeEntity === 'term' && routeAction === 'create') {
      resetTerm();
      setEditingTermId(null);
      setTermOpen(true);
      setYearOpen(false);
      return;
    }
    if (routeEntity === 'term' && routeAction === 'edit' && routeId) {
      const term = years.flatMap((year) => year.terms || []).find((item) => Number(item.id) === Number(routeId));
      const year = years.find((item) => item.terms?.some((termItem) => Number(termItem.id) === Number(routeId)));
      if (term && year) {
        setEditingTermId(term.id);
        setTermForm({
          academicYearId: String(year.id),
          termNumber: String(term.term_number),
          name: term.name,
          startDate: term.start_date,
          endDate: term.end_date,
          status: term.status,
        });
        setTermOpen(true);
        setYearOpen(false);
      }
      return;
    }
    setYearOpen(false);
    setTermOpen(false);
    setEditingYearId(null);
    setEditingTermId(null);
  }, [routeEntity, routeAction, routeId, calendarQuery.data?.academicYears]);

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-sm font-bold text-stone-900">Academic years &amp; terms</h2>
        <p className="text-xs text-stone-500">Choose automatic date-based activation, or set a period current manually. Deleting a year or term asks for your password and permanently removes everything recorded in it.</p>
      </div>
      {calendarQuery.data && (
        <div className={`flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-center sm:justify-between ${
          calendarQuery.data.manualOverride
            ? 'border-amber-200 bg-amber-50'
            : 'border-stone-200 bg-stone-50'
        }`}>
          <div className="text-xs">
            <p className={calendarQuery.data.manualOverride ? 'font-semibold text-amber-900' : 'font-semibold text-stone-800'}>
              Activation mode: {calendarQuery.data.manualOverride ? 'Manual' : 'Automatic (by dates)'}
            </p>
            <p className={calendarQuery.data.manualOverride ? 'mt-1 text-amber-900' : 'mt-1 text-stone-600'}>
              {calendarQuery.data.manualOverride
                ? 'The manually selected year and term stay current until you choose another period or return to automatic dates.'
                : 'The year and term matching today are current. Choose “Set current” on a period to switch to manual activation.'}
            </p>
          </div>
          {calendarQuery.data.manualOverride && canSetCurrent && (
            <button
              type="button"
              onClick={confirmAutomaticActivation}
              disabled={activationPending}
              className={secondaryButtonClass}
            >
              Use automatic dates
            </button>
          )}
        </div>
      )}
      <section className="rounded-lg border border-stone-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-stone-100 p-4 sm:flex-row sm:items-center sm:justify-between">
          <h3 className="text-sm font-semibold text-stone-900">Academic years</h3>
          <button type="button" className={buttonClass} onClick={() => (yearOpen ? back() : goTo('year', 'create'))}>Add academic year</button>
        </div>
        {yearOpen && (
          <Modal open={yearOpen} onClose={back} title={editingYearId ? 'Edit academic year' : 'Add academic year'}>
          <form
            className="grid grid-cols-1 gap-3"
            aria-label={editingYearId ? 'Edit academic year form' : 'Add academic year form'}
            onSubmit={(event) => {
              event.preventDefault();
              yearMutation.mutate({ ...yearForm, yearNumber: Number(yearForm.yearNumber), id: editingYearId });
            }}
          >
            <label className="space-y-1 text-xs font-medium text-stone-700">Year number *
              <input required type="number" min="1" step="1" disabled={Boolean(editingYearId)} value={yearForm.yearNumber} onChange={(e) => setYearForm({ ...yearForm, yearNumber: e.target.value })} className={fieldClass} />
            </label>
            <label className="space-y-1 text-xs font-medium text-stone-700">Name *
              <input required value={yearForm.name} onChange={(e) => setYearForm({ ...yearForm, name: e.target.value })} className={fieldClass} />
            </label>
            <label className="space-y-1 text-xs font-medium text-stone-700">Start date *
              <DateInput required value={yearForm.startDate} onValueChange={(startDate) => setYearForm({ ...yearForm, startDate })} className={fieldClass} />
            </label>
            <label className="space-y-1 text-xs font-medium text-stone-700">End date *
              <DateInput required value={yearForm.endDate} onValueChange={(endDate) => setYearForm({ ...yearForm, endDate })} className={fieldClass} />
            </label>
            <div className="flex items-end gap-2">
              <button className={buttonClass} disabled={yearMutation.isPending}>Save year</button>
              <button type="button" className={secondaryButtonClass} onClick={back}>Cancel</button>
            </div>
          </form>
          </Modal>
        )}
        <div className="divide-y divide-stone-100">
          {calendarQuery.isLoading ? <p className="p-4 text-xs text-stone-400">Loading calendar…</p> : years.length === 0 ? <p className="p-4 text-xs text-stone-500">No academic years yet. Add an academic year to get started.</p> : years.map((year) => (
            <div key={year.id} className="p-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <div className="font-semibold text-sm text-stone-900">
                    {year.name}{' '}
                    {year.is_current && (
                      <span className="ml-1 inline-flex items-center rounded bg-brand-tint px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-brand-primary">
                        Active{year.is_manually_current ? ' · Manual' : ''}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-stone-500">{formatDate(year.start_date)} – {formatDate(year.end_date)} · {year.status}</div>
                </div>
                <div className="flex gap-3 text-xs">
                  {year.is_current ? (
                    <span className="inline-flex items-center rounded bg-brand-tint px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-brand-primary">Active</span>
                  ) : canSetCurrent && !year.is_manually_current && (
                    <button
                      type="button"
                      disabled={activationPending || !(year.terms || []).length}
                      title="Uses the term covering today, next upcoming term, or most recently ended term"
                      className="text-brand-primary hover:underline disabled:opacity-50"
                      onClick={() => confirmSetCurrent('year', year)}
                    >
                      Set current
                    </button>
                  )}
                  <button type="button" className="text-brand-primary hover:underline" onClick={() => goTo('year', 'edit', year.id)}>Edit</button>
                  {(['superadmin', 'admin'].includes(user?.activeRole)) && (
                    <button
                      type="button"
                      className="text-red-700 hover:underline"
                      onClick={async () => {
                        try {
                          const passcode = await confirmWithPasscode({
                            title: 'Delete academic year?',
                            text: `Deleting ${year.name} will permanently remove all its terms, enrollments, timetable slots and sessions, staff assignments, fee structures, attendance, and payment records. This cannot be undone.`,
                            confirmText: 'Delete year',
                          });
                          if (passcode) {
                            actionMutation.mutate({ type: 'year', id: year.id, passcode });
                          }
                        } catch (err) {
                          notifyError(err);
                        }
                      }}
                    >Delete</button>
                  )}
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {(year.terms || []).map((term) => (
                  <div key={term.id} className="flex items-center gap-2 rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-xs">
                    <span className="font-medium text-stone-800">
                      {term.name}
                    </span>
                    {term.is_current && (
                      <span className="inline-flex items-center rounded bg-brand-tint px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-brand-primary">Active{term.is_manually_current ? ' · Manual' : ''}</span>
                    )}
                    <span className="text-stone-500">{formatDate(term.start_date)} – {formatDate(term.end_date)} · {(term.weeks?.length || computeTermWeeks(term.start_date, term.end_date).length)} weeks</span>
                    {term.is_current ? (
                      <span className="inline-flex items-center rounded bg-brand-tint px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-brand-primary">Active</span>
                    ) : canSetCurrent && !term.is_manually_current && (
                      <button
                        type="button"
                        disabled={activationPending}
                        className="text-brand-primary hover:underline disabled:opacity-50"
                        onClick={() => confirmSetCurrent('term', term)}
                      >
                        Set current
                      </button>
                    )}
                    <button type="button" className="text-brand-primary hover:underline" onClick={() => goTo('term', 'edit', term.id)}>Edit</button>
                    {(['superadmin', 'admin'].includes(user?.activeRole)) && (
                      <button
                        type="button"
                        className="text-red-700 hover:underline"
                        onClick={async () => {
                        try {
                          const passcode = await confirmWithPasscode({
                            title: 'Delete term?',
                            text: `Deleting ${term.name} will permanently remove all its enrollments, timetable slots and sessions, fee structures, attendance, and payment records. This cannot be undone.`,
                            confirmText: 'Delete term',
                          });
                          if (passcode) {
                            actionMutation.mutate({ type: 'term', id: term.id, passcode });
                          }
                        } catch (err) {
                          notifyError(err);
                        }
                      }}
                      >Delete</button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-lg border border-stone-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-stone-100 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div><h3 className="text-sm font-semibold text-stone-900">Terms</h3><p className="text-xs text-stone-500">Add a term to an academic year.</p></div>
          <button type="button" className={buttonClass} onClick={() => (termOpen ? back() : goTo('term', 'create'))}>Add term</button>
        </div>
        {termOpen && (
          <Modal open={termOpen} onClose={back} title={editingTermId ? 'Edit term' : 'Add term'}>
          <form
            className="grid grid-cols-1 gap-3"
            aria-label={editingTermId ? 'Edit term form' : 'Add term form'}
            onSubmit={(event) => {
              event.preventDefault();
              termMutation.mutate({ ...termForm, academicYearId: Number(termForm.academicYearId), termNumber: Number(termForm.termNumber), id: editingTermId });
            }}
          >
            <label className="space-y-1 text-xs font-medium text-stone-700">Academic year *
              <select required disabled={Boolean(editingTermId)} value={termForm.academicYearId} onChange={(e) => setTermForm({ ...termForm, academicYearId: e.target.value })} className={fieldClass}>
                <option value="">Select year</option>{years.map((year) => <option key={year.id} value={year.id}>{year.name}</option>)}
              </select>
            </label>
            <label className="space-y-1 text-xs font-medium text-stone-700">Term number *
              <input required type="number" min="1" disabled={Boolean(editingTermId)} value={termForm.termNumber} onChange={(e) => setTermForm({ ...termForm, termNumber: e.target.value })} className={fieldClass} />
            </label>
            <label className="space-y-1 text-xs font-medium text-stone-700">Name *
              <input required value={termForm.name} onChange={(e) => setTermForm({ ...termForm, name: e.target.value })} className={fieldClass} />
            </label>
            <label className="space-y-1 text-xs font-medium text-stone-700">Start date *
              <DateInput required value={termForm.startDate} onValueChange={(startDate) => setTermForm({ ...termForm, startDate })} className={fieldClass} />
            </label>
            <label className="space-y-1 text-xs font-medium text-stone-700">End date *
              <DateInput required value={termForm.endDate} onValueChange={(endDate) => setTermForm({ ...termForm, endDate })} className={fieldClass} />
            </label>
            {(() => {
              const weeks = computeTermWeeks(termForm.startDate, termForm.endDate);
              return weeks.length ? (
                <p className="text-[11px] text-stone-500">
                  Weeks auto-configured (starting Sunday): {weeks.length} week{weeks.length === 1 ? '' : 's'} · Week 1: {formatDate(weeks[0].weekStartDate)} – {formatDate(weeks[weeks.length - 1].weekEndDate)}
                </p>
              ) : null;
            })()}
            <div className="flex items-end gap-2">
              <button className={buttonClass} disabled={termMutation.isPending || !years.length}>Save term</button>
              <button type="button" className={secondaryButtonClass} onClick={back}>Cancel</button>
            </div>
          </form>
          </Modal>
        )}
      </section>
    </div>
  );
}

function AcademicsManager() {
  const { action, id, route, goTo, back } = useModuleRoute('academics');
  const selectedGradeId = action === 'class' ? Number(id) : null;
  if (selectedGradeId) {
    return (
      <StreamsManager
        gradeId={selectedGradeId}
        selectedStreamId={route[2] === 'stream' ? Number(route[3]) : null}
        onBack={back}
      />
    );
  }
  return <ClassesManager onViewStreams={(gradeId) => goTo('class', gradeId)} />;
}

function ClassesManager({ onViewStreams }) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const { selectedYearId, selectedTermId, selectedSectionId } = useAppContext();
  const { action, id, goTo, back } = useModuleRoute('academics');
  const { navigateTo } = useDashboardRoute();
  const [gradeOpen, setGradeOpen] = useState(false);
  const [editingGradeId, setEditingGradeId] = useState(null);
  const [gradePage, setGradePage] = useState(1);
  const [gradeForm, setGradeForm] = useState({ sectionId: '', gradeNumber: '', name: '', academicChairId: '', attendsRemedial: true });
  const referenceQuery = useQuery({
    queryKey: queryKeys.academicsReference({
      academicYearId: selectedYearId,
      termId: selectedTermId,
      sectionId: selectedSectionId,
      userId: user?.id,
      activeRole: user?.activeRole,
    }),
    queryFn: async () => {
      const res = await api.get('/academics/reference');
      return res.data.data;
    },
  });
  const assignmentOptionsQuery = useQuery({
    queryKey: ['academics', 'assignment-options', selectedYearId, selectedSectionId, user?.id, user?.activeRole],
    queryFn: async () => {
      const res = await api.get('/academics/assignment-options');
      return res.data.data;
    },
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['academics', 'reference'] });
  const refreshAssignments = () => qc.invalidateQueries({ queryKey: ['academics', 'assignment-options'] });
  const gradeMutation = useMutation({
    mutationFn: async (payload) => {
      const { id, ...body } = payload;
      return id ? api.put(`/academics/grades/${id}`, body) : api.post('/academics/grades', body);
    },
    onSuccess: () => { back(); setGradeOpen(false); setEditingGradeId(null); refresh(); refreshAssignments(); },
  });
  const deleteMutation = useMutation({
    mutationFn: async (gradeId) => api.delete(`/academics/grades/${gradeId}`),
    onSuccess: () => { back(); refresh(); },
  });

  const grades = referenceQuery.data?.grades || [];
  const sections = referenceQuery.data?.sections || [];
  const academicChairs = assignmentOptionsQuery.data?.academicChairs || [];
  const chairAssignments = assignmentOptionsQuery.data?.chairAssignments || [];
  const availableChairs = academicChairs.filter((user) =>
    (user.userSections || []).some((section) => Number(section.section_id) === Number(gradeForm.sectionId)) &&
    chairAssignments.every((assignment) =>
      Number(assignment.user_id) !== Number(user.id) ||
      Number(assignment.grade_level_id) === Number(editingGradeId)
    )
  );
  useEffect(() => {
    if (action === 'create') {
      const defaultSectionId = selectedSectionId
        ? String(selectedSectionId)
        : sections.length === 1
          ? String(sections[0].id)
          : '';
      setGradeOpen(true);
      setEditingGradeId(null);
      setGradeForm({ sectionId: defaultSectionId, gradeNumber: '', name: '', academicChairId: '', attendsRemedial: true });
      return;
    }
    if (action === 'edit' && id) {
      const grade = grades.find((item) => Number(item.id) === Number(id));
      if (grade) {
        const assignment = chairAssignments.find((item) => Number(item.grade_level_id) === Number(grade.id));
        setEditingGradeId(grade.id);
        setGradeForm({
          sectionId: String(grade.section_id),
          gradeNumber: String(grade.grade_number),
          name: grade.name,
          academicChairId: assignment ? String(assignment.user_id) : '',
          attendsRemedial: grade.attends_remedial === false || grade.attends_remedial === 0 ? false : true,
        });
        setGradeOpen(true);
      }
      return;
    }
    setGradeOpen(false);
    setEditingGradeId(null);
  }, [action, id, action === 'edit' ? referenceQuery.data?.grades : null, action === 'edit' ? assignmentOptionsQuery.data?.chairAssignments : null]);

  const openGradeEditor = (grade, assignment = null) => {
    if (grade) goTo('edit', grade.id);
    else goTo('create');
    setEditingGradeId(grade?.id ?? null);
    setGradeForm(grade ? {
      sectionId: String(grade.section_id),
      gradeNumber: String(grade.grade_number),
      name: grade.name,
      academicChairId: assignment ? String(assignment.user_id) : '',
      attendsRemedial: grade.attends_remedial === false || grade.attends_remedial === 0 ? false : true,
    } : { sectionId: '', gradeNumber: '', name: '', academicChairId: '', attendsRemedial: true });
    setGradeOpen(true);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-bold text-stone-900">Classes</h2>
          <p className="text-xs text-stone-500">Manage classes. Open a class to manage its streams.</p>
        </div>
        <div className="flex flex-wrap items-center shrink-0 gap-2">
          <DownloadButtons
            title="Classes"
            filename="classes"
            rows={grades}
            columns={[
              { key: 'name', label: 'Class' },
              { label: 'Section', value: (g) => g.section?.name || '' },
              { label: 'Streams', value: (g) => (g.streams || []).length },
              { label: 'Academic chair', value: (g) => formatStaffName(chairAssignments.find((a) => a.grade_level_id === g.id)?.user) || 'Not assigned' },
            ]}
          />
          <button
            type="button"
            className={secondaryButtonClass}
            onClick={() => navigateTo('subjects', 'create')}
          >Add subject</button>
          <button
            type="button"
            className={buttonClass}
            onClick={() => (gradeOpen && !editingGradeId ? back() : openGradeEditor(null))}
          >{gradeOpen && !editingGradeId ? 'Close form' : 'Add class'}</button>
        </div>
      </div>

      {gradeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 p-4" onClick={() => { back(); setGradeOpen(false); setEditingGradeId(null); }}>
          <div role="dialog" aria-modal="true" aria-label={editingGradeId ? 'Edit class' : 'Add class'} className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-lg border border-stone-200 bg-white p-5" onClick={(event) => event.stopPropagation()}>
            <div className="mb-3 flex items-start justify-between gap-3">
              <h3 className="text-sm font-semibold text-stone-900">{editingGradeId ? 'Edit class' : 'Add class'}</h3>
              <button type="button" aria-label="Close class form" onClick={() => { back(); setGradeOpen(false); setEditingGradeId(null); }} className="rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"><X className="h-4 w-4" /></button>
            </div>
        <form
          className="grid grid-cols-1 gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            gradeMutation.mutate({
              ...gradeForm,
              sectionId: Number(gradeForm.sectionId),
              gradeNumber: Number(gradeForm.gradeNumber),
              name: gradeForm.gradeNumber ? `Grade ${gradeForm.gradeNumber}` : gradeForm.name,
              academicChairId: gradeForm.academicChairId ? Number(gradeForm.academicChairId) : null,
              id: editingGradeId,
            });
          }}
        >
          {(!editingGradeId && (selectedSectionId || sections.length === 1)) ? (
            <div className="space-y-1 text-xs font-medium text-stone-700">Section
              <p className="rounded-md border border-stone-200 bg-stone-50 px-2.5 py-2 text-xs font-medium text-stone-800">{sections.find((section) => String(section.id) === String(gradeForm.sectionId))?.name || '—'}</p>
            </div>
          ) : (
            <label className="space-y-1 text-xs font-medium text-stone-700">Section *
              <select required value={gradeForm.sectionId} onChange={(event) => setGradeForm({ ...gradeForm, sectionId: event.target.value })} className={fieldClass}>
                <option value="">Select section</option>{sections.map((section) => <option key={section.id} value={section.id}>{section.name}</option>)}
              </select>
            </label>
          )}
          <label className="space-y-1 text-xs font-medium text-stone-700">Class ID *
            <input required type="number" min="1" disabled={Boolean(editingGradeId)} value={gradeForm.gradeNumber} onChange={(event) => setGradeForm({ ...gradeForm, gradeNumber: event.target.value })} className={fieldClass} />
          </label>
          <div className="space-y-1 text-xs font-medium text-stone-700">Class name
            <p className="rounded-md border border-stone-200 bg-stone-50 px-2.5 py-2 text-xs font-medium text-stone-800">{gradeForm.gradeNumber ? `Grade ${gradeForm.gradeNumber}` : 'Auto-generated from class ID'}</p>
          </div>
          <label className="space-y-1 text-xs font-medium text-stone-700">Academic chair
            <select disabled={assignmentOptionsQuery.isLoading || assignmentOptionsQuery.isError} value={gradeForm.academicChairId} onChange={(event) => setGradeForm({ ...gradeForm, academicChairId: event.target.value })} className={fieldClass}>
              <option value="">Not assigned</option>
              {availableChairs.map((user) => <option key={user.id} value={user.id}>{formatStaffName(user)}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2 text-xs font-medium text-stone-700">
            <input
              type="checkbox"
              checked={Boolean(gradeForm.attendsRemedial)}
              onChange={(event) => setGradeForm({ ...gradeForm, attendsRemedial: event.target.checked })}
              className="rounded border-stone-300 text-brand-primary focus:ring-brand-primary/30"
            />
            Attends remedial lessons
            <span className="font-normal text-stone-400">(unticked classes have no remedial timetable; the schoolwide fee still applies)</span>
          </label>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className={secondaryButtonClass} onClick={() => { back(); setGradeOpen(false); setEditingGradeId(null); }}>Cancel</button>
            <button className={buttonClass} disabled={gradeMutation.isPending || assignmentOptionsQuery.isLoading || assignmentOptionsQuery.isError}>Save class</button>
          </div>
        </form>
          </div>
        </div>
      )}

      <div className="overflow-hidden rounded-lg border border-stone-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-xs">
            <thead className="border-b border-stone-200 bg-stone-50 text-stone-500">
              <tr>
                <th className="px-4 py-3 font-medium">Class</th>
                <th className="px-4 py-3 font-medium">Section</th>
                <th className="px-4 py-3 font-medium">Academic Chair</th>
                <th className="px-4 py-3 font-medium">Streams</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {referenceQuery.isLoading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-stone-400">Loading classes…</td>
                </tr>
              ) : grades.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-stone-500">No classes found.</td>
                </tr>
              ) : grades.slice((Math.min(gradePage, Math.max(1, Math.ceil(grades.length / 10))) - 1) * 10, Math.min(gradePage, Math.max(1, Math.ceil(grades.length / 10))) * 10).map((grade) => {
                const chairAssignment = chairAssignments.find((assignment) => assignment.grade_level_id === grade.id);
                return (
                  <tr key={grade.id} className="hover:bg-stone-50/70">
                    <td className="px-4 py-3 font-semibold text-stone-900">
                      <button
                        type="button"
                        onClick={() => onViewStreams(grade.id)}
                        className="text-left hover:text-brand-primary hover:underline cursor-pointer"
                      >
                        {grade.name}
                      </button>
                      <span className="ml-1.5 font-normal text-stone-400">· Grade {grade.grade_number}</span>
                    </td>
                    <td className="px-4 py-3 text-stone-600">{grade.section?.name || 'Section'}</td>
                    <td className="px-4 py-3 text-stone-600">
                      {formatStaffName(chairAssignment?.user) || (
                        assignmentOptionsQuery.data ? (
                          <button
                            type="button"
                            disabled={!academicChairs.length}
                            className="font-medium text-brand-primary hover:underline disabled:opacity-50"
                            onClick={() => openGradeEditor(grade)}
                          >
                            Assign chair
                          </button>
                        ) : 'Not assigned'
                      )}
                    </td>
                    <td className="px-4 py-3 text-stone-600">
                      <button
                        type="button"
                        onClick={() => onViewStreams(grade.id)}
                        className="font-medium text-brand-primary hover:underline cursor-pointer"
                      >
                        {(grade.streams || []).length} streams
                      </button>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-3">
                        <button type="button" className="text-brand-primary hover:underline" onClick={() => onViewStreams(grade.id)}>Streams</button>
                        <button type="button" className="text-brand-primary hover:underline" onClick={() => openGradeEditor(grade, chairAssignment)}>Edit</button>
                        <button
                          type="button"
                          className="text-red-700 hover:underline"
                          disabled={deleteMutation.isPending}
                          onClick={async () => {
                            const confirmed = await confirmAction({
                              title: 'Delete class?',
                              text: `${grade.name} and its streams, timetable lessons, lesson history, student enrollments, fee structures, and staff assignments will be removed. This cannot be undone.`,
                              confirmText: 'Delete class',
                            });
                            if (confirmed) deleteMutation.mutate(Number(grade.id));
                          }}
                        >Delete</button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <PaginationBar
          page={Math.min(gradePage, Math.max(1, Math.ceil(grades.length / 10)))}
          totalPages={Math.max(1, Math.ceil(grades.length / 10))}
          totalItems={grades.length}
          onPageChange={setGradePage}
        />
      </div>
    </div>
  );
}

function StreamsManager({ gradeId, selectedStreamId, onBack }) {
  const qc = useQueryClient();
  const {
    selectedYearId,
    selectedTermId,
    selectedSectionId,
    isCurrentPeriod,
    isUpcoming,
    isNextTerm,
  } = useAppContext();
  const { hasPermission, user } = useAuth();
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState({ name: '', code: '', classTeacherId: '' });
  const { route, goTo } = useModuleRoute('academics');
  const streamRouteAction = route[2] === 'streams' ? route[3] : null;
  const streamRouteId = route[4];
  const activeStreamTab = route[4] === 'subjects' ? 'subjects' : 'overview';
  const [assigningSubjectId, setAssigningSubjectId] = useState(null);
  const [subjectAssignmentForm, setSubjectAssignmentForm] = useState({ teacherId: '' });
  const canViewSubjectAssignments = hasPermission('teacher_subjects.view');
  const canViewStudents = hasPermission('learners.view') || hasPermission('learners.manage');
  const canPrepareNextTerm = ['admin', 'superadmin'].includes(user?.activeRole) &&
    isUpcoming && isNextTerm;
  const canManageSubjectAssignments = hasPermission('teacher_subjects.manage') &&
    (isCurrentPeriod || canPrepareNextTerm);
  const referenceQuery = useQuery({
    queryKey: queryKeys.academicsReference({
      academicYearId: selectedYearId,
      termId: selectedTermId,
      sectionId: selectedSectionId,
      userId: user?.id,
      activeRole: user?.activeRole,
    }),
    queryFn: async () => {
      const res = await api.get('/academics/reference');
      return res.data.data;
    },
  });
  const assignmentOptionsQuery = useQuery({
    queryKey: ['academics', 'assignment-options', selectedYearId, selectedSectionId, user?.id, user?.activeRole],
    queryFn: async () => {
      const res = await api.get('/academics/assignment-options');
      return res.data.data;
    },
  });
  const subjectAssignmentsQuery = useQuery({
    queryKey: ['lessons', 'teacher-subjects', selectedYearId, selectedTermId, selectedSectionId],
    queryFn: async () => (await api.get('/lessons/teacher-subjects')).data.data,
    enabled: Boolean(selectedYearId && canViewSubjectAssignments),
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['academics', 'reference'] });
    qc.invalidateQueries({ queryKey: ['academics', 'assignment-options'] });
  };
  const saveMutation = useMutation({
    mutationFn: async (payload) => {
      const { id, ...body } = payload;
      return id ? api.put(`/academics/streams/${id}`, body) : api.post('/academics/streams', body);
    },
    onSuccess: () => {
      goTo('class', gradeId);
      setFormOpen(false);
      setEditingId(null);
      setForm({ name: '', code: '', classTeacherId: '' });
      refresh();
    },
  });
  const deleteMutation = useMutation({
    mutationFn: async (streamId) => api.delete(`/academics/streams/${streamId}`),
    onSuccess: () => {
      goTo('class', gradeId);
      refresh();
    },
  });
  const createSubjectAssignment = useMutation({
    meta: { silentSuccess: true },
    mutationFn: async ({ subjectId, teacherId, streamId }) => api.post('/lessons/teacher-subjects', {
      subjectId,
      teacherId,
      sectionId: grade.section_id,
      gradeLevelId: Number(gradeId),
      streamId,
    }),
    onSuccess: (result) => {
      notifySuccess(result, 'Teacher assigned to subject.');
      setAssigningSubjectId(null);
      setSubjectAssignmentForm({ teacherId: '' });
      qc.invalidateQueries({ queryKey: ['lessons', 'teacher-subjects'] });
      qc.invalidateQueries({ queryKey: ['lessons'] });
      qc.invalidateQueries({ queryKey: ['academics', 'reference'] });
    },
  });

  const grades = referenceQuery.data?.grades || [];
  const grade = grades.find((item) => item.id === gradeId);
  const streams = grade?.streams || [];
  const activeStream = streams.find((stream) => Number(stream.id) === Number(selectedStreamId));
  const classTeachers = assignmentOptionsQuery.data?.classTeachers || [];
  const teacherAssignments = assignmentOptionsQuery.data?.classTeacherAssignments || [];
  const subjectAssignmentData = subjectAssignmentsQuery.data;
  const sectionSubjects = (referenceQuery.data?.subjects || []).filter((subject) =>
    !subject.section_id || Number(subject.section_id) === Number(grade?.section_id)
  );
  const subjectAssignments = subjectAssignmentData?.assignments || [];
  const deletingStream = streams.find((stream) => Number(stream.id) === Number(streamRouteId));
  const subjectTeachers = subjectAssignmentData?.teachers || [];
  const sectionSubjectTeachers = subjectTeachers.filter((teacher) =>
    (teacher.sectionIds || []).some((sectionId) => Number(sectionId) === Number(grade?.section_id))
  );
  const availableTeachers = classTeachers.filter((teacher) => {
    const assignedToThisStream = teacherAssignments.some((assignment) =>
      Number(assignment.user_id) === Number(teacher.id) &&
      Number(assignment.stream_id) === Number(editingId)
    );
    const belongsToStreamSection = (teacher.userSections || []).some((section) =>
      Number(section.section_id) === Number(grade?.section_id)
    );
    return (belongsToStreamSection || assignedToThisStream) &&
      teacherAssignments.every((assignment) =>
        Number(assignment.user_id) !== Number(teacher.id) ||
        Number(assignment.stream_id) === Number(editingId)
      );
  });
  const openEditor = (stream = null) => {
    const assignment = stream
      ? teacherAssignments.find((item) => item.stream_id === stream.id)
      : null;
    setEditingId(stream?.id ?? null);
    setForm({
      name: stream?.name || '',
      code: stream?.code || '',
      classTeacherId: assignment ? String(assignment.user_id) : '',
    });
    setFormOpen(true);
    goTo('class', gradeId, 'streams', stream ? 'edit' : 'create', ...(stream ? [stream.id] : []));
  };
  useEffect(() => {
    if (streamRouteAction === 'create') {
      setEditingId(null);
      setForm({ name: '', code: '', classTeacherId: '' });
      setFormOpen(true);
      return;
    }
    if (streamRouteAction === 'edit' && streamRouteId) {
      const stream = streams.find((item) => Number(item.id) === Number(streamRouteId));
      if (stream) {
        const assignment = teacherAssignments.find((item) => Number(item.stream_id) === Number(stream.id));
        setEditingId(stream.id);
        setForm({
          name: stream.name,
          code: stream.code,
          classTeacherId: assignment ? String(assignment.user_id) : '',
        });
        setFormOpen(true);
      }
      return;
    }
    setFormOpen(false);
    setEditingId(null);
  }, [streamRouteAction, streamRouteId, referenceQuery.data?.grades, assignmentOptionsQuery.data?.classTeacherAssignments]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <button
            type="button"
            onClick={() => (selectedStreamId ? goTo('class', gradeId) : onBack())}
            className="mb-2 text-xs font-medium text-brand-primary hover:underline"
          >
            {selectedStreamId ? 'Back to streams' : 'Back to classes'}
          </button>
          <h2 className="text-sm font-bold text-stone-900">
            {activeStream ? `${grade?.name || 'Class'} · ${activeStream.name}` : grade?.name || 'Class streams'}
          </h2>
          <p className="text-xs text-stone-500">
            {activeStream
              ? `${grade?.section?.name || 'Section'} · Stream ${activeStream.code}`
              : grade ? `${grade.section?.name || 'Section'} · Manage streams for this class.` : 'This class could not be found.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {activeStream ? (
            <DownloadButtons
              title={`${grade?.name || 'Class'} ${activeStream.name} subjects`}
              filename={`stream-${activeStream.code || activeStream.id}-subjects`}
              rows={sectionSubjects.map((subject) => ({
                subject: subject.name,
                code: subject.code || '',
                teachers: subjectAssignments
                  .filter((assignment) => Number(assignment.subject_id) === Number(subject.id) && Number(assignment.section_id) === Number(grade?.section_id) && (!assignment.stream_id || Number(assignment.stream_id) === Number(activeStream.id)))
                  .map((assignment) => assignment.teacher?.full_name || 'Teacher')
                  .join(', ') || 'No teacher assigned',
              }))}
              columns={[
                { key: 'subject', label: 'Subject' },
                { key: 'code', label: 'Code' },
                { key: 'teachers', label: 'Teachers' },
              ]}
            />
          ) : (
            <DownloadButtons
              title={`${grade?.name || 'Class'} streams`}
              filename={`streams-grade-${gradeId}`}
              rows={streams}
              columns={[
                { key: 'name', label: 'Stream' },
                { key: 'code', label: 'Code' },
                { label: 'Class teacher', value: (s) => teacherAssignments.find((a) => a.stream_id === s.id)?.user?.full_name || 'Not assigned' },
              ]}
            />
          )}
          {activeStream && (
            <>
              <button type="button" className="text-brand-primary hover:underline text-xs font-medium" onClick={() => openEditor(activeStream)}>Edit</button>
              <button
                type="button"
                className="text-red-700 hover:underline text-xs font-medium disabled:opacity-50"
                disabled={deleteMutation.isPending}
                onClick={async () => {
                  const confirmed = await confirmAction({
                    title: 'Delete stream?',
                    text: `${activeStream.name} and its timetable lessons, lesson history, student enrollments, subject-teacher assignments, and class teacher assignment will be removed. This cannot be undone.`,
                    confirmText: 'Delete stream',
                  });
                  if (confirmed) deleteMutation.mutate(Number(activeStream.id));
                }}
              >Delete</button>
            </>
          )}
          {!selectedStreamId && (
            <button
              type="button"
              disabled={!grade}
              className={buttonClass}
              onClick={() => (formOpen && !editingId ? goTo('class', gradeId) : openEditor())}
            >{formOpen && !editingId ? 'Close form' : 'Add stream'}</button>
          )}
        </div>
      </div>

      {activeStream && (canViewSubjectAssignments || canViewStudents) && (
        <div className="flex gap-1 border-b border-stone-200">
          {[
            ['overview', 'Overview'],
            ...(canViewSubjectAssignments ? [['subjects', 'Subjects']] : []),
          ].map(([tab, label]) => (
            <button
              key={tab}
              type="button"
              onClick={() => goTo('class', gradeId, 'stream', activeStream.id, ...(tab === 'subjects' ? ['subjects'] : []))}
              className={`border-b-2 px-3 py-2 text-xs font-medium ${
                activeStreamTab === tab
                  ? 'border-brand-primary text-brand-dark'
                  : 'border-transparent text-stone-500 hover:text-stone-800'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {selectedStreamId && !activeStream && (
        <p className="rounded-lg border border-stone-200 bg-white p-5 text-center text-xs text-stone-500">
          This stream could not be found in the selected class.
        </p>
      )}

      {formOpen && grade && (
        <Modal
          open={formOpen}
          onClose={() => { goTo('class', gradeId); setFormOpen(false); setEditingId(null); }}
          title={editingId ? 'Edit stream' : 'Add stream'}
        >
        <form
          className="grid grid-cols-1 gap-3"
          aria-label={editingId ? 'Edit stream form' : 'Add stream form'}
          onSubmit={(event) => {
            event.preventDefault();
            saveMutation.mutate({
              gradeLevelId: grade.id,
              name: form.name.trim(),
              code: form.code.trim().toUpperCase(),
              classTeacherId: form.classTeacherId ? Number(form.classTeacherId) : null,
              academicYearId: selectedYearId,
              id: editingId,
            });
          }}
        >
          <label className="space-y-1 text-xs font-medium text-stone-700">Stream name *
            <input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} className={fieldClass} />
          </label>
          <label className="space-y-1 text-xs font-medium text-stone-700">Code *
            <input required value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value })} className={fieldClass} />
          </label>
          <label className="space-y-1 text-xs font-medium text-stone-700">Class teacher
            <select
              disabled={assignmentOptionsQuery.isLoading || assignmentOptionsQuery.isError}
              value={form.classTeacherId}
              onChange={(event) => setForm({ ...form, classTeacherId: event.target.value })}
              className={fieldClass}
            >
              <option value="">Not assigned</option>
              {availableTeachers.map((user) => <option key={user.id} value={user.id}>{user.full_name}</option>)}
            </select>
          </label>
          <div className="flex items-end gap-2">
            <button className={buttonClass} disabled={saveMutation.isPending || assignmentOptionsQuery.isLoading || assignmentOptionsQuery.isError}>Save stream</button>
            <button type="button" className={secondaryButtonClass} onClick={() => { goTo('class', gradeId); setFormOpen(false); setEditingId(null); }}>Cancel</button>
          </div>
        </form>
        </Modal>
      )}

      {!selectedStreamId && <section className="overflow-hidden rounded-lg border border-stone-200 bg-white">
        <div className="border-b border-stone-100 px-4 py-3">
          <h3 className="text-xs font-semibold text-stone-800">Streams</h3>
        </div>
        {referenceQuery.isLoading ? (
          <p className="p-5 text-center text-xs text-stone-500">Loading streams…</p>
        ) : !grade ? (
          <p className="p-5 text-center text-xs text-stone-500">Return to the class list and select a class.</p>
        ) : streams.length === 0 ? (
          <p className="p-5 text-center text-xs text-stone-500">No streams in this class yet.</p>
        ) : (
          <div className="divide-y divide-stone-100">
            {streams.map((stream) => {
              const assignment = teacherAssignments.find((item) => item.stream_id === stream.id);
              return (
                <div key={stream.id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h4 className="text-xs font-semibold text-stone-900">{stream.name} <span className="font-normal text-stone-500">({stream.code})</span></h4>
                    <p className="mt-1 text-xs text-stone-500">Class teacher: {assignment?.user?.full_name || 'Not assigned'}</p>
                  </div>
                  <div className="flex flex-wrap gap-3 text-xs">
                    <button
                      type="button"
                      className="font-medium text-brand-primary hover:underline"
                      onClick={() => goTo('class', gradeId, 'stream', stream.id)}
                    >Open stream</button>
                    {assignmentOptionsQuery.data && !assignment && (
                      <button
                        type="button"
                        disabled={!classTeachers.length}
                        className="font-medium text-brand-primary hover:underline disabled:opacity-50"
                        onClick={() => openEditor(stream)}
                      >Assign teacher</button>
                    )}
                    <button type="button" className="text-brand-primary hover:underline" onClick={() => openEditor(stream)}>Edit</button>
                    <button
                      type="button"
                      className="text-red-700 hover:underline"
                      disabled={deleteMutation.isPending}
                      onClick={async () => {
                        const confirmed = await confirmAction({
                          title: 'Delete stream?',
                          text: `${stream.name} and its timetable lessons, lesson history, student enrollments, subject-teacher assignments, and class teacher assignment will be removed. This cannot be undone.`,
                          confirmText: 'Delete stream',
                        });
                        if (confirmed) deleteMutation.mutate(Number(stream.id));
                      }}
                    >Delete</button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
      }

      {activeStream && activeStreamTab === 'overview' && (
        <section className="rounded-lg border border-stone-200 bg-white p-4">
          <h3 className="text-xs font-semibold text-stone-800">Stream overview</h3>
          <p className="mt-1 text-[11px] text-stone-500">
            Manage the subjects and teachers assigned specifically to {activeStream.name} using the tabs above. Students in this stream are listed below.
          </p>
        </section>
      )}
      {activeStream && activeStreamTab === 'overview' && canViewStudents && (
        <StudentsManager
          embedded
          streamFilter={{
            id: activeStream.id,
            name: activeStream.name,
            code: activeStream.code,
            gradeId: grade.id,
            gradeName: grade.name,
          }}
        />
      )}
      {activeStream && activeStreamTab === 'overview' && !canViewStudents && (
        <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-xs text-red-700">
          You do not have permission to view students in this stream.
        </p>
      )}

      {activeStream && activeStreamTab === 'subjects' && canViewSubjectAssignments && (
        <section className="overflow-hidden rounded-lg border border-stone-200 bg-white">
          <div className="border-b border-stone-100 px-4 py-3">
            <h3 className="text-xs font-semibold text-stone-800">
              Subjects · {activeStream.name}
            </h3>
            <p className="mt-1 text-[10px] text-stone-500">
              Assign a teacher to each subject for this stream.
            </p>
          </div>
          {subjectAssignmentsQuery.isLoading || referenceQuery.isLoading ? (
            <p className="p-5 text-center text-xs text-stone-500">Loading section subjects…</p>
          ) : subjectAssignmentsQuery.isError || referenceQuery.isError ? (
            <p className="p-5 text-center text-xs text-red-700">Subjects or teacher assignments could not be loaded.</p>
          ) : sectionSubjects.length === 0 ? (
            <p className="p-5 text-center text-xs text-stone-500">No subjects are configured for this section.</p>
          ) : (
            <div className="divide-y divide-stone-100">
              {sectionSubjects.map((subject) => {
                const assignmentsForSubject = subjectAssignments.filter((assignment) =>
                  Number(assignment.subject_id) === Number(subject.id) &&
                  Number(assignment.section_id) === Number(grade.section_id) &&
                  (!assignment.stream_id || Number(assignment.stream_id) === Number(activeStream.id))
                );
                const isAssigning = assigningSubjectId === subject.id;
                const hasStreamAssignment = assignmentsForSubject.some((assignment) =>
                  Number(assignment.stream_id) === Number(activeStream.id)
                );
                return (
                  <div key={subject.id} className="space-y-2 px-4 py-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h4 className="text-xs font-semibold text-stone-900">{subject.name}</h4>
                        {subject.code && <p className="text-[10px] text-stone-500">{subject.code}</p>}
                      </div>
                      {canManageSubjectAssignments && !hasStreamAssignment && (
                        <button
                          type="button"
                          onClick={() => {
                            setAssigningSubjectId(isAssigning ? null : subject.id);
                            setSubjectAssignmentForm({ teacherId: '' });
                          }}
                          className="rounded-md border border-brand-200 px-2.5 py-1.5 text-[10px] font-semibold text-brand-primary hover:bg-brand-tint"
                        >
                          {isAssigning ? 'Cancel' : 'Assign teacher'}
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {assignmentsForSubject.map((assignment) => (
                        <span
                          key={assignment.id}
                          className="rounded bg-stone-100 px-2.5 py-1 text-[10px] text-stone-700"
                        >
                          {assignment.teacher?.full_name || 'Teacher'}
                          {assignment.stream?.name ? ` · ${assignment.stream.name}` : ' · All streams'}
                        </span>
                      ))}
                      {!assignmentsForSubject.length && (
                        <span className="text-[10px] italic text-stone-400">No teacher assigned</span>
                      )}
                    </div>
                    {isAssigning && canManageSubjectAssignments && (
                      <div className="grid gap-2 rounded-md border border-stone-200 bg-stone-50 p-2 sm:grid-cols-2">
                        <label className="text-[10px] text-stone-600">
                          Teacher
                          <select
                            value={subjectAssignmentForm.teacherId}
                            onChange={(event) => setSubjectAssignmentForm({
                              ...subjectAssignmentForm,
                              teacherId: event.target.value,
                            })}
                            className="mt-1 w-full rounded border border-stone-300 bg-white px-2 py-1.5 text-xs"
                          >
                            <option value="">Select teacher</option>
                            {sectionSubjectTeachers.map((teacher) => (
                              <option key={teacher.id} value={teacher.id}>{teacher.full_name}</option>
                            ))}
                          </select>
                        </label>
                        <div className="flex items-end">
                          <button
                            type="button"
                            disabled={
                              createSubjectAssignment.isPending ||
                              !subjectAssignmentForm.teacherId
                            }
                            onClick={() => createSubjectAssignment.mutate({
                              subjectId: Number(subject.id),
                              teacherId: Number(subjectAssignmentForm.teacherId),
                              streamId: Number(activeStream.id),
                            })}
                            className={buttonClass}
                          >
                            {createSubjectAssignment.isPending ? 'Saving…' : 'Assign'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function SubjectsManager({ readOnly = false }) {
  const qc = useQueryClient();
  const { selectedYearId, selectedTermId, selectedSectionId, isCurrentPeriod } = useAppContext();
  const { user, hasPermission } = useAuth();
  const { action, id, goTo, back } = useModuleRoute('subjects');
  const [editingId, setEditingId] = useState(null);
  const [modalSubjectId, setModalSubjectId] = useState(null);
  const [page, setPage] = useState(1);
  const [form, setForm] = useState({ name: '', code: '', sectionId: '', panelHeadId: '', panelHeads: {} });
  const canManage = !readOnly && (hasPermission('academics.manage') || ['teacher', 'class_teacher', 'academic_chair'].includes(user?.activeRole)) && isCurrentPeriod;
  const referenceQuery = useQuery({
    queryKey: queryKeys.academicsReference({
      academicYearId: selectedYearId,
      termId: selectedTermId,
      sectionId: selectedSectionId,
      userId: user?.id,
      activeRole: user?.activeRole,
    }),
    queryFn: async () => {
      const res = await api.get('/academics/reference');
      return res.data.data;
    },
  });
  const panelHeadQuery = useQuery({
    queryKey: ['academics', 'panel-head-options', selectedYearId, selectedSectionId, user?.id, user?.activeRole],
    queryFn: async () => (await api.get('/academics/panel-head-options')).data.data,
    enabled: canManage,
  });
  const teacherAssignmentsQuery = useQuery({
    queryKey: ['lessons', 'teacher-subjects', selectedYearId, selectedTermId, selectedSectionId],
    queryFn: async () => (await api.get('/lessons/teacher-subjects')).data.data,
    enabled: Boolean(selectedYearId && selectedTermId && hasPermission('teacher_subjects.view')),
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['academics', 'reference'] });
    qc.invalidateQueries({ queryKey: ['academics', 'panel-head-options'] });
    qc.invalidateQueries({ queryKey: ['lessons'] });
  };
  const saveMutation = useMutation({
    mutationFn: async (payload) => {
      const { id, ...body } = payload;
      return id ? api.put(`/academics/subjects/${id}`, body) : api.post('/academics/subjects', body);
    },
    onSuccess: () => {
      back();
      setEditingId(null);
      setForm({ name: '', code: '', sectionId: '', panelHeadId: '', panelHeads: {} });
      refresh();
    },
  });
  const deleteMutation = useMutation({
    mutationFn: async (subjectId) => api.delete(`/academics/subjects/${subjectId}`),
    onSuccess: () => {
      back();
      refresh();
    },
  });

  const subjects = referenceQuery.data?.subjects || [];
  const subjectOptions = referenceQuery.data?.subjects;
  const sections = referenceQuery.data?.sections || [];
  const panelHeads = panelHeadQuery.data?.panelHeads || [];
  const panelHeadAssignments = panelHeadQuery.data?.assignments || [];
  const formOpen = action === 'create' || action === 'edit';
  const deletingSubject = subjects.find((subject) => Number(subject.id) === Number(id));

  useEffect(() => {
    if (action === 'create') {
      setEditingId(null);
      setForm({ name: '', code: '', sectionId: selectedSectionId ? String(selectedSectionId) : '', panelHeadId: '', panelHeads: {} });
      return;
    }
    if (action === 'edit' && id) {
      const subject = subjects.find((item) => Number(item.id) === Number(id));
      if (subject) {
        setEditingId(subject.id);
        setForm({
          name: subject.name,
          code: subject.code,
          sectionId: subject.section_id ? String(subject.section_id) : '',
          panelHeadId: subject.section_id ? String(getSubjectPanelHead(subject)?.user_id || '') : '',
          panelHeads: Object.fromEntries(
            panelHeadAssignments
              .filter((assignment) => Number(assignment.subject_id) === Number(subject.id))
              .map((assignment) => [assignment.section_id, String(assignment.user_id)])
          ),
        });
      }
    } else {
      setEditingId(null);
    }
  }, [action, id, selectedSectionId, action === 'edit' ? subjectOptions : null]);

  const getSubjectPanelHead = (subject, subjectSectionId = null) => panelHeadAssignments.find((assignment) =>
    Number(assignment.subject_id) === Number(subject.id) &&
    (subjectSectionId
      ? Number(assignment.section_id) === Number(subjectSectionId)
      : (!subject.section_id || Number(assignment.section_id) === Number(subject.section_id)))
  );
  const getSubjectPanelHeadsText = (subject) => {
    if (subject.section_id) return getSubjectPanelHead(subject)?.user?.full_name || '';
    return panelHeadAssignments
      .filter((assignment) => Number(assignment.subject_id) === Number(subject.id))
      .map((assignment) => {
        const section = sections.find((item) => Number(item.id) === Number(assignment.section_id));
        return `${section?.code || section?.name || 'Section'}: ${formatStaffName(assignment.user)}`;
      })
      .join(' · ');
  };
  const getSubjectTeacherAssignments = (subjectId) => {
    const uniqueAssignments = new Map();
    (teacherAssignmentsQuery.data?.assignments || [])
      .filter((assignment) => Number(assignment.subject_id) === Number(subjectId))
      .forEach((assignment) => {
        const key = `${assignment.subject_id}:${assignment.stream_id || 0}:${assignment.teacher_id}`;
        if (!uniqueAssignments.has(key)) uniqueAssignments.set(key, assignment);
      });
    return [...uniqueAssignments.values()];
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-bold text-stone-900">Subjects</h2>
          <p className="text-xs text-stone-500">Manage subjects used across timetables and teaching assignments.</p>
        </div>
        {canManage && <button
          type="button"
          className={buttonClass}
          onClick={() => (formOpen ? back() : goTo('create'))}
        >
          {formOpen && !editingId ? 'Close form' : 'Add subject'}
        </button>}
      </div>

      {canManage && formOpen && (
        <Modal
          open={formOpen}
          onClose={() => { back(); setEditingId(null); }}
          title={editingId ? 'Edit subject' : 'Add subject'}
          wide
        >
        <form
          className="grid grid-cols-1 gap-3"
          aria-label={editingId ? 'Edit subject form' : 'Add subject form'}
          onSubmit={(event) => {
            event.preventDefault();
            saveMutation.mutate({
              ...form,
              name: form.name.trim(),
              code: form.code.trim().toUpperCase(),
              sectionId: form.sectionId ? Number(form.sectionId) : (sections.length === 1 ? sections[0].id : null),
              panelHeadId: form.panelHeadId ? Number(form.panelHeadId) : null,
              panelHeads: form.sectionId
                ? undefined
                : sections.map((section) => ({
                    sectionId: section.id,
                    panelHeadId: form.panelHeads?.[section.id] ? Number(form.panelHeads[section.id]) : null,
                  })),
              id: editingId,
            });
          }}
        >
          <label className="space-y-1 text-xs font-medium text-stone-700">
            Subject name *
            <input
              required
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
              className={fieldClass}
            />
          </label>
          <label className="space-y-1 text-xs font-medium text-stone-700">
            Subject code *
            <input
              required
              value={form.code}
              onChange={(event) => setForm({ ...form, code: event.target.value })}
              className={fieldClass}
            />
          </label>
          {(!editingId && !selectedSectionId && sections.length > 1) ? (
            <label className="space-y-1 text-xs font-medium text-stone-700">
              Section
              <select
                value={form.sectionId}
                onChange={(event) => setForm({ ...form, sectionId: event.target.value, panelHeadId: '' })}
                className={fieldClass}
              >
                <option value="">Both sections</option>
                {sections.map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </select>
            </label>
          ) : (
            <div className="space-y-1 text-xs font-medium text-stone-700">
              Section
              <p className="rounded-md border border-stone-200 bg-stone-50 px-2.5 py-2 text-xs font-medium text-stone-800">
                {sections.find((item) => String(item.id) === String(form.sectionId))?.name || (sections.length === 1 ? sections[0].name : 'Both sections')}
              </p>
            </div>
          )}
          {form.sectionId === '' ? sections.map((section) => (
            <label key={section.id} className="space-y-1 text-xs font-medium text-stone-700">
              {section.name} panel head
              <select
                value={form.panelHeads?.[section.id] || ''}
                onChange={(event) => setForm({
                  ...form,
                  panelHeads: { ...(form.panelHeads || {}), [section.id]: event.target.value },
                })}
                disabled={panelHeadQuery.isLoading}
                className={fieldClass}
              >
                <option value="">Unassigned</option>
                {panelHeads.map((panelHead) => (
                  <option key={panelHead.id} value={panelHead.id}>{formatStaffName(panelHead)}</option>
                ))}
              </select>
            </label>
          )) : (
            <label className="space-y-1 text-xs font-medium text-stone-700">
              Panel Head
              <select
                value={form.panelHeadId}
                onChange={(event) => setForm({ ...form, panelHeadId: event.target.value })}
                disabled={panelHeadQuery.isLoading}
                className={fieldClass}
              >
                <option value="">Unassigned</option>
                {panelHeads.map((panelHead) => (
                  <option key={panelHead.id} value={panelHead.id}>{formatStaffName(panelHead)}</option>
                ))}
              </select>
            </label>
          )}
          <div className="flex items-end gap-2">
            <button type="submit" className={buttonClass} disabled={saveMutation.isPending}>
              {saveMutation.isPending ? 'Saving…' : 'Save subject'}
            </button>
            <button
              type="button"
              className={secondaryButtonClass}
              onClick={() => {               back(); setEditingId(null); }}
            >
              Cancel
            </button>
          </div>
        </form>
        </Modal>
      )}

      <div className="overflow-hidden rounded-lg border border-stone-200 bg-white">
        {referenceQuery.isLoading ? (
          <p className="p-8 text-center text-xs text-stone-500">Loading subjects…</p>
        ) : subjects.length === 0 ? (
          <p className="p-8 text-center text-xs text-stone-500">No subjects found.</p>
        ) : (() => {
          const pageSize = 10;
          const totalPages = Math.max(1, Math.ceil(subjects.length / pageSize));
          const safePage = Math.min(page, totalPages);
          const pagedSubjects = subjects.slice((safePage - 1) * pageSize, safePage * pageSize);
          const modalSubject = subjects.find((item) => Number(item.id) === Number(modalSubjectId)) || null;
          const modalPanelHead = modalSubject ? getSubjectPanelHead(modalSubject) : null;
          const modalAssignments = modalSubject ? getSubjectTeacherAssignments(modalSubject.id) : [];

          return (
            <>
              <div className="divide-y divide-stone-100">
                {pagedSubjects.map((subject) => {
                  const panelHeadsText = getSubjectPanelHeadsText(subject);
                  const assignments = getSubjectTeacherAssignments(subject.id);
                  return (
                    <button
                      key={subject.id}
                      type="button"
                      onClick={() => setModalSubjectId(subject.id)}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-stone-50 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-xs font-semibold text-stone-900">{subject.name}</span>
                          <span className="font-mono text-[11px] text-stone-500">{subject.code}</span>
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-stone-500">
                          {subject.section?.name || 'Both sections'}
                          {panelHeadsText ? ` · Panel Head: ${panelHeadsText}` : ''}
                        </div>
                      </div>
                      <span className="shrink-0 text-xs text-stone-500">
                        {assignments.length} {assignments.length === 1 ? 'assignment' : 'assignments'}
                      </span>
                    </button>
                  );
                })}
              </div>
              <PaginationBar
                page={safePage}
                totalPages={totalPages}
                totalItems={subjects.length}
                onPageChange={setPage}
              />

              {modalSubject && (
                <div
                  className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/45 p-4"
                  onClick={() => setModalSubjectId(null)}
                >
                  <div
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="subject-modal-title"
                    className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-lg border border-stone-200 bg-white shadow-sm shadow-stone-900/5"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <header className="flex items-center justify-between border-b border-stone-200 px-5 py-3.5">
                      <div>
                        <h3 id="subject-modal-title" className="text-sm font-bold text-stone-900">
                          {modalSubject.name} <span className="font-mono text-xs font-normal text-stone-500">({modalSubject.code})</span>
                        </h3>
                        <p className="mt-0.5 text-xs text-stone-500">
                          {modalSubject.section?.name || 'Both sections'} · Panel Head: {getSubjectPanelHeadsText(modalSubject) || 'Not assigned'}
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-label="Close subject details"
                        onClick={() => setModalSubjectId(null)}
                        className="rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700 cursor-pointer"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </header>
                    <div className="space-y-4 p-5">
                      <div>
                        <h4 className="mb-2 text-xs font-semibold text-stone-700">Teachers and streams</h4>
                        {teacherAssignmentsQuery.isLoading ? (
                          <p className="text-xs text-stone-500">Loading assignments…</p>
                        ) : teacherAssignmentsQuery.isError ? (
                          <p className="text-xs text-red-700">Subject assignments could not be loaded.</p>
                        ) : modalAssignments.length ? (
                          <div className="divide-y divide-stone-100 rounded-md border border-stone-200">
                            {modalAssignments.map((assignment) => (
                              <div key={assignment.id} className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                                <span className="font-medium text-stone-900">
                                  {assignment.teacher?.full_name || 'Teacher not assigned'}
                                </span>
                                <span className="text-stone-500">
                                  {assignment.gradeLevel?.name || assignment.stream?.gradeLevel?.name || 'Class'} · {assignment.stream?.name || 'All streams'}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-stone-500">No teacher assignments for this subject in the selected term.</p>
                        )}
                      </div>
                      {canManage && (
                        <div className="flex justify-end gap-3 border-t border-stone-100 pt-3">
                          {(user?.activeRole === 'superadmin' || modalSubject.section_id) ? (
                            <>
                              <button
                                type="button"
                                className={secondaryButtonClass}
                                onClick={() => {
                                  setModalSubjectId(null);
                                  goTo('edit', modalSubject.id);
                                }}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                disabled={deleteMutation.isPending}
                                className="rounded-md bg-red-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-red-800 disabled:opacity-50 cursor-pointer"
                                onClick={async () => {
                                  const confirmed = await confirmAction({
                                    title: 'Delete subject?',
                                    text: `${modalSubject.name} and its timetable lessons, student attendance, lesson status history, teacher assignments, and Panel Head assignment will be removed. This cannot be undone.`,
                                    confirmText: 'Delete subject',
                                  });
                                  if (confirmed) {
                                    setModalSubjectId(null);
                                    deleteMutation.mutate(Number(modalSubject.id));
                                  }
                                }}
                              >
                                Delete
                              </button>
                            </>
                          ) : <span className="text-xs text-stone-400">Superadmin managed</span>}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </>
          );
        })()}
      </div>
    </div>
  );
}
