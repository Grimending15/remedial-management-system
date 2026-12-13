import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Pencil, Trash2, X, Search, ChevronLeft, ChevronRight, Download, Upload } from 'lucide-react';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/queryClient';
import { useAppContext } from '../../context/AppContext';
import { useAuth } from '../auth/useAuth';
import { useModuleRoute } from '../dashboards/DashboardRouteContext';
import { PaginationBar } from '../../components/PaginationBar';
import { LearnerHistoryView } from '../learners/LearnerHistoryView';
import { Modal } from '../../components/Modal';
import { DownloadButtons } from '../../lib/downloads';
import { confirmAction, confirmWithPasscode, notifyError, notifySuccess } from '../../lib/notifications';

const PAGE_SIZE = 10;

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

export function StudentsPage() {
  const qc = useQueryClient();
  const { selectedYearId, selectedTermId, selectedSectionId } = useAppContext();
  const { user, hasPermission } = useAuth();
  const { action, id, goTo, back } = useModuleRoute('students');
  const isClassTeacher = user?.activeRole === 'class_teacher';
  const isRemedialClerk = user?.activeRole === 'remedial_clerk';
  const isAcademicChair = user?.activeRole === 'academic_chair';
  const canManageLearners = hasPermission('learners.manage') && !isRemedialClerk;
  const canExitLearner = hasPermission('learners.exit');
  const canReEnrollLearner = hasPermission('learners.re_enroll');
  const canDeleteAllExited = ['admin', 'superadmin'].includes(user?.activeRole);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState({
    admissionNumber: '',
    fullName: '',
    notes: '',
    academicYearId: selectedYearId ? String(selectedYearId) : '',
    termId: selectedTermId ? String(selectedTermId) : '',
    gradeLevelId: '',
    streamId: '',
    parents: [emptyParentDetails(), emptyParentDetails()],
  });
  const [syncOpen, setSyncOpen] = useState(false);
  const [syncTargetYearId, setSyncTargetYearId] = useState('');
  const [syncTargetTermId, setSyncTargetTermId] = useState('');
  const [syncPreview, setSyncPreview] = useState(null);
  const [syncSelections, setSyncSelections] = useState({});
  const [historyStudentId, setHistoryStudentId] = useState(null);

  const studentsQuery = useQuery({
    queryKey: [
      'learners',
      'manage',
      'all',
      user?.id,
      user?.activeRole,
      selectedYearId,
      selectedTermId,
      selectedSectionId,
      page,
      search,
    ],
    queryFn: async () => {
      const res = await api.get('/learners/manage', {
        params: { page, limit: PAGE_SIZE, search: search.trim() || undefined },
      });
      const payload = res.data.data;
      if (Array.isArray(payload)) {
        const total = payload.length;
        const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
        const safePage = Math.min(page, totalPages);
        return {
          students: payload.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
          allStudents: payload,
          pagination: { page: safePage, limit: PAGE_SIZE, total, totalPages },
        };
      }
      return payload || { students: [], pagination: {} };
    },
    placeholderData: { students: [], pagination: {} },
  });
  const clerkFeesQuery = useQuery({
    queryKey: ['remedial', 'dashboard', selectedYearId, selectedTermId, selectedSectionId, user?.id, user?.activeRole],
    queryFn: async () => (await api.get('/remedial/dashboard')).data.data,
    enabled: isRemedialClerk && Boolean(selectedYearId && selectedTermId),
  });
  const clerkPaidByStudent = (clerkFeesQuery.data?.payments || []).reduce((totals, payment) => {
    const key = Number(payment.student_id);
    totals[key] = (totals[key] || 0) + Number(payment.amount_paid_kes || 0);
    return totals;
  }, {});
  const clerkRosterByStudent = (clerkFeesQuery.data?.paymentRoster || []).reduce((map, row) => {
    map[Number(row.studentId)] = row;
    return map;
  }, {});
  const clerkFeeForGrade = (gradeLevelId) => (clerkFeesQuery.data?.feeStructures || []).find(
    (fee) => Number(fee.grade_level_id) === Number(gradeLevelId)
  ) || (clerkFeesQuery.data?.feeStructures || [])[0] || null;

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
  const exitedG6Query = useQuery({
    queryKey: ['learners', 'exited-grade-6', user?.id, user?.activeRole, selectedYearId, selectedSectionId],
    queryFn: async () => {
      const res = await api.get('/learners/exited-grade-6');
      return res.data.data || [];
    },
    enabled: canReEnrollLearner,
  });
  const exitMutation = useMutation({
    mutationFn: async (enrollment) => api.post(`/learners/${enrollment.student_id}/exit`, { enrollmentId: enrollment.id }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['learners'] }),
  });
  const reEnrollMutation = useMutation({
    mutationFn: async (student) => {
      const g7 = grades.find((g) => Number(g.grade_number) === 7);
      if (!g7?.streams?.length) throw new Error('Grade 7 with a stream was not found');
      return api.post(`/learners/${student.id}/re-enroll`, {
        targetGradeLevelId: g7.id,
        targetStreamId: g7.streams[0].id,
      });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['learners'] }),
  });
  const deleteAllExitedMutation = useMutation({
    mutationFn: async (passcode) => api.delete('/learners/exited-grade-6', { data: { passcode } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['learners'] }),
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
    if (editingId) return;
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
      gradeLevelId: isClassTeacher && assignedStream
        ? String(assignedStream.grade_level_id)
        : isAcademicChair
          ? String(availableGrades[0]?.id || '')
          : '',
      streamId: isClassTeacher && assignedStream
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
      const student = (studentsQuery.data?.allStudents || studentsQuery.data?.students || []).find((item) => Number(item.id) === Number(id));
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
    // One parent is compulsory on create; the second is optional and can
    // be added later from the edit form (server links up to two per student).
    const filledParents = form.parents.filter((parent) => (
      parent.fullName.trim() || parent.email.trim() || parent.phone.trim()
    ));
    if (filledParents.length) {
      payload.parents = filledParents;
    }
    if (!editingId) {
      const selectedGradeId = isClassTeacher
        ? assignedStream?.grade_level_id
        : Number(form.gradeLevelId);
      const selectedStreamId = isClassTeacher
        ? assignedStream?.id
        : Number(form.streamId);
      payload.enrollment = {
        academicYearId: Number(form.academicYearId),
        termId: Number(form.termId),
        gradeLevelId: selectedGradeId,
        streamId: selectedStreamId,
      };
    }
    saveMutation.mutate(payload);
  };

  const students = studentsQuery.data?.students || [];
  const pagination = studentsQuery.data?.pagination;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-bold text-stone-900">Students</h2>
          <p className="text-xs text-stone-500">
            {isClassTeacher
              ? `Manage students in ${user.assignmentHeading || 'your assigned stream'} only.`
              : isAcademicChair
                ? `Manage students across the streams in ${user.assignmentHeading || 'your assigned class'}.`
                : 'Create records with an initial class and term enrollment.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DownloadButtons
            title="Students"
            filename="students"
            rows={students}
            columns={[
              { key: 'admission_number', label: 'Admission no.' },
              { key: 'full_name', label: 'Name' },
              { label: 'Class / Stream', value: (s) => { const e = getLatestEnrollment(s.enrollments || []); return e ? `${e.gradeLevel?.name || ''} ${e.stream?.name || ''}`.trim() : 'Not enrolled'; } },
              { label: 'Status', value: (s) => getLatestEnrollment(s.enrollments || [])?.enrollment_status || s.current_status || '' },
            ]}
          />
          {canManageLearners && <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-primary hover:bg-brand-dark px-3.5 py-2 text-xs font-medium text-white cursor-pointer"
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
            <Plus className="w-3.5 h-3.5" />
            {formOpen && !editingId ? 'Close form' : 'Add student'}
          </button>}
          {(['superadmin', 'admin'].includes(user?.activeRole)) && <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-primary hover:bg-brand-dark px-3.5 py-2 text-xs font-medium text-white cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40"
            disabled={!selectedYearId || !selectedTermId}
            onClick={() => {
              setSyncOpen(true);
              const years = calendarQuery.data?.academicYears || [];
              const current = years.find((y) => y.is_current);
              const next = years.find((y) => y.year_number === (current ? current.year_number + 1 : 0));
              setSyncTargetYearId(next ? String(next.id) : '');
              setSyncTargetTermId('');
              setSyncPreview(null);
              setSyncSelections({});
            }}
          >
            <Upload className="w-3.5 h-3.5" />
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
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-stone-900">{editingId ? 'Edit student' : 'New student'}</h3>
            <button
              type="button"
              onClick={() => { back(); setFormOpen(false); setEditingId(null); }}
              className="rounded-md p-1.5 text-stone-500 hover:bg-stone-100"
            ><X className="h-4 w-4" /></button>
          </div>
          <div className="grid grid-cols-1 gap-3 max-w-xl">
            <label className="space-y-1 text-xs font-medium text-stone-700">
              Admission number *
              <input required value={form.admissionNumber} onChange={(e) => setForm({ ...form, admissionNumber: e.target.value })} className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 focus:outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15" />
            </label>
            <label className="space-y-1 text-xs font-medium text-stone-700">
              Full name *
              <input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 focus:outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15" />
            </label>
            <label className="space-y-1 text-xs font-medium text-stone-700">
              Notes
              <textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 focus:outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15" />
            </label>
          </div>
          {!editingId && (
            <div className="border-t border-stone-100 pt-4">
              <h4 className="mb-3 text-xs font-semibold text-stone-800">Initial enrollment</h4>
              <div className="grid grid-cols-1 gap-3 max-w-xl">
                <label className="space-y-1 text-xs font-medium text-stone-700">
                  Academic year *
                  <select
                    required
                    value={form.academicYearId}
                    onChange={(e) => {
                      const year = years.find((item) => String(item.id) === e.target.value);
                      setForm({ ...form, academicYearId: e.target.value, termId: String(year?.terms?.find((term) => term.is_current)?.id || year?.terms?.[0]?.id || '') });
                    }}
                    className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 focus:outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15"
                  >
                    <option value="">Select year</option>
                    {years.map((year) => <option key={year.id} value={year.id}>{year.name}</option>)}
                  </select>
                </label>
                <label className="space-y-1 text-xs font-medium text-stone-700">
                  Term *
                  <select required value={form.termId} onChange={(e) => setForm({ ...form, termId: e.target.value })} className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 focus:outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15">
                    <option value="">Select term</option>
                    {(selectedYear?.terms || []).map((term) => <option key={term.id} value={term.id}>{term.name}</option>)}
                  </select>
                </label>
                {isClassTeacher ? (
                  <>
                    <label className="space-y-1 text-xs font-medium text-stone-700">
                      Class *
                      <input
                        readOnly
                        required
                        value={availableGrades.find((grade) => grade.id === assignedGradeId)?.name || ''}
                        className="w-full rounded-lg border border-stone-300 bg-stone-50 px-3 py-2"
                      />
                    </label>
                    <label className="space-y-1 text-xs font-medium text-stone-700">
                      Stream *
                      <input
                        readOnly
                        required
                        value={assignedStream ? `${assignedStream.name} (${assignedStream.code})` : ''}
                        className="w-full rounded-lg border border-stone-300 bg-stone-50 px-3 py-2"
                      />
                    </label>
                  </>
                ) : (
                  <>
                    <label className="space-y-1 text-xs font-medium text-stone-700">
                      Class *
                      <select required value={form.gradeLevelId} onChange={(e) => setForm({ ...form, gradeLevelId: e.target.value, streamId: '' })} className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 focus:outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15">
                        <option value="">Select class</option>
                        {availableGrades.map((grade) => <option key={grade.id} value={grade.id}>{grade.name}</option>)}
                      </select>
                    </label>
                    <label className="space-y-1 text-xs font-medium text-stone-700">
                      Stream *
                      <select required value={form.streamId} onChange={(e) => setForm({ ...form, streamId: e.target.value })} className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 focus:outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15">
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
              <div className="grid gap-4 grid-cols-1 max-w-xl">
                {form.parents.map((parent, index) => {
                  const hasDetails = Boolean(parent.fullName.trim() || parent.email.trim() || parent.phone.trim());
                  return (
                    <fieldset key={index} className="rounded-lg border border-stone-200 p-3">
                      <legend className="px-1 text-xs font-semibold text-stone-700">
                        Parent {index + 1} {index === 0 ? '(required)' : '(optional)'}
                      </legend>
                      <div className="grid grid-cols-1 gap-3">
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
                            className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 focus:outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15"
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
                            className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 focus:outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15"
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
                            className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 focus:outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15"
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
                            className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 focus:outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15"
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
            <button type="button" className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50" onClick={() => { back(); setFormOpen(false); setEditingId(null); }}>Cancel</button>
            <button type="submit" className="rounded-lg bg-brand-primary hover:bg-brand-dark px-4 py-2 text-xs font-medium text-white disabled:opacity-60" disabled={saveMutation.isPending}>{saveMutation.isPending ? 'Saving…' : 'Save student'}</button>
          </div>
        </form>
        </Modal>
      )}

      <div className="bg-white rounded-lg border border-stone-200 overflow-hidden">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-stone-200 px-4 py-3">
          <label className="relative block w-full sm:max-w-xs">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-stone-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search admission number, name"
              aria-label="Search students"
              className="w-full rounded-lg border border-stone-300 bg-white pl-9 pr-3 py-2 text-xs focus:outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15"
            />
          </label>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[800px] text-left text-xs">
            <thead className="border-b border-stone-200 bg-stone-50 text-stone-500">
              <tr>
                <th className="px-4 py-3 font-medium">Admission</th>
                <th className="px-4 py-3 font-medium">Student</th>
                <th className="px-4 py-3 font-medium">Current enrollment</th>
                {isRemedialClerk && <th className="px-4 py-3 font-medium">Stream</th>}
                {isRemedialClerk && <th className="px-4 py-3 font-medium">Paid</th>}
                {isRemedialClerk && <th className="px-4 py-3 font-medium">Balance</th>}
                {isRemedialClerk && <th className="px-4 py-3 font-medium">Remedial status</th>}
                <th className="px-4 py-3 font-medium">Status</th>
                {canManageLearners && <th className="px-4 py-3 font-medium">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {studentsQuery.isLoading ? (
                <tr><td colSpan={(canManageLearners ? 5 : 4) + (isRemedialClerk ? 4 : 0)} className="px-4 py-8 text-center text-stone-400">Loading students…</td></tr>
              ) : students.length === 0 ? (
                <tr><td colSpan={(canManageLearners ? 5 : 4) + (isRemedialClerk ? 4 : 0)} className="px-4 py-8 text-center text-stone-400">
                  {isClassTeacher
                    ? `No students found in ${user.assignmentHeading || 'your assigned stream'}.`
                    : isAcademicChair
                      ? `No students found in ${user.assignmentHeading || 'your assigned class'}.`
                      : 'No students found.'}
                </td></tr>
              ) : students.map((student) => {
                const enrollment = getLatestEnrollment(student.enrollments || []);
                return (
                  <tr key={student.id}>
                    <td className="px-4 py-3 font-medium text-stone-700">{student.admission_number}</td>
                    <td className="px-4 py-3 font-semibold text-stone-900">{student.full_name}</td>
                    <td className="px-4 py-3 text-stone-600">{enrollment ? `${enrollment.gradeLevel?.name || ''} ${enrollment.stream?.name || ''} · ${enrollment.academicYear?.name || ''} ${enrollment.term?.name || ''}` : 'Not enrolled'}</td>
                    {isRemedialClerk && (
                      <>
                        <td className="px-4 py-3 text-stone-700">{enrollment?.stream ? `${enrollment.stream.code || enrollment.stream.name}` : '—'}</td>
                        <td className="px-4 py-3 font-medium tabular-nums text-stone-800">KES {(clerkPaidByStudent[Number(student.id)] || 0).toLocaleString()}</td>
                        <td className="px-4 py-3">
                          {(() => {
                            const fee = clerkFeeForGrade(enrollment?.gradeLevel?.id);
                            if (!fee) return <span className="text-stone-400">—</span>;
                            const balance = Math.max(Number(fee.amount_kes) - (clerkPaidByStudent[Number(student.id)] || 0), 0);
                            return (
                              <span className={`font-medium tabular-nums ${balance > 0 ? 'text-amber-700' : 'text-brand-primary'}`}>
                                {balance > 0 ? `KES ${balance.toLocaleString()}` : 'Fully paid'}
                              </span>
                            );
                          })()}
                        </td>
                        <td className="px-4 py-3">
                          {(() => {
                            const rosterRow = clerkRosterByStudent[Number(student.id)];
                            if (!rosterRow) return <span className="text-stone-400">—</span>;
                            const pillClass = rosterRow.status === 'PAID'
                              ? 'bg-brand-tint text-brand-primary'
                              : rosterRow.status === 'PARTIAL'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-red-50 text-red-700';
                            return (
                              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${pillClass}`}>
                                {rosterRow.status === 'PAID' ? 'Paid' : rosterRow.status === 'PARTIAL' ? 'Incomplete' : 'Not paid'}
                              </span>
                            );
                          })()}
                        </td>
                      </>
                    )}
                    <td className="px-4 py-3 text-stone-600">{enrollment?.enrollment_status || student.current_status}</td>
                    {canManageLearners && <td className="px-4 py-3">
                      <div className="flex gap-2">
                        <button type="button" onClick={() => beginEdit(student)} className="text-brand-primary hover:underline">Edit</button>
                        {hasPermission('learners.view') && (
                          <button type="button" onClick={() => setHistoryStudentId(student.id)} className="text-brand-primary hover:underline">History</button>
                        )}
                        {canExitLearner && enrollment && [6, 9].includes(Number(enrollment.gradeLevel?.grade_number)) && ['ACTIVE', 'RE_ENROLLED_AFTER_EXIT'].includes(enrollment.enrollment_status) && (
                          <button
                            type="button"
                            disabled={exitMutation.isPending}
                            onClick={async () => {
                              const confirmed = await confirmAction({
                                title: 'Record learner exit?',
                                text: `This will record ${student.full_name} as exiting Grade ${enrollment.gradeLevel.grade_number}.`,
                                confirmText: 'Record exit',
                              });
                              if (confirmed) exitMutation.mutate(enrollment);
                            }}
                            className="text-amber-700 hover:underline disabled:opacity-50"
                          >
                            {Number(enrollment.gradeLevel.grade_number) === 9 ? 'Graduate' : 'Exit G6'}
                          </button>
                        )}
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
        <PaginationBar
          page={pagination?.page || page}
          totalPages={pagination?.totalPages || 1}
          totalItems={pagination?.total || students.length}
          onPageChange={setPage}
        />
      </div>

      {canReEnrollLearner && (exitedG6Query.data || []).length > 0 && (
        <section className="overflow-hidden rounded-lg border border-amber-200 bg-white">
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-amber-100 bg-amber-50 px-4 py-3">
            <div>
              <h3 className="text-xs font-semibold text-amber-900">Exited Grade 6 learners</h3>
              <p className="mt-0.5 text-[11px] text-amber-700">Learners who left after Grade 6. Their records are kept until deleted; re-enrolling places them in Grade 7.</p>
            </div>
            {canDeleteAllExited && (
              <button
                type="button"
                disabled={deleteAllExitedMutation.isPending}
                onClick={async () => {
                  const passcode = await confirmWithPasscode({
                    title: 'Delete all exited Grade 6 students?',
                    text: `This permanently deletes ${(exitedG6Query.data || []).length} exited student record(s) in your section scope, including enrollments and payments. This cannot be undone.`,
                    confirmText: 'Delete all',
                  });
                  if (passcode) deleteAllExitedMutation.mutate(passcode);
                }}
                className="rounded-md border border-red-300 bg-white px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
              >
                Delete all exited students
              </button>
            )}
          </div>
          <div className="divide-y divide-stone-100">
            {(exitedG6Query.data || []).map((st) => (
              <div key={st.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs">
                <div>
                  <span className="font-semibold text-stone-900">{st.full_name}</span>{' '}
                  <span className="text-stone-500">({st.admission_number})</span>
                  <span className="ml-2 text-stone-500">Returns: {st.returned_count}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => setHistoryStudentId(st.id)} className="text-brand-primary hover:underline">History</button>
                  <button
                    type="button"
                    disabled={!selectedYearId || reEnrollMutation.isPending}
                    onClick={async () => {
                      const confirmed = await confirmAction({
                        title: 'Re-enroll this learner?',
                        text: `${st.full_name} will be re-enrolled into Grade 7.`,
                        confirmText: 'Re-enroll learner',
                        danger: false,
                      });
                      if (confirmed) reEnrollMutation.mutate(st);
                    }}
                    className="rounded-md bg-brand-primary px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-brand-dark disabled:opacity-40"
                  >
                    Re-enroll in Grade 7
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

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
                  className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 focus:outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15"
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
                  className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 focus:outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15"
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
                className="rounded-lg bg-brand-primary hover:bg-brand-dark px-3 py-2 text-xs font-medium text-white disabled:opacity-50"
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
                    className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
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
                    className="rounded-lg bg-brand-primary hover:bg-brand-dark px-4 py-2 text-xs font-medium text-white disabled:opacity-60"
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

      {historyStudentId !== null && (
        <LearnerHistoryView studentId={historyStudentId} onClose={() => setHistoryStudentId(null)} />
      )}
    </div>
  );
}