import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock3, Pencil, Plus, Trash2, X } from 'lucide-react';
import { api } from '../../lib/api';
import { computeTermWeeks, formatDate, formatTime } from '../../lib/dateTime';
import { DateInput, TimeInput } from '../../components/FormattedInputs';
import { useAppContext } from '../../context/AppContext';
import { useAuth } from '../auth/useAuth';
import { useSectionScope } from './SectionScopePicker';
import { useModuleRoute } from '../dashboards/DashboardRouteContext';
import { Modal } from '../../components/Modal';
import { confirmAction } from '../../lib/notifications';

const DAYS = [
  ['MON', 'Monday'],
  ['TUE', 'Tuesday'],
  ['WED', 'Wednesday'],
  ['THU', 'Thursday'],
  ['FRI', 'Friday'],
  ['SAT', 'Saturday'],
  ['SUN', 'Sunday'],
];
const WEEKDAY_INDEX = { SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6 };

function localDate() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function getDefaultScheduledDate(lesson, dayOfWeek, today, termStartDate, termEndDate) {
  const weekday = WEEKDAY_INDEX[dayOfWeek || lesson.session?.day_of_week || lesson.day_of_week];
  if (weekday === undefined || !today) return '';

  const endDate = termEndDate && termEndDate < today ? termEndDate : today;
  const occurrence = new Date(`${endDate}T00:00:00.000Z`);
  occurrence.setUTCDate(occurrence.getUTCDate() - ((occurrence.getUTCDay() - weekday + 7) % 7));
  let date = occurrence.toISOString().slice(0, 10);

  if (termStartDate && date < termStartDate) {
    const firstOccurrence = new Date(`${termStartDate}T00:00:00.000Z`);
    firstOccurrence.setUTCDate(firstOccurrence.getUTCDate() + ((weekday - firstOccurrence.getUTCDay() + 7) % 7));
    date = firstOccurrence.toISOString().slice(0, 10);
  }

  return termEndDate && date > termEndDate ? '' : date;
}

function timeInputValue(value) {
  return String(value || '').slice(0, 5);
}

function SessionForm({ initial, sections, grades, selectedSectionId, initialGradeLevelId = '', onCancel, onSubmit, busy, error, canConfigureTimes = false, prepTimes = {}, termWeeks = [], defaultWeekNumber = '' }) {
  const [form, setForm] = useState(() => {
    const initialSectionId = String(initial?.section_id || selectedSectionId || sections[0]?.id || '');
    const initialGrades = grades.filter((grade) => String(grade.section_id) === initialSectionId);
    const preferredGradeId = initial?.grade_level_id || initialGradeLevelId || (initialGrades[0] ? initialGrades[0].id : '');
    return {
      name: initial?.name || '',
      sectionId: initialSectionId,
      gradeLevelId: String(preferredGradeId || ''),
      dayOfWeek: initial?.day_of_week || 'MON',
      weekNumber: initial?.week_number ? String(initial.week_number) : (defaultWeekNumber ? String(defaultWeekNumber) : ''),
      startTime: timeInputValue(initial?.start_time) || '08:00',
      endTime: timeInputValue(initial?.end_time) || '09:00',
    };
  });
  const availableGrades = grades.filter((grade) => String(grade.section_id) === form.sectionId);
  const pulledSection = sections.find((section) => String(section.id) === String(form.sectionId)) || null;
  const showSectionField = !initial && !selectedSectionId && sections.length > 1;
  const configuredPrepTime = prepTimes[`${form.sectionId}:${form.name}`] || null;

  const handleLessonNameChange = (name) => {
    const prepTime = prepTimes[`${form.sectionId}:${name}`];
    setForm((current) => ({
      ...current,
      name,
      ...(prepTime ? { startTime: prepTime.startTime, endTime: prepTime.endTime } : {}),
    }));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 p-4" onClick={onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={initial ? 'Edit lesson' : 'Add lesson'}
        className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-lg border border-stone-200 bg-white p-5"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <h3 className="text-sm font-semibold text-stone-900">{initial ? 'Edit lesson' : 'Add lesson'}</h3>
          <button
            type="button"
            aria-label="Close lesson form"
            onClick={onCancel}
            className="rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <form
          className="grid grid-cols-1 gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit({
              name: form.name.trim(),
              sectionId: Number(form.sectionId),
              gradeLevelId: Number(form.gradeLevelId),
              dayOfWeek: form.dayOfWeek,
              weekNumber: form.weekNumber ? Number(form.weekNumber) : null,
              startTime: form.startTime,
              endTime: form.endTime,
            });
          }}
        >
          {error && <p className="text-[11px] text-red-700">{error}</p>}
          <div className="space-y-1 text-xs font-medium text-stone-700">
            Section
            {showSectionField ? (
              <select required value={form.sectionId} onChange={(event) => setForm({ ...form, sectionId: event.target.value, gradeLevelId: '' })} className="w-full rounded-md border border-stone-300 bg-white px-2.5 py-2 text-xs">
                <option value="">Select section</option>
                {sections.map((section) => <option key={section.id} value={section.id}>{section.name}</option>)}
              </select>
            ) : (
              <p className="rounded-md border border-stone-200 bg-stone-50 px-2.5 py-2 text-xs font-medium text-stone-800">
                {pulledSection ? `${pulledSection.name} (${pulledSection.code})` : 'No section selected'}
              </p>
            )}
          </div>
          <label className="space-y-1 text-xs font-medium text-stone-700">
            Class
            <select required value={form.gradeLevelId} onChange={(event) => setForm({ ...form, gradeLevelId: event.target.value })} className="w-full rounded-md border border-stone-300 bg-white px-2.5 py-2 text-xs">
              <option value="">Select class</option>
              {availableGrades.map((grade) => <option key={grade.id} value={grade.id}>{grade.name}</option>)}
            </select>
          </label>
          <label className="space-y-1 text-xs font-medium text-stone-700">
            Day
            <select required value={form.dayOfWeek} onChange={(event) => setForm({ ...form, dayOfWeek: event.target.value })} className="w-full rounded-md border border-stone-300 bg-white px-2.5 py-2 text-xs">
              {DAYS.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
            </select>
          </label>
          <label className="space-y-1 text-xs font-medium text-stone-700">
            Week
            <select required={!initial} value={form.weekNumber} onChange={(event) => setForm({ ...form, weekNumber: event.target.value })} className="w-full rounded-md border border-stone-300 bg-white px-2.5 py-2 text-xs">
              <option value="" disabled>Select week</option>
              {initial && !initial.week_number && <option value="">Every week (recurring)</option>}
              {termWeeks.map((week) => (
                <option key={week.weekNumber} value={week.weekNumber}>
                  Week {week.weekNumber}
                </option>
              ))}
            </select>
            <span className="block text-[10px] font-normal text-stone-400">Weeks are auto-configured from the term dates. Leave a week without lessons when events take place.</span>
          </label>
          <label className="space-y-1 text-xs font-medium text-stone-700">
            Lesson name
            <select required value={form.name} onChange={(event) => handleLessonNameChange(event.target.value)} className="w-full rounded-md border border-stone-300 bg-white px-2.5 py-2 text-xs">
              <option value="">Select lesson</option>
              <option value="Morning Preps">Morning Preps</option>
              <option value="Evening Preps">Evening Preps</option>
              {form.name && !['Morning Preps', 'Evening Preps'].includes(form.name) && (
                <option value={form.name}>{form.name}</option>
              )}
            </select>
          </label>
          {canConfigureTimes ? (
            <>
              <label className="space-y-1 text-xs font-medium text-stone-700">
                Start time
                <TimeInput required value={form.startTime} onValueChange={(startTime) => setForm({ ...form, startTime })} className="w-full rounded-md border border-stone-300 bg-white px-2.5 py-2 text-xs" />
              </label>
              <label className="space-y-1 text-xs font-medium text-stone-700">
                End time
                <TimeInput required value={form.endTime} onValueChange={(endTime) => setForm({ ...form, endTime })} className="w-full rounded-md border border-stone-300 bg-white px-2.5 py-2 text-xs" />
              </label>
            </>
          ) : (
            <div className="space-y-1 text-xs font-medium text-stone-700">
              Time
              <p className="rounded-md border border-brand-200 bg-brand-tint px-2.5 py-2 text-xs font-semibold tabular-nums text-brand-primary">
                {configuredPrepTime
                  ? `${configuredPrepTime.startTime} – ${configuredPrepTime.endTime}`
                  : 'Set by admin for the selected lesson'}
              </p>
              <p className="text-[10px] font-normal text-stone-400">Prep times are configured by the school admin. Teachers are assigned after the lesson is created.</p>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={onCancel} className="rounded-md border border-stone-300 bg-white px-3 py-2 text-xs text-stone-700">Cancel</button>
            <button disabled={busy} className="rounded-md bg-brand-primary px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
              {busy ? 'Saving…' : initial ? 'Save lesson' : 'Create lesson'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
function LessonPlanForm({ lessonPlan, onCancel, onSaved }) {
  const [name, setName] = useState(lessonPlan?.name || '');
  const queryClient = useQueryClient();
  const saveLessonPlan = useMutation({
    mutationFn: async () => api.put(`/lessons/lesson-plans/${lessonPlan.id}`, { name: name.trim() }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['lessons'] });
      onSaved();
    },
  });

  return (
    <Modal open onClose={onCancel} title="Edit lesson plan">
    <form
      className="flex flex-wrap items-end gap-2 rounded-md border border-brand-200 bg-brand-tint/60 p-3"
      aria-label="Edit lesson plan form"
      onSubmit={(event) => {
        event.preventDefault();
        saveLessonPlan.mutate();
      }}
    >
      <label className="min-w-48 flex-1 space-y-1 text-[10px] text-stone-600">
        Lesson name
        <input
          required
          maxLength={120}
          value={name}
          onChange={(event) => setName(event.target.value)}
          className="w-full rounded border border-stone-300 bg-white px-2 py-1.5 text-xs"
          placeholder="e.g. Mathematics"
        />
      </label>
      {saveLessonPlan.isError && (
        <p className="w-full text-[10px] text-red-700">
          {saveLessonPlan.error?.response?.data?.message || 'The lesson could not be saved.'}
        </p>
      )}
      <button
        type="submit"
        disabled={saveLessonPlan.isPending}
        className="rounded bg-brand-primary px-2.5 py-1.5 text-[10px] font-semibold text-white disabled:opacity-50"
      >
        {saveLessonPlan.isPending ? 'Saving…' : 'Save lesson'}
      </button>
      <button
        type="button"
        onClick={onCancel}
        className="rounded border border-stone-300 bg-white px-2.5 py-1.5 text-[10px] text-stone-700"
      >
        Cancel
      </button>
    </form>
    </Modal>
  );
}

function DeleteLessonPlanButton({ lessonPlan }) {
  const queryClient = useQueryClient();
  const deletePlan = useMutation({
    mutationFn: async () => api.delete(`/lessons/lesson-plans/${lessonPlan.id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['lessons'] });
    },
  });

  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        disabled={deletePlan.isPending}
        onClick={async () => {
          deletePlan.reset();
          const confirmed = await confirmAction({
            title: 'Delete lesson?',
            text: `${lessonPlan.name || 'This lesson'} and its stream assignments will be removed. This cannot be undone.`,
            confirmText: 'Delete lesson',
          });
          if (confirmed) deletePlan.mutate();
        }}
        className="rounded px-2 py-1 text-[10px] font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
      >
        {deletePlan.isPending ? 'Deleting…' : 'Delete'}
      </button>
      {deletePlan.isError && (
        <span className="text-[10px] text-red-700">
          {deletePlan.error?.response?.data?.message || 'Delete failed.'}
        </span>
      )}
    </div>
  );
}

function DeleteLessonAssignmentButton({ lesson }) {
  const queryClient = useQueryClient();
  const deleteAssignment = useMutation({
    mutationFn: async () => api.delete(`/lessons/lessons/${lesson.id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['lessons'] }),
  });

  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        disabled={deleteAssignment.isPending}
        onClick={async () => {
          deleteAssignment.reset();
          const confirmed = await confirmAction({
            title: 'Remove assignment?',
            text: 'This removes the subject and teacher assignment for this stream lesson. This cannot be undone.',
            confirmText: 'Remove assignment',
          });
          if (confirmed) deleteAssignment.mutate();
        }}
        className="rounded px-2 py-1 text-[10px] font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
      >
        {deleteAssignment.isPending ? 'Removing…' : 'Remove assignment'}
      </button>
      {deleteAssignment.isError && (
        <span className="text-[10px] text-red-700">
          {deleteAssignment.error?.response?.data?.message || 'Assignment could not be removed.'}
        </span>
      )}
    </div>
  );
}

// Inline subject/teacher assignment for one stream lesson, saved directly
// from the Lessons page (creating the slot when none exists yet).
function InlineAssignmentEditor({ session, lesson, stream, subjects, teachers }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [subjectId, setSubjectId] = useState(String(lesson?.subject_id || ''));
  const [teacherId, setTeacherId] = useState(String(lesson?.teacher_id || ''));
  const streamId = stream?.id || lesson?.stream_id;
  const sectionSubjects = subjects.filter((subject) => !subject.section_id || Number(subject.section_id) === Number(session.section_id));
  const sectionTeachers = teachers
    .filter((teacher) => (teacher.sectionIds || []).map(Number).includes(Number(session.section_id)))
    .map((teacher) => ({ id: teacher.id, full_name: teacher.full_name }));
  if (lesson?.teacher && !sectionTeachers.some((teacher) => Number(teacher.id) === Number(lesson.teacher.id))) {
    sectionTeachers.unshift({ id: lesson.teacher.id, full_name: lesson.teacher.full_name });
  }
  const saveAssignment = useMutation({
    mutationFn: async () => {
      const payload = {
        subjectId: subjectId ? Number(subjectId) : null,
        teacherId: teacherId ? Number(teacherId) : null,
        streamId: Number(streamId),
      };
      return lesson
        ? api.put(`/lessons/lessons/${lesson.id}`, payload)
        : api.post(`/lessons/sessions/${session.id}/assignments`, payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['lessons'] });
      setOpen(false);
    },
  });
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => { saveAssignment.reset(); setOpen(true); }}
        className="inline-flex items-center gap-1 rounded border border-brand-primary bg-white px-2 py-1 text-[10px] font-semibold text-brand-primary hover:bg-brand-tint"
      >
        <Pencil className="h-3 w-3" /> {lesson ? 'Edit assignment' : 'Assign subject / teacher'}
      </button>
    );
  }
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => { event.preventDefault(); saveAssignment.mutate(); }}
    >
      <select value={subjectId} onChange={(event) => setSubjectId(event.target.value)} aria-label="Subject" className="rounded border border-stone-300 bg-white px-2 py-1.5 text-[11px]">
        <option value="">Subject not assigned</option>
        {sectionSubjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
      </select>
      <select value={teacherId} onChange={(event) => setTeacherId(event.target.value)} aria-label="Teacher" className="rounded border border-stone-300 bg-white px-2 py-1.5 text-[11px]">
        <option value="">Teacher not assigned</option>
        {sectionTeachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.full_name}</option>)}
      </select>
      <button type="submit" disabled={saveAssignment.isPending || (!subjectId && !teacherId)} className="rounded bg-brand-primary px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-brand-dark disabled:opacity-50">
        {saveAssignment.isPending ? 'Saving…' : 'Save'}
      </button>
      <button type="button" onClick={() => setOpen(false)} className="rounded px-2 py-1.5 text-[11px] text-stone-600">Cancel</button>
      {saveAssignment.isError && (
        <span className="text-[11px] text-red-700">{saveAssignment.error?.response?.data?.message || 'Assignment could not be saved.'}</span>
      )}
    </form>
  );
}

export function LessonStatus({ lesson, dayOfWeek, today, termStartDate, termEndDate, fixedDate = '' }) {
  const queryClient = useQueryClient();
  const { user: currentUser } = useAuth();
  const defaultDate = getDefaultScheduledDate(lesson, dayOfWeek, today, termStartDate, termEndDate);
  const [pickedDate, setPickedDate] = useState(defaultDate);
  // When opened for a specific day/week occurrence, the date is locked to
  // that occurrence so recording status can never affect another week.
  const date = fixedDate || pickedDate;
  const [makeupForId, setMakeupForId] = useState('');
  const [pendingMakeup, setPendingMakeup] = useState(false);
  const weekday = dayOfWeek || lesson.session?.day_of_week || lesson.day_of_week;
  const scheduledDateRecord = lesson.statusRecords?.find((record) => record.scheduled_date === date);
  const status = scheduledDateRecord?.status || '';
  // Academic chairs may record only unrecorded occurrences: once the class
  // teacher (or anyone else) has recorded this date, the chair sees it locked.
  const lockedByOtherRecorder = currentUser?.activeRole === 'academic_chair'
    && scheduledDateRecord
    && Number(scheduledDateRecord.recorded_by) !== Number(currentUser?.id);
  // Once a week's occurrence has passed, its recorded status is final in the
  // timetable view — next week's lesson replaces it with a fresh record.
  const pastOccurrenceLocked = Boolean(fixedDate && scheduledDateRecord && date < today);
  const statusBadgeClass = status === 'ATTENDED'
    ? 'bg-emerald-600 text-white'
    : status === 'MISSED'
      ? 'bg-red-600 text-white'
      : status === 'MAKEUP'
        ? 'bg-amber-500 text-white'
        : '';
  const dateMatchesSchedule = Boolean(
    date && WEEKDAY_INDEX[weekday] !== undefined &&
    new Date(`${date}T00:00:00.000Z`).getUTCDay() === WEEKDAY_INDEX[weekday] &&
    (!termStartDate || date >= termStartDate) &&
    (!termEndDate || date <= termEndDate)
  );
  const maxDate = termEndDate && termEndDate < today ? termEndDate : today;

  useEffect(() => {
    setPickedDate(defaultDate);
  }, [defaultDate, lesson.id]);

  useEffect(() => {
    setMakeupForId(String(scheduledDateRecord?.makeup_for_id || ''));
    setPendingMakeup(false);
  }, [date, scheduledDateRecord?.id, scheduledDateRecord?.makeup_for_id]);

  const missedQuery = useQuery({
    queryKey: ['lessons', 'missed', lesson.id, date],
    queryFn: async () => (await api.get('/lessons/missed-occurrences', {
      params: { lessonId: lesson.id, beforeDate: date },
    })).data.data,
    enabled: (status === 'MAKEUP' || pendingMakeup) && dateMatchesSchedule,
  });
  const saveStatus = useMutation({
    mutationFn: async ({ nextStatus, missedId }) => api.post(`/lessons/lessons/${lesson.id}/status`, {
      scheduledDate: date,
      status: nextStatus,
      makeupForId: missedId || null,
    }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['lessons'] }),
  });

  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="flex items-center gap-1 text-[10px] text-stone-600">
        Date
        {fixedDate ? (
          <span className="rounded-md border border-brand-200 bg-brand-tint px-1.5 py-1 text-[10px] font-semibold tabular-nums text-brand-primary">
            {formatDate(date)}
          </span>
        ) : (
          <DateInput
            value={date}
            min={termStartDate || undefined}
            max={maxDate || undefined}
            onValueChange={setPickedDate}
            aria-label={`Scheduled date for ${lesson.subject?.name || 'lesson'}`}
            className="rounded-md border border-stone-300 bg-white px-1.5 py-1 text-[10px]"
          />
        )}
      </label>
      {status && (
        <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${statusBadgeClass}`}>
          {status}
        </span>
      )}
      <select
        value={pendingMakeup ? 'MAKEUP' : status}
        disabled={saveStatus.isPending || !dateMatchesSchedule || lockedByOtherRecorder || pastOccurrenceLocked}
        onChange={(event) => {
          const nextStatus = event.target.value;
          if (!nextStatus) return;
          if (nextStatus === 'MAKEUP') {
            // A make-up must be linked to a particular missed lesson before
            // it can be saved; show the missed-lesson picker first.
            if (!scheduledDateRecord?.makeup_for_id) {
              setPendingMakeup(true);
              return;
            }
            saveStatus.mutate({ nextStatus, missedId: makeupForId || null });
            return;
          }
          setMakeupForId('');
          setPendingMakeup(false);
          saveStatus.mutate({ nextStatus, missedId: null });
        }}
        aria-label={`Lesson status for ${lesson.subject?.name || 'lesson'}`}
        className="rounded-md border border-stone-300 bg-white px-2 py-1.5 text-[10px]"
      >
        <option value="">Record status</option>
        <option value="ATTENDED">Attended</option>
        <option value="MISSED">Missed</option>
        <option value="MAKEUP">Make-up</option>
      </select>
      {lockedByOtherRecorder && (
        <span className="text-[10px] font-medium text-stone-500">Recorded by the class teacher</span>
      )}
      {pastOccurrenceLocked && (
        <span className="text-[10px] font-medium text-stone-500">Recorded for this week — locked</span>
      )}
      {!dateMatchesSchedule && (
        <span className="text-[10px] text-amber-800">
          {date ? `Choose a ${DAYS.find(([day]) => day === weekday)?.[1] || weekday} within this term.` : 'No scheduled date is available in this term.'}
        </span>
      )}
      {(status === 'MAKEUP' || pendingMakeup) && (
        <select
          value={makeupForId}
          required
          onChange={(event) => {
            const missedId = event.target.value;
            setMakeupForId(missedId);
            if (missedId) {
              setPendingMakeup(false);
              saveStatus.mutate({ nextStatus: 'MAKEUP', missedId });
            }
          }}
          aria-label="Missed lesson this make-up replaces"
          className="max-w-56 rounded-md border border-brand-300 bg-white px-2 py-1.5 text-[10px]"
        >
          <option value="" disabled>Link to a missed lesson…</option>
          {(missedQuery.data || []).map((row) => (
            <option key={row.id} value={row.id}>{formatDate(row.scheduled_date)} · {row.lesson?.subject?.name || 'Missed lesson'}</option>
          ))}
        </select>
      )}
      {pendingMakeup && (
        <span className="text-[10px] font-medium text-amber-800">Choose the missed lesson this make-up replaces to save.</span>
      )}
      {saveStatus.isError && <span className="text-[10px] text-red-700">Status was not saved.</span>}
    </div>
  );
}

export function LessonsPage() {
  const queryClient = useQueryClient();
  const {
    selectedYearId,
    selectedTermId,
    selectedSectionId,
    selectedYear,
    selectedTerm,
    isCurrentPeriod,
    isUpcoming,
    isNextTerm,
  } = useAppContext();
  const { hasPermission, user } = useAuth();
  const { availableSections, calendarLoading, calendarError } = useSectionScope();
  const { action, id, route, goTo, back } = useModuleRoute('lessons');
  const { goTo: goToTimetable } = useModuleRoute('timetable');
  const date = localDate();
  const gradeLevelId = action === 'class'
    ? id
    : ['edit', 'delete', 'edit-lesson'].includes(action) && route[2] === 'class'
      ? route[3]
      : '';
  const creating = action === 'create' && Boolean(id);
  const sectionPickerOpen = action === 'create' && !id;
  const createSectionId = creating ? id : '';
  const createGradeLevelId = creating && route[2] === 'class' ? route[3] : '';
  const editingSessionId = action === 'edit' ? id : null;
  const canPrepareNextTerm = ['admin', 'superadmin'].includes(user?.activeRole) &&
    isUpcoming && isNextTerm;
  const canManage = hasPermission('lessons.manage') && user?.activeRole !== 'academic_chair' && (isCurrentPeriod || canPrepareNextTerm);
  const canRecordStatus = hasPermission('lessons.status.manage') && isCurrentPeriod;
  const queryKey = ['lessons', selectedYearId, selectedTermId, selectedSectionId, date];

  const timetableQuery = useQuery({
    queryKey,
    queryFn: async () => (await api.get('/lessons')).data.data,
    enabled: Boolean(selectedYearId && selectedTermId),
  });
  const referenceQuery = useQuery({
    queryKey: ['academics', 'reference', selectedYearId, selectedSectionId, user?.id, user?.activeRole],
    queryFn: async () => (await api.get('/academics/reference')).data.data,
    enabled: Boolean(selectedYearId),
  });
  const mySubjectsQuery = useQuery({
    queryKey: ['lessons', 'my-subjects', selectedYearId, selectedSectionId, user?.id, user?.activeRole],
    queryFn: async () => (await api.get('/lessons/my-subjects')).data.data,
    enabled: user?.activeRole === 'teacher' && Boolean(selectedYearId),
  });
  const teacherSubjectsQuery = useQuery({
    queryKey: ['lessons', 'teacher-subjects', selectedYearId, selectedTermId, selectedSectionId],
    queryFn: async () => (await api.get('/lessons/teacher-subjects')).data.data,
    enabled: Boolean(canManage && selectedYearId),
  });
  const lessonTimesQuery = useQuery({
    queryKey: ['lessons', 'lesson-times', user?.id, user?.activeRole, selectedSectionId],
    queryFn: async () => (await api.get('/lessons/lesson-times')).data.data,
    enabled: Boolean(canManage),
  });
  const canConfigureTimes = Boolean(lessonTimesQuery.data?.canConfigureTimes)
    || ['admin', 'superadmin'].includes(user?.activeRole);
  const prepTimes = useMemo(() => Object.fromEntries(
    (lessonTimesQuery.data?.lessonTimes || []).map((entry) => [`${entry.sectionId}:${entry.name}`, entry])
  ), [lessonTimesQuery.data]);
  const [prepTimeDrafts, setPrepTimeDrafts] = useState({});
  useEffect(() => {
    if (lessonTimesQuery.data?.lessonTimes) {
      setPrepTimeDrafts(Object.fromEntries(
        lessonTimesQuery.data.lessonTimes.map((entry) => [
          `${entry.sectionId}:${entry.name}`,
          { name: entry.name, sectionId: entry.sectionId, sectionName: entry.sectionName, startTime: entry.startTime, endTime: entry.endTime },
        ])
      ));
    }
  }, [lessonTimesQuery.data]);
  const saveLessonTimes = useMutation({
    mutationFn: async () => api.put('/lessons/lesson-times', {
      lessonTimes: Object.values(prepTimeDrafts).map(({ name, sectionId, startTime, endTime }) => ({ name, sectionId, startTime, endTime })),
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['lessons', 'lesson-times'] });
      queryClient.invalidateQueries({ queryKey: ['lessons'] });
    },
  });
  const termWeeks = useMemo(
    () => computeTermWeeks(selectedTerm?.start_date, selectedTerm?.end_date),
    [selectedTerm?.start_date, selectedTerm?.end_date]
  );
  const defaultWeekNumber = useMemo(() => {
    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    return termWeeks.find((week) => todayIso >= week.startDate && todayIso <= week.endDate)?.weekNumber
      || termWeeks[0]?.weekNumber
      || '';
  }, [termWeeks]);
  const [selectedWeek, setSelectedWeek] = useState('');
  // Lessons are viewed per week: the user must pick a week card before the
  // class list opens. The current week is preselected/highlighted by default.
  const [weekConfirmed, setWeekConfirmed] = useState(false);
  const [selectedDay, setSelectedDay] = useState('');
  const [lessonTimesOpen, setLessonTimesOpen] = useState(false);
  const effectiveWeek = selectedWeek === 'all'
    ? 'all'
    : (selectedWeek ? Number(selectedWeek) : (defaultWeekNumber === '' ? 'all' : Number(defaultWeekNumber)));
  const saveSession = useMutation({
    mutationFn: async ({ sessionId, ...payload }) =>
      sessionId
        ? api.put(`/lessons/sessions/${sessionId}`, payload)
        : api.post('/lessons/sessions', payload),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['lessons'] });
      const session = result?.data?.data;
      if (session?.grade_level_id) goTo('class', session.grade_level_id);
      else back();
    },
  });
  const deleteSession = useMutation({
    mutationFn: async (sessionId) => api.delete(`/lessons/sessions/${sessionId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['lessons'] });
      if (gradeLevelId) goTo('class', gradeLevelId);
      else back();
    },
  });

  const allSessions = timetableQuery.data?.sessions || [];
  const sections = referenceQuery.data?.sections || availableSections;
  const grades = referenceQuery.data?.grades || [];
  const gradeOptions = useMemo(() => {
    const gradeOptionsById = new Map(allSessions
      .filter((session) => session.gradeLevel)
      .map((session) => [Number(session.gradeLevel.id), session.gradeLevel]));
    (referenceQuery.data?.grades || []).forEach((grade) => {
      gradeOptionsById.set(Number(grade.id), grade);
    });
    return [...gradeOptionsById.values()]
      .sort((left, right) => String(left.name).localeCompare(String(right.name)));
  }, [allSessions, referenceQuery.data?.grades]);
  useEffect(() => {
    if (!creating && !sectionPickerOpen && !gradeLevelId && gradeOptions.length === 1) {
      goTo('class', gradeOptions[0].id);
    }
  }, [creating, sectionPickerOpen, gradeLevelId, gradeOptions, goTo]);
  const sessions = (gradeLevelId
    ? allSessions.filter((session) => Number(session.grade_level_id) === Number(gradeLevelId))
    : [...allSessions]
  ).sort((left, right) =>
    DAYS.findIndex(([day]) => day === left.day_of_week) - DAYS.findIndex(([day]) => day === right.day_of_week) ||
    String(left.start_time).localeCompare(String(right.start_time))
  );
  const [statusFilter, setStatusFilter] = useState('ALL');
  const weekFilteredSessions = effectiveWeek === 'all'
    ? sessions
    : sessions.filter((session) => session.week_number == null || Number(session.week_number) === Number(effectiveWeek));
  const filteredSessions = statusFilter === 'ALL'
    ? weekFilteredSessions
    : weekFilteredSessions.filter((session) => {
      const sessionLessons = (session.lessons || []).filter((lesson) => !lesson.lesson_template_id);
      const statuses = sessionLessons.map((lesson) => {
        const occurrenceDate = getDefaultScheduledDate(lesson, session.day_of_week, date, selectedTerm?.start_date, selectedTerm?.end_date);
        return lesson.statusRecords?.find((record) => record.scheduled_date === occurrenceDate)?.status || null;
      });
      return statusFilter === 'UNRECORDED'
        ? statuses.every((s) => !s)
        : statuses.includes(statusFilter);
    });
  // Flow: choose class -> choose week -> choose day -> lessons for that day.
  const flowBypass = ['edit', 'delete', 'edit-lesson'].includes(action);
  const showWeekList = Boolean(gradeLevelId) && !weekConfirmed && !flowBypass && !creating && termWeeks.length > 0;
  const showDayList = Boolean(gradeLevelId) && weekConfirmed && !selectedDay && !flowBypass && !creating;
  const dayFilteredSessions = selectedDay && !flowBypass
    ? filteredSessions.filter((session) => session.day_of_week === selectedDay)
    : filteredSessions;
  const assignSubjects = teacherSubjectsQuery.data?.subjects?.length ? teacherSubjectsQuery.data.subjects : (referenceQuery.data?.subjects || []);
  const assignTeachers = teacherSubjectsQuery.data?.teachers || [];
  const sessionBeingEdited = allSessions.find((session) => Number(session.id) === Number(editingSessionId));
  const deletingSession = action === 'delete'
    ? allSessions.find((session) => Number(session.id) === Number(id))
    : null;

  const openSessionForm = () => {
    saveSession.reset();
    const selectableSections = referenceQuery.data?.sections || [];
    const preferredSection = selectableSections.find((section) => Number(section.id) === Number(selectedSectionId))
      || (selectableSections.length === 1 ? selectableSections[0] : null);
    if (preferredSection) {
      goTo('create', preferredSection.id);
      return;
    }
    goTo('create');
  };
  const openStreamAssignment = (session, lessonPlan = null) => {
    const stream = session.gradeLevel?.streams?.[0];
    if (!stream) {
      goToTimetable('section', session.section_id, 'class', session.grade_level_id);
      return;
    }
    goToTimetable(
      'section',
      session.section_id,
      'class',
      session.grade_level_id,
      'session',
      session.id,
      'lesson',
      lessonPlan?.id ?? 'session',
      'stream',
      stream.id
    );
  };

  return (
    <section className="space-y-4">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-sm font-bold text-stone-900">Lessons</h2>
          <p className="mt-1 text-xs text-stone-500">
            {selectedTerm && selectedYear
              ? `${selectedTerm.name}, ${selectedYear.name}`
              : 'Academic year and term unavailable'} · {showWeekList ? 'Choose a week.' : showDayList ? 'Choose a day.' : !gradeLevelId ? 'Choose a class.' : 'Lessons for the selected week and day.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-[11px] font-medium text-stone-600">
            Status
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              aria-label="Filter lessons by status"
              className="rounded-md border border-stone-300 bg-white px-2 py-1.5 text-[11px] font-medium text-stone-700"
            >
              <option value="ALL">All lessons</option>
              <option value="ATTENDED">Attended</option>
              <option value="MISSED">Missed</option>
              <option value="MAKEUP">Make-up</option>
              <option value="UNRECORDED">Not recorded</option>
            </select>
          </label>
          {weekConfirmed && !creating && !sectionPickerOpen && (
            <button
              type="button"
              onClick={() => { setWeekConfirmed(false); setSelectedDay(''); if (gradeLevelId) back(); }}
              className="rounded-md border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
            >
              Change week
            </button>
          )}
          {canManage && (
            <button type="button" disabled={referenceQuery.isLoading} onClick={() => {
              if (creating || sectionPickerOpen) return back();
              openSessionForm();
            }} className="inline-flex items-center gap-1.5 rounded-md bg-brand-primary px-3 py-2 text-xs font-semibold text-white hover:bg-brand-dark disabled:opacity-50">
              <Plus className="h-3.5 w-3.5" /> Add lesson
            </button>
          )}
        </div>
      </header>

      {canManage && canConfigureTimes && (
        <div>
          <button type="button" onClick={() => setLessonTimesOpen(true)} className="text-xs font-medium text-brand-dark hover:underline">Lesson Time Configurations</button>
          <Modal open={lessonTimesOpen} onClose={() => setLessonTimesOpen(false)} title="Lesson Time Configurations" wide>
        <section className="p-4" aria-label="Prep time configuration">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-xs font-semibold text-stone-900">Prep times (admin configured)</h3>
              <p className="mt-0.5 text-[11px] text-stone-500">Each section (Primary, JSS) has its own Morning and Evening Preps times. Teachers are assigned to streams after a lesson is created.</p>
            </div>
            <button
              type="button"
              disabled={saveLessonTimes.isPending || lessonTimesQuery.isLoading}
              onClick={() => saveLessonTimes.mutate()}
              className="rounded-lg bg-brand-primary px-3.5 py-2 text-xs font-medium text-white hover:bg-brand-dark disabled:opacity-50"
            >
              {saveLessonTimes.isPending ? 'Saving…' : 'Save prep times'}
            </button>
          </div>
          {saveLessonTimes.isError && (
            <p className="mt-2 text-[11px] text-red-700">{saveLessonTimes.error?.response?.data?.message || 'Prep times could not be saved.'}</p>
          )}
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {Object.entries(prepTimeDrafts).map(([draftKey, times]) => (
              <div key={draftKey} className="rounded-lg border border-stone-200 bg-brand-tint/50 p-3">
                <p className="text-[11px] font-bold uppercase tracking-wide text-brand-primary">{times.sectionName} · {times.name}</p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <label className="space-y-1 text-[10px] font-medium text-stone-600">
                    Start
                    <TimeInput
                      required
                      value={times.startTime}
                      onValueChange={(startTime) => setPrepTimeDrafts((current) => ({ ...current, [draftKey]: { ...times, startTime } }))}
                      className="w-full rounded-md border border-stone-300 bg-white px-2 py-1.5 text-xs"
                      aria-label={`${times.sectionName} ${times.name} start time`}
                    />
                  </label>
                  <label className="space-y-1 text-[10px] font-medium text-stone-600">
                    End
                    <TimeInput
                      required
                      value={times.endTime}
                      onValueChange={(endTime) => setPrepTimeDrafts((current) => ({ ...current, [draftKey]: { ...times, endTime } }))}
                      className="w-full rounded-md border border-stone-300 bg-white px-2 py-1.5 text-xs"
                      aria-label={`${times.sectionName} ${times.name} end time`}
                    />
                  </label>
                </div>
              </div>
            ))}
            {lessonTimesQuery.isLoading && <p className="text-[11px] text-stone-400">Loading prep times…</p>}
          </div>
        </section>
          </Modal>
        </div>
      )}

      {user?.activeRole === 'teacher' && (
        <section className="rounded-lg border border-stone-200 bg-white p-4">
          <h3 className="text-xs font-semibold text-stone-900">My assigned subjects</h3>
          {mySubjectsQuery.isLoading ? (
            <p className="mt-3 text-[11px] text-stone-500">Loading your subject assignments…</p>
          ) : mySubjectsQuery.isError ? (
            <p className="mt-3 text-[11px] text-red-700">Your subject assignments could not be loaded.</p>
          ) : (mySubjectsQuery.data?.assignments || []).length === 0 ? (
            <p className="mt-3 text-[11px] text-stone-500">You have no subject assignments for this year.</p>
          ) : (
            <div className="mt-3 flex flex-wrap gap-2">
              {mySubjectsQuery.data.assignments.map((assignment) => (
                <span key={assignment.id} className="rounded bg-brand-tint px-3 py-1.5 text-[10px] font-medium text-brand-dark ring-1 ring-brand-100">
                  {assignment.subject?.name} · {assignment.gradeLevel?.name || assignment.stream?.gradeLevel?.name || ''} {assignment.stream?.name || 'All streams'}
                </span>
              ))}
            </div>
          )}
        </section>
      )}

      {canManage && sectionPickerOpen && (
        <section className="overflow-hidden rounded-lg border border-stone-200 bg-white">
          <div className="border-b border-stone-100 bg-stone-50 px-4 py-3">
            <h3 className="text-xs font-semibold text-stone-900">Choose a section</h3>
            <p className="mt-0.5 text-[11px] text-stone-500">A lesson belongs to the class and appears in every stream; assign its subject and teacher per stream.</p>
          </div>
          <div className="grid gap-2 p-4 sm:grid-cols-2 lg:grid-cols-3">
            {sections.map((section) => (
              <button key={section.id} type="button" onClick={() => {
                goTo('create', section.id);
              }} className="rounded-lg border border-stone-200 bg-white p-4 text-left hover:border-brand-700 hover:bg-brand-tint">
                <span className="block text-sm font-semibold text-stone-900">{section.name}</span>
                <span className="mt-1 block text-xs text-stone-500">{section.code}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {canManage && creating && referenceQuery.isSuccess && (
        <SessionForm
          sections={sections}
          grades={grades}
          selectedSectionId={createSectionId || selectedSectionId}
          initialGradeLevelId={createGradeLevelId}
          error={saveSession.error?.response?.data?.message || ''}
          busy={saveSession.isPending}
          canConfigureTimes={canConfigureTimes}
          prepTimes={prepTimes}
          termWeeks={termWeeks}
          defaultWeekNumber={effectiveWeek === 'all' ? defaultWeekNumber : effectiveWeek}
          onCancel={() => { back(); saveSession.reset(); }}
          onSubmit={(payload) => saveSession.mutate(payload)}
        />
      )}
      {canManage && sessionBeingEdited && (
        <SessionForm
          key={sessionBeingEdited.id}
          initial={sessionBeingEdited}
          sections={sections}
          grades={grades}
          selectedSectionId={selectedSectionId}
          error={saveSession.error?.response?.data?.message || ''}
          busy={saveSession.isPending}
          canConfigureTimes={canConfigureTimes}
          prepTimes={prepTimes}
          termWeeks={termWeeks}
          defaultWeekNumber={effectiveWeek === 'all' ? defaultWeekNumber : effectiveWeek}
          onCancel={() => { back(); saveSession.reset(); }}
          onSubmit={(payload) => saveSession.mutate({ ...payload, sessionId: sessionBeingEdited.id })}
        />
      )}

      {!selectedYearId || !selectedTermId ? (
        <div className="rounded-lg border border-stone-200 bg-white p-8 text-center text-xs text-stone-500">
          {calendarLoading ? 'Loading academic year and section options…' : calendarError ? 'Academic year and section options could not be loaded.' : 'No academic year and term are available.'}
        </div>
      ) : timetableQuery.isLoading ? (
        <div className="rounded-lg border border-stone-200 bg-white p-8 text-center text-xs text-stone-500">Loading lessons…</div>
      ) : timetableQuery.isError ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-8 text-center text-xs text-red-700">Lessons could not be loaded.</div>
      ) : creating || sectionPickerOpen ? null
      : !gradeLevelId ? (
        <section className="overflow-hidden rounded-lg border border-stone-200 bg-white">
          <div className="border-b border-stone-100 bg-stone-50 px-4 py-3">
            <h3 className="text-xs font-semibold text-stone-800">Choose a class</h3>
          </div>
          {gradeOptions.length ? (
            <div className="divide-y divide-stone-100">
              {gradeOptions.map((grade) => {
                const count = sessions.filter((session) => Number(session.grade_level_id) === Number(grade.id)).length;
                return (
                  <button key={grade.id} type="button" onClick={() => { setWeekConfirmed(false); setSelectedDay(''); goTo('class', grade.id); }} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-brand-tint">
                    <span className="text-sm font-medium text-stone-900">{grade.name}</span>
                    <span className="text-xs tabular-nums text-stone-500">{count} {count === 1 ? 'lesson' : 'lessons'}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="p-6 text-center text-xs text-stone-500">No lessons are available for your permitted scope.</p>
          )}
        </section>
      ) : showWeekList ? (
        <section className="overflow-hidden rounded-lg border border-stone-200 bg-white">
          <div className="flex items-center justify-between gap-2 border-b border-stone-100 bg-stone-50 px-4 py-3">
            <h3 className="text-xs font-semibold text-stone-800">Choose a week</h3>
            <button type="button" onClick={() => back()} className="text-[11px] font-medium text-brand-dark hover:underline">Change class</button>
          </div>
          <div className="divide-y divide-stone-100">
            {termWeeks.map((week) => {
              const isCurrent = defaultWeekNumber !== '' && week.weekNumber === Number(defaultWeekNumber);
              const count = sessions.filter((session) => Number(session.grade_level_id) === Number(gradeLevelId) && (session.week_number == null || Number(session.week_number) === week.weekNumber)).length;
              return (
                <button key={week.weekNumber} type="button" aria-pressed={isCurrent} onClick={() => { setSelectedWeek(String(week.weekNumber)); setWeekConfirmed(true); setSelectedDay(''); }} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-brand-tint">
                  <span className="flex items-center gap-2">
                    <span className="text-sm font-medium text-stone-900">Week {week.weekNumber}</span>
                    {isCurrent && <span className="rounded-full bg-brand-primary px-2 py-0.5 text-[10px] font-semibold text-white">Current week</span>}
                  </span>
                  <span className="text-xs tabular-nums text-stone-500">{formatDate(week.startDate)} – {formatDate(week.endDate)} · {count} {count === 1 ? 'lesson' : 'lessons'}</span>
                </button>
              );
            })}
          </div>
        </section>
      ) : showDayList ? (
        <section className="overflow-hidden rounded-lg border border-stone-200 bg-white">
          <div className="flex items-center justify-between gap-2 border-b border-stone-100 bg-stone-50 px-4 py-3">
            <h3 className="text-xs font-semibold text-stone-800">Choose a day{effectiveWeek !== 'all' && effectiveWeek != null ? ` · Week ${effectiveWeek}` : ''}</h3>
            <button type="button" onClick={() => { setWeekConfirmed(false); setSelectedDay(''); }} className="text-[11px] font-medium text-brand-dark hover:underline">Change week</button>
          </div>
          <div className="divide-y divide-stone-100">
            {DAYS.filter(([code]) => code !== 'SUN').map(([code, label]) => {
              const count = weekFilteredSessions.filter((session) => session.day_of_week === code).length;
              return (
                <button key={code} type="button" onClick={() => setSelectedDay(code)} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-brand-tint">
                  <span className={`text-sm font-medium ${count ? 'text-stone-900' : 'text-stone-400'}`}>{label}</span>
                  <span className="text-xs tabular-nums text-stone-500">{count ? `${count} ${count === 1 ? 'lesson' : 'lessons'}` : 'No lessons'}</span>
                </button>
              );
            })}
          </div>
        </section>
      ) : dayFilteredSessions.length === 0 ? (
        <div className="rounded-lg border border-stone-200 bg-white p-8 text-center text-xs text-stone-500">
          {statusFilter === 'ALL' ? 'No lessons are set up for this class, week and day.' : 'No lessons match this status filter.'}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-stone-600">
            <span className="font-medium text-stone-800">{gradeOptions.find((grade) => Number(grade.id) === Number(gradeLevelId))?.name || ''}</span>
            {effectiveWeek !== 'all' && effectiveWeek != null && <span>· Week {effectiveWeek}</span>}
            {selectedDay && <span>· {DAYS.find(([code]) => code === selectedDay)?.[1]}</span>}
            {selectedDay && <button type="button" onClick={() => setSelectedDay('')} className="font-medium text-brand-dark hover:underline">Change day</button>}
            <button type="button" onClick={() => { setWeekConfirmed(false); setSelectedDay(''); }} className="font-medium text-brand-dark hover:underline">Change week</button>
            <button type="button" onClick={() => { back(); setWeekConfirmed(false); setSelectedDay(''); }} className="font-medium text-brand-dark hover:underline">Change class</button>
          </div>
          {dayFilteredSessions.map((session) => (
            <article key={session.id} className="overflow-hidden rounded-lg border border-stone-200 bg-white">
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 bg-stone-50 px-4 py-3">
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-stone-900">{session.name} · {session.gradeLevel?.name}</div>
                  <div className="mt-1 flex items-center gap-1 text-[10px] text-stone-500">
                    <Clock3 className="h-3 w-3" />
                    {DAYS.find(([code]) => code === session.day_of_week)?.[1]} · {formatTime(session.start_time)}–{formatTime(session.end_time)}{session.week_number ? ` · Week ${session.week_number}` : ' · Every week'}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openStreamAssignment(session)}
                    className="rounded border border-brand-primary px-3 py-1 text-[11px] font-medium text-brand-primary hover:bg-brand-tint"
                  >
                    View stream lessons
                  </button>
                  {canManage && (
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => goTo('edit', session.id, 'class', gradeLevelId)} aria-label="Edit lesson" className="rounded-md p-1.5 text-stone-500 hover:bg-stone-200"><Pencil className="h-3.5 w-3.5" /></button>
                    <button
                      type="button"
                      disabled={deleteSession.isPending}
                      title="Delete this class lesson"
                      onClick={async () => {
                        const confirmed = await confirmAction({
                          title: 'Delete lesson?',
                          text: `${session.name} and its stream assignments, named lessons, and attendance history will be removed. This cannot be undone.`,
                          confirmText: 'Delete lesson',
                        });
                        if (confirmed) deleteSession.mutate(Number(session.id));
                      }}
                      aria-label="Delete lesson"
                      className="rounded-md p-1.5 text-red-600 hover:bg-red-50 disabled:opacity-40"
                    ><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                  )}
                </div>
              </header>
              <div className="space-y-2 p-3">
                {(session.lessons || []).filter((lesson) => !lesson.lesson_template_id).map((lesson) => (
                  <div key={lesson.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-brand-200 bg-brand-tint px-3 py-2">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-stone-900">
                        {lesson.stream?.name || 'Stream'} · {lesson.subject?.name || 'Subject not assigned'} · {lesson.teacher?.full_name || 'Teacher not assigned'}
                      </p>
                      <p className="mt-0.5 text-[10px] text-stone-500">
                        {session.name} · {formatTime(session.start_time)}–{formatTime(session.end_time)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {canRecordStatus && lesson.subject_id && (lesson.teacher_id || lesson.teacher) && (
                        <LessonStatus
                          lesson={lesson}
                          dayOfWeek={session.day_of_week}
                          today={date}
                          termStartDate={selectedTerm?.start_date}
                          termEndDate={selectedTerm?.end_date}
                        />
                      )}
                      {canRecordStatus && (!lesson.subject_id || !(lesson.teacher_id || lesson.teacher)) && (
                        <span className="text-[10px] text-amber-800">Assign both subject and teacher to record attendance.</span>
                      )}
                      {canManage && <InlineAssignmentEditor session={session} lesson={lesson} stream={lesson.stream} subjects={assignSubjects} teachers={assignTeachers} />}
                      {canManage && <DeleteLessonAssignmentButton lesson={lesson} />}
                    </div>
                  </div>
                ))}
                {session.lessonPlans?.length ? session.lessonPlans.map((plan) => (
                  <section key={plan.id} className="rounded-md border border-stone-200">
                    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 bg-stone-50 px-3 py-2">
                      <h4 className="text-[11px] font-semibold text-stone-800">{plan.name}</h4>
                      {canManage && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => goTo('edit-lesson', plan.id, 'class', gradeLevelId)}
                            className="inline-flex items-center gap-1 rounded px-2 py-1 text-[10px] font-medium text-stone-600 hover:bg-stone-200"
                          >
                            <Pencil className="h-3 w-3" /> Edit
                          </button>
                          <DeleteLessonPlanButton
                            lessonPlan={plan}
                          />
                        </div>
                      )}
                    </header>
                    {action === 'edit-lesson' && Number(id) === Number(plan.id) && canManage && (
                      <div className="p-2">
                        <LessonPlanForm
                          key={`edit-${plan.id}`}
                          lessonPlan={plan}
                          onCancel={() => goTo('class', gradeLevelId)}
                          onSaved={() => goTo('class', gradeLevelId)}
                        />
                      </div>
                    )}
                    {(plan.assignments || []).length ? (
                      <div className="divide-y divide-stone-100">
                        {plan.assignments.map((lesson) => (
                          <div key={lesson.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2">
                            <div className="min-w-0">
                              <p className="truncate text-xs font-semibold text-stone-900">
                                {lesson.stream?.name || 'Stream'} · {lesson.subject?.name || 'Subject'} · {lesson.teacher?.full_name || 'Teacher'}
                              </p>
                              <p className="mt-0.5 text-[10px] text-stone-500">
                                {formatTime(session.start_time)}–{formatTime(session.end_time)}
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              {canRecordStatus && lesson.subject_id && (lesson.teacher_id || lesson.teacher) && (
                                <LessonStatus
                                  lesson={lesson}
                                  dayOfWeek={session.day_of_week}
                                  today={date}
                                  termStartDate={selectedTerm?.start_date}
                                  termEndDate={selectedTerm?.end_date}
                                />
                              )}
                              {canRecordStatus && (!lesson.subject_id || !(lesson.teacher_id || lesson.teacher)) && (
                                <span className="text-[10px] text-amber-800">Assign both subject and teacher to record attendance.</span>
                              )}
                              {canManage && <InlineAssignmentEditor session={session} lesson={lesson} stream={lesson.stream} subjects={assignSubjects} teachers={assignTeachers} />}
                              {canManage && <DeleteLessonAssignmentButton lesson={lesson} />}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                        <p className="text-[10px] text-stone-500">No stream assignments for this lesson yet.</p>
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => openStreamAssignment(session, plan)}
                            className="rounded border border-brand-200 bg-white px-2.5 py-1.5 text-[10px] font-semibold text-brand-dark hover:bg-brand-tint"
                          >
                            Add stream assignment
                          </button>
                        )}
                      </div>
                    )}
                  </section>
                )) : null}
                {canManage && (session.gradeLevel?.streams || []).filter((stream) => !(session.lessons || []).some((lesson) => !lesson.lesson_template_id && Number(lesson.stream_id) === Number(stream.id))).map((stream) => (
                  <div key={stream.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-stone-200 px-3 py-2">
                    <p className="text-[11px] text-stone-600">
                      <span className="font-semibold text-stone-800">{stream.code || stream.name}</span>
                      {' · Subject not assigned · Teacher not assigned'}
                    </p>
                    <InlineAssignmentEditor session={session} lesson={null} stream={stream} subjects={assignSubjects} teachers={assignTeachers} />
                  </div>
                ))}
                {canManage && !(session.gradeLevel?.streams || []).length && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1 py-2">
                    <p className="text-[11px] text-stone-500">No stream assignments have been added to this lesson yet.</p>
                    <button
                      type="button"
                      onClick={() => openStreamAssignment(session)}
                      className="rounded border border-brand-200 bg-white px-2.5 py-1.5 text-[10px] font-semibold text-brand-dark hover:bg-brand-tint"
                    >
                      Add stream assignment
                    </button>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
