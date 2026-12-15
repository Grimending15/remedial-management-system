import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Calendar, Clock3, Pencil, Plus, X } from 'lucide-react';
import { api } from '../../lib/api';
import { computeTermWeeks, formatDate, formatTime, getSchoolTodayIso, getSchoolWeekdayCode } from '../../lib/dateTime';
import { formatStaffName } from '../../lib/staffName';
import { useAppContext } from '../../context/AppContext';
import { useAuth } from '../auth/useAuth';
import { useModuleRoute } from '../dashboards/DashboardRouteContext';
import { useSectionScope } from './SectionScopePicker';
import { LessonStatus } from './LessonsPage';
import { WeekNavigator } from './WeekNavigator';
import { Modal } from '../../components/Modal';

const DAYS = [
  ['MON', 'Monday'],
  ['TUE', 'Tuesday'],
  ['WED', 'Wednesday'],
  ['THU', 'Thursday'],
  ['FRI', 'Friday'],
  ['SAT', 'Saturday'],
  ['SUN', 'Sunday'],
];

// One quiet style for every weekday; Saturday (remedial day) is picked
// out with the brand tint instead of a rainbow per-day palette.
const weekdayStyle = { cell: 'bg-white', text: 'text-stone-900', sub: 'text-stone-500', border: 'border-stone-200' };
const DAY_STYLES = {
  MON: weekdayStyle,
  TUE: weekdayStyle,
  WED: weekdayStyle,
  THU: weekdayStyle,
  FRI: weekdayStyle,
  SAT: { cell: 'bg-brand-tint', text: 'text-brand-dark', sub: 'text-brand-700', border: 'border-brand-200' },
  SUN: { cell: 'bg-stone-50', text: 'text-stone-500', sub: 'text-stone-400', border: 'border-stone-200' },
};

function sessionCardLessons(session) {
  const lessons = session.lessons || [];
  const sessionLevel = lessons.filter((lesson) => !lesson.lesson_template_id);
  return sessionLevel.length ? sessionLevel : lessons;
}

function getDayViewCode(route) {
  return route[2] === 'day' && DAYS.some(([code]) => code === route[3]) ? route[3] : null;
}

const SUBJECT_CARD_COLORS = [
  'border-brand-200 bg-brand-tint',
  'border-stone-200 bg-white',
];

function subjectCardColor(subjectId) {
  const key = String(subjectId || '');
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  return SUBJECT_CARD_COLORS[hash % SUBJECT_CARD_COLORS.length];
}

const STATUS_BADGE = {
  SCHEDULED: { label: 'Scheduled', cls: 'bg-stone-100 text-stone-700' },
  ATTENDED: { label: 'Completed', cls: 'bg-emerald-100 text-emerald-800' },
  MISSED: { label: 'Missed', cls: 'bg-red-100 text-red-700' },
  MAKEUP: { label: 'Rescheduled', cls: 'bg-amber-100 text-amber-800' },
};

function getLessonStatusForDate(lesson, occurrenceDate) {
  if (!occurrenceDate) return 'SCHEDULED';
  const rec = (lesson.statusRecords || []).find((r) => r.scheduled_date === occurrenceDate);
  return rec?.status || 'SCHEDULED';
}

function getSessionStatusSummary(lessons, occurrenceDate) {
  if (!lessons.length) return null;
  const counts = { ATTENDED: 0, MISSED: 0, MAKEUP: 0, SCHEDULED: 0 };
  lessons.forEach((l) => {
    const st = getLessonStatusForDate(l, occurrenceDate);
    counts[st] = (counts[st] || 0) + 1;
  });
  if (counts.MISSED > 0) return STATUS_BADGE.MISSED;
  if (counts.MAKEUP > 0) return STATUS_BADGE.MAKEUP;
  if (counts.ATTENDED === lessons.length) return STATUS_BADGE.ATTENDED;
  return STATUS_BADGE.SCHEDULED;
}

function TimetableGrid({ sessions, grades, onAddLesson, onViewDay, onDayClick, streamFilter, canManage, occurrenceDateForDay }) {
  const [mobileDay, setMobileDay] = useState(() => getSchoolWeekdayCode());
  const sessionsByGradeAndDay = useMemo(() => {
    const map = new Map();
    sessions.forEach((session) => {
      const key = `${session.grade_level_id}|${session.day_of_week}`;
      const list = map.get(key) || [];
      list.push(session);
      map.set(key, list);
    });
    map.forEach((list) => {
      list.sort((a, b) => String(a.start_time).localeCompare(String(b.start_time)));
    });
    return map;
  }, [sessions]);

  const mobileDayMeta = DAYS.find(([code]) => code === mobileDay) || DAYS[0];
  const mobileDate = occurrenceDateForDay?.(mobileDay) || '';

  return (
    <div className="overflow-hidden rounded-xl border border-stone-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 px-4 py-3.5">
        <div>
          <h3 className="text-[13px] font-bold uppercase tracking-wide text-stone-900">Weekly Timetable</h3>
          <p className="mt-0.5 text-[11px] tabular-nums text-stone-500">
            {grades.length} {grades.length === 1 ? 'class' : 'classes'} · Monday – Sunday · select a lesson to view stream details
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={onAddLesson}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-brand-primary px-3.5 py-2 text-xs font-medium text-white hover:bg-brand-dark"
          >
            <Plus className="h-3.5 w-3.5" /> Add lesson
          </button>
        )}
      </div>

      {!grades.length ? (
        <p className="px-4 py-8 text-center text-xs text-stone-400">
          No classes are available in this section.
        </p>
      ) : (
        <>
          {/* Mobile Day-Selector + Vertical Cards (< 768px) */}
          <div className="md:hidden">
            <div className="flex gap-1.5 overflow-x-auto border-b border-stone-100 bg-stone-50 px-3 py-2.5" role="tablist" aria-label="Select day">
              {DAYS.map(([code, name]) => {
                const occ = occurrenceDateForDay?.(code) || '';
                const active = code === mobileDay;
                return (
                  <button
                    key={code}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setMobileDay(code)}
                    className={`min-h-[40px] shrink-0 rounded-lg px-3 py-1.5 text-left transition ${
                      active
                        ? 'bg-brand-primary text-white shadow-sm'
                        : 'border border-stone-200 bg-white text-stone-700 hover:bg-stone-100'
                    }`}
                  >
                    <span className="block text-[11px] font-bold uppercase">{name.slice(0, 3)}</span>
                    {occ && (
                      <span className={`block text-[10px] tabular-nums ${active ? 'text-white/80' : 'text-stone-400'}`}>
                        {formatDate(occ).slice(0, 5)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="space-y-3 p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-stone-900">{mobileDayMeta[1]}</span>
                {mobileDate && <span className="tabular-nums text-stone-500">{formatDate(mobileDate)}</span>}
              </div>

              {grades.map((grade) => {
                const cellSessions = sessionsByGradeAndDay.get(`${grade.id}|${mobileDay}`) || [];
                const cellLessons = cellSessions.flatMap((session) => (
                  sessionCardLessons(session)
                    .filter((lesson) => !streamFilter || Number(lesson.stream_id) === Number(streamFilter))
                    .map((lesson) => ({ lesson, session }))
                ));
                const visibleSessionIds = [...new Set(cellLessons.map(({ session }) => session.id))];
                const visibleSessions = streamFilter
                  ? cellSessions.filter((session) => visibleSessionIds.includes(session.id))
                  : cellSessions;

                if (!visibleSessions.length) return null;

                return (
                  <div key={grade.id} className="space-y-2 rounded-xl border border-stone-200 bg-stone-50/60 p-3">
                    <h4 className="text-xs font-bold text-stone-800">{grade.name}</h4>
                    <div className="space-y-2">
                      {visibleSessions.map((session) => {
                        const sLessons = cellLessons.filter(({ session: ls }) => ls.id === session.id).map(({ lesson }) => lesson);
                        const statusBadge = getSessionStatusSummary(sLessons, mobileDate);
                        return (
                          <div key={session.id} className="rounded-lg border border-stone-200 bg-white p-3 shadow-xs">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="truncate text-xs font-bold text-stone-900">{session.name || 'Lesson'}</p>
                                <p className="mt-0.5 flex items-center gap-1 text-[11px] tabular-nums text-stone-500">
                                  <Clock3 className="h-3 w-3 shrink-0" />
                                  {formatTime(session.start_time)} – {formatTime(session.end_time)}
                                </p>
                              </div>
                              {statusBadge && (
                                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusBadge.cls}`}>
                                  {statusBadge.label}
                                </span>
                              )}
                            </div>
                            {sLessons.length > 0 && (
                              <div className="mt-2 space-y-1 border-t border-stone-100 pt-2">
                                {sLessons.slice(0, 3).map((l) => (
                                  <p key={l.id} className="truncate text-[11px] text-stone-600">
                                    <span className="font-medium text-stone-800">{l.stream?.code || l.stream?.name || 'Stream'}</span>
                                    {' · '}
                                    {l.subject?.name || 'Unassigned'}
                                    {l.teacher ? ` · ${formatStaffName(l.teacher)}` : ''}
                                  </p>
                                ))}
                                {sLessons.length > 3 && (
                                  <p className="text-[10px] font-medium text-stone-400">+{sLessons.length - 3} more streams</p>
                                )}
                              </div>
                            )}
                            <button
                              type="button"
                              onClick={() => onViewDay?.(grade.id, mobileDay, session.id)}
                              className="mt-2.5 min-h-[36px] w-full rounded-lg bg-brand-primary px-3 py-1.5 text-center text-xs font-semibold text-white hover:bg-brand-dark"
                            >
                              View stream lessons ({sLessons.length})
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {grades.every((g) => (sessionsByGradeAndDay.get(`${g.id}|${mobileDay}`) || []).length === 0) && (
                <p className="rounded-lg border border-dashed border-stone-200 bg-stone-50 py-8 text-center text-xs text-stone-400">
                  No lessons scheduled for {mobileDayMeta[1]}.
                </p>
              )}
            </div>
          </div>

          {/* Tablet & Desktop Weekly Grid (>= 768px) */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="sticky top-0 z-10 bg-brand-dark text-white">
                <tr>
                  <th className="sticky left-0 z-20 w-[112px] bg-brand-dark px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-brand-100">Day</th>
                  {grades.map((grade) => (
                    <th key={grade.id} className="min-w-[190px] px-2 py-2.5 text-center text-[13px] font-bold text-white">
                      {grade.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y-0">
                {DAYS.map(([dayCode, dayName]) => {
                  const dayStyle = DAY_STYLES[dayCode] || DAY_STYLES.SUN;
                  const occurrenceDate = occurrenceDateForDay?.(dayCode) || '';
                  return (
                  <tr key={dayCode} className={`border-b-2 border-stone-200 ${dayCode === 'SAT' ? '[&>td]:border-t-2 [&>td]:border-dashed [&>td]:border-brand-300' : ''}`}>
                    <td className={`sticky left-0 z-10 w-[112px] border-r-2 ${dayStyle.border} ${dayStyle.cell} px-3 py-2.5 align-top whitespace-nowrap`}>
                      {onDayClick ? (
                        <button type="button" onClick={() => onDayClick(dayCode)} className={`text-[12px] font-bold uppercase tracking-wide ${dayStyle.text} hover:underline`}>
                          {dayName}
                        </button>
                      ) : (
                        <span className={`text-[12px] font-bold uppercase tracking-wide ${dayStyle.text}`}>{dayName}</span>
                      )}
                      {occurrenceDate && (
                        <span className={`mt-0.5 block text-[10px] font-medium tabular-nums ${dayStyle.sub}`}>{formatDate(occurrenceDate)}</span>
                      )}
                    </td>
                    {grades.map((grade) => {
                      const cellSessions = sessionsByGradeAndDay.get(`${grade.id}|${dayCode}`) || [];
                      const cellLessons = cellSessions.flatMap((session) => (
                        sessionCardLessons(session)
                          .filter((lesson) => !streamFilter || Number(lesson.stream_id) === Number(streamFilter))
                          .map((lesson) => ({ lesson, session }))
                      ));
                      const visibleSessionIds = [...new Set(cellLessons.map(({ session }) => session.id))];
                      const visibleSessions = streamFilter
                        ? cellSessions.filter((session) => visibleSessionIds.includes(session.id))
                        : cellSessions;
                      return (
                        <td key={grade.id} className={`min-w-[190px] ${dayStyle.cell} px-2 py-2 align-top`}>
                          {visibleSessions.length > 0 ? (
                            <div className="flex min-h-[84px] flex-col justify-center gap-2">
                              {visibleSessions.map((session) => {
                                const isMorningPrep = /morning/i.test(session.name || '');
                                const isEveningPrep = /evening/i.test(session.name || '');
                                const isSpecial = isMorningPrep || isEveningPrep;
                                const sLessons = cellLessons.filter(({ session: lessonSession }) => lessonSession.id === session.id).map(({ lesson }) => lesson);
                                const statusBadge = getSessionStatusSummary(sLessons, occurrenceDate);
                                const blockClassName = isMorningPrep
                                  ? 'border-brand-dark bg-brand-dark text-white'
                                  : isEveningPrep
                                    ? 'border-stone-800 bg-stone-800 text-white'
                                    : `border-2 ${dayStyle.border} bg-white text-stone-900`;
                                const buttonClassName = isSpecial
                                  ? 'bg-white text-brand-dark hover:bg-brand-tint'
                                  : 'bg-brand-primary text-white hover:bg-brand-dark';
                                return (
                                  <span
                                    key={session.id}
                                    className={`block rounded-lg px-2.5 py-2 shadow-sm ${blockClassName}`}
                                  >
                                    <span className="flex items-center justify-between gap-1">
                                      <span className="block truncate text-[12px] font-bold uppercase tracking-wide">
                                        {session.name || 'Lesson'}
                                      </span>
                                      {statusBadge && (
                                        <span className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-semibold ${statusBadge.cls}`}>
                                          {statusBadge.label}
                                        </span>
                                      )}
                                    </span>
                                    <span className={`mt-0.5 block text-[11px] font-medium tabular-nums ${isSpecial ? 'text-white/75' : dayStyle.sub}`}>
                                      {formatTime(session.start_time)} – {formatTime(session.end_time)}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => onViewDay?.(grade.id, dayCode, session.id)}
                                      className={`mt-2 w-full rounded-lg px-2.5 py-2 text-center text-[11px] font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40 ${buttonClassName}`}
                                      aria-label={`View ${grade.name} stream lessons for ${session.name} on ${dayName}${occurrenceDate ? ` ${formatDate(occurrenceDate)}` : ''}`}
                                    >
                                      View stream lessons
                                      <span className={`ml-1.5 rounded px-1.5 py-px text-[10px] font-semibold tabular-nums ${isSpecial ? 'bg-brand-tint text-brand-primary' : 'bg-white/20 text-white'}`}>
                                        {sLessons.length}
                                      </span>
                                    </button>
                                  </span>
                                );
                              })}
                            </div>
                          ) : (
                            <span className="flex min-h-[84px] items-center justify-center rounded-lg bg-stone-50 px-2 text-center text-[11px] text-stone-300">
                              No lessons
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function AssignmentEditor({
  session,
  lessonPlan,
  lesson,
  stream,
  assignments,
  teachers = [],
  subjects,
  assignmentsLoading,
  assignmentsError,
  subjectsError,
  onSaved,
}) {
  const queryClient = useQueryClient();
  const { goTo: goToAcademics } = useModuleRoute('academics');
  const [subjectId, setSubjectId] = useState(String(lesson?.subject_id || ''));
  const [teacherId, setTeacherId] = useState(String(lesson?.teacher_id || ''));

  const eligibleAssignments = assignments.filter(
    (assignment) =>
      Number(assignment.section_id) === Number(session.section_id) &&
      Number(assignment.grade_level_id) === Number(session.grade_level_id) &&
      (!assignment.stream_id || Number(assignment.stream_id) === Number(stream.id))
  );
  const availableSubjects = subjects.filter(
    (subject) => !subject.section_id || Number(subject.section_id) === Number(session.section_id)
  );
  const eligibleTeachers = Array.from(
    new Map(
      eligibleAssignments
        .filter((assignment) => !subjectId || Number(assignment.subject_id) === Number(subjectId))
        .map((assignment) => assignment.teacher)
        .filter(Boolean)
        .map((teacher) => [Number(teacher.id), teacher])
    ).values()
  );
  // Once a subject is picked, any teacher assigned to this section can be
  // chosen — saving creates their teacher-subject assignment for this stream.
  const sectionTeachers = subjectId
    ? teachers
      .filter((teacher) => (teacher.sectionIds || []).map(Number).includes(Number(session.section_id)))
      .map((teacher) => ({ id: teacher.id, full_name: teacher.full_name }))
    : [];
  const availableTeachers = Array.from(
    new Map([...eligibleTeachers, ...sectionTeachers].map((teacher) => [Number(teacher.id), teacher])).values()
  );
  const subjectAssignments = subjectId
    ? eligibleAssignments.filter((assignment) => Number(assignment.subject_id) === Number(subjectId))
    : [];
  const streamSubjectAssignments = subjectAssignments.filter(
    (assignment) => Number(assignment.stream_id) === Number(stream.id)
  );
  const autoPool = streamSubjectAssignments.length ? streamSubjectAssignments : subjectAssignments;
  const soleSubjectTeacher =
    autoPool.length && new Set(autoPool.map((assignment) => Number(assignment.teacher_id))).size === 1
      ? autoPool[0].teacher
      : null;
  const subjectChanged = String(subjectId || '') !== String(lesson?.subject_id || '');
  const autoTeacher = subjectId && (subjectChanged || !lesson?.teacher_id) ? soleSubjectTeacher : null;
  const effectiveTeacherId = autoTeacher ? String(autoTeacher.id) : teacherId;

  const saveAssignment = useMutation({
    mutationFn: async () => {
      const payload = {
        subjectId: subjectId ? Number(subjectId) : null,
        teacherId: effectiveTeacherId ? Number(effectiveTeacherId) : null,
        streamId: Number(stream.id),
      };
      return lesson
        ? api.put(`/lessons/lessons/${lesson.id}`, payload)
        : lessonPlan.id === 'session'
          ? api.post(`/lessons/sessions/${session.id}/assignments`, payload)
          : api.post(`/lessons/lesson-plans/${lessonPlan.id}/assignments`, payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['lessons'] });
      onSaved();
    },
  });

  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        saveAssignment.mutate();
      }}
    >
      <label className="space-y-1 text-xs text-stone-600">
        Subject
        <select
          value={subjectId}
          onChange={(event) => {
            setSubjectId(event.target.value);
            setTeacherId('');
          }}
          className="w-full rounded border border-stone-300 bg-white px-2 py-2 text-xs"
        >
          <option value="">Not assigned</option>
          {availableSubjects.map((subject) => (
            <option key={subject.id} value={subject.id}>{subject.name}</option>
          ))}
        </select>
      </label>
      {autoTeacher ? (
        <div className="text-xs text-stone-600">
          Teacher
          <span className="mt-1 block rounded border border-stone-200 bg-stone-50 px-2 py-2 font-medium text-stone-900">
            {formatStaffName(autoTeacher)}
          </span>
        </div>
      ) : (
        <label className="space-y-1 text-xs text-stone-600">
          Teacher
          <select
            value={teacherId}
            onChange={(event) => setTeacherId(event.target.value)}
            className="w-full rounded border border-stone-300 bg-white px-2 py-2 text-xs"
          >
            <option value="">Not assigned</option>
            {availableTeachers.map((teacher) => (
              <option key={teacher.id} value={teacher.id}>{formatStaffName(teacher)}</option>
            ))}
          </select>
        </label>
      )}
      {subjectsError && <p className="text-xs text-red-700">Subjects could not be loaded.</p>}
      {subjectId && !effectiveTeacherId && !availableTeachers.length && !assignmentsLoading && !assignmentsError && (
        <p className="text-xs text-stone-600">
          No teacher is assigned to this section yet, so this subject cannot be assigned to a teacher right now.{' '}
          <button
            type="button"
            onClick={() => goToAcademics('class', session.grade_level_id, 'stream', stream.id, 'subjects')}
            className="font-medium text-brand-dark underline"
          >
            Open stream subjects
          </button>
        </p>
      )}
      {!subjectId && !availableTeachers.length && !assignmentsLoading && !assignmentsError && (
        <p className="text-xs text-stone-600">
          No teacher is assigned to a subject in this stream yet. Add one under the stream&apos;s Subjects tab first.{' '}
          <button
            type="button"
            onClick={() => goToAcademics('class', session.grade_level_id, 'stream', stream.id, 'subjects')}
            className="font-medium text-brand-dark underline"
          >
            Open stream subjects
          </button>
        </p>
      )}
      {saveAssignment.isError && (
        <p className="text-xs text-red-700">
          {saveAssignment.error?.response?.data?.message || 'The timetable assignment could not be saved.'}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button
          type="submit"
          disabled={
            saveAssignment.isPending ||
            (!subjectId && !effectiveTeacherId) ||
            Boolean(effectiveTeacherId && !autoTeacher && (assignmentsLoading || assignmentsError)) ||
            Boolean(subjectId && effectiveTeacherId && !autoTeacher && !availableTeachers.some((teacher) => Number(teacher.id) === Number(effectiveTeacherId)))
          }
          className="rounded bg-brand-primary px-3 py-2 text-xs font-medium text-white hover:bg-brand-dark disabled:opacity-40"
        >
          {saveAssignment.isPending ? 'Saving…' : lesson ? 'Save assignment' : 'Assign'}
        </button>
      </div>
    </form>
  );
}

export function TimetablePageNew() {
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
  const { availableSections, selectSection } = useSectionScope();
  const { route, goTo } = useModuleRoute('timetable');
  const { goTo: goToLessons } = useModuleRoute('lessons');
  const [modalSessionId, setModalSessionId] = useState(null);
  const [editing, setEditing] = useState(null);
  const sectionChosen = route[0] === 'section' && /^\d+$/.test(route[1] || '');
  const sectionId = sectionChosen ? route[1] : '';
  const dayView = getDayViewCode(route);
  const gradeLevelId = dayView
    ? (route[4] === 'class' ? route[5] : '')
    : (route[2] === 'class' ? route[3] : '');
  const teacherStreamId = dayView
    ? (route[6] === 'stream' ? route[7] : null)
    : (route[4] === 'stream' ? route[5] : null);
  const daySessionIndex = route.indexOf('session');
  const daySessionId = dayView && daySessionIndex > -1 ? route[daySessionIndex + 1] : null;
  const canPrepareNextTerm =
    ['admin', 'superadmin'].includes(user?.activeRole) && isUpcoming && isNextTerm;
  const canManage = hasPermission('lessons.manage') && user.activeRole !== 'academic_chair' && (isCurrentPeriod || canPrepareNextTerm);
  const canRecordStatus = hasPermission('lessons.status.manage') && isCurrentPeriod;
  const todayStr = getSchoolTodayIso();

  const termWeeks = useMemo(
    () => computeTermWeeks(selectedTerm?.start_date, selectedTerm?.end_date),
    [selectedTerm?.start_date, selectedTerm?.end_date]
  );
  const [selectedWeek, setSelectedWeek] = useState(null);
  const currentWeekNumber = termWeeks.find((week) => todayStr >= week.weekStartDate && todayStr <= week.weekEndDate)?.weekNumber
    || termWeeks[0]?.weekNumber
    || 1;
  const effectiveWeek = selectedWeek ? Number(selectedWeek) : currentWeekNumber;

  const referenceQuery = useQuery({
    queryKey: ['academics', 'reference', selectedYearId, selectedSectionId, user?.id, user?.activeRole],
    queryFn: async () => (await api.get('/academics/reference')).data.data,
    enabled: Boolean(selectedYearId),
  });
  const timetableQuery = useQuery({
    queryKey: ['lessons', 'timetable', selectedYearId, selectedTermId, selectedSectionId, effectiveWeek, user?.id, user?.activeRole],
    queryFn: async () => (await api.get('/lessons', { params: { weekNumber: effectiveWeek } })).data.data,
    enabled: Boolean(selectedYearId && selectedTermId && effectiveWeek),
  });
  const assignmentsQuery = useQuery({
    queryKey: ['lessons', 'teacher-subjects', selectedYearId, selectedTermId, selectedSectionId],
    queryFn: async () => (await api.get('/lessons/teacher-subjects')).data.data,
    enabled: Boolean(canManage && selectedYearId),
  });

  const sections = availableSections.length ? availableSections : referenceQuery.data?.sections || [];
  const grades = referenceQuery.data?.grades || [];
  const selectedGrade = grades.find((grade) => String(grade.id) === gradeLevelId);
  const streams = selectedGrade?.streams || [];
  const allSessions = (timetableQuery.data?.sessions || []).filter(
    (session) => !gradeLevelId || Number(session.grade_level_id) === Number(gradeLevelId)
  );
  const myAssignmentsQuery = useQuery({
    queryKey: ['lessons', 'my-subjects', selectedYearId, selectedTermId, selectedSectionId, user?.id],
    queryFn: async () => (await api.get('/lessons/my-subjects')).data.data,
    enabled: user?.activeRole === 'teacher' && Boolean(selectedYearId && selectedTermId),
  });

  const assignments = assignmentsQuery.data?.assignments || [];
  const weekSessions = allSessions.filter(
    (session) => session.week_number == null || Number(session.week_number) === Number(effectiveWeek)
  );
  const teacherAssignmentGroups = useMemo(() => {
    if (user.activeRole !== 'teacher') return [];
    const byKey = new Map();
    (myAssignmentsQuery.data?.assignments || []).forEach((assignment) => {
      const gradeId = assignment.grade_level_id || assignment.gradeLevel?.id || assignment.stream?.grade_level_id;
      const gradeName = assignment.gradeLevel?.name || assignment.stream?.gradeLevel?.name || 'Class';
      const streamId = assignment.stream_id || assignment.stream?.id || null;
      const sectionId = assignment.section_id || assignment.gradeLevel?.section_id || assignment.section?.id;
      if (!gradeId) return;
      const key = `${gradeId}|${streamId || 0}`;
      if (!byKey.has(key)) {
        byKey.set(key, {
          key,
          gradeId,
          gradeName,
          streamId,
          streamName: assignment.stream?.name || (streamId ? '' : 'All streams'),
          streamCode: assignment.stream?.code || '',
          sectionId,
          subjects: new Set(),
        });
      }
      if (assignment.subject?.name) byKey.get(key).subjects.add(assignment.subject.name);
    });
    return [...byKey.values()].map((group) => ({ ...group, subjects: [...group.subjects] }));
  }, [myAssignmentsQuery.data, user.activeRole]);
  const teacherGradeGroups = useMemo(() => {
    const byGrade = new Map();
    teacherAssignmentGroups.forEach((group) => {
      if (!byGrade.has(group.gradeId)) {
        byGrade.set(group.gradeId, {
          gradeId: group.gradeId,
          gradeName: group.gradeName,
          sectionId: group.sectionId,
          subjects: new Set(),
        });
      }
      group.subjects.forEach((subject) => byGrade.get(group.gradeId).subjects.add(subject));
    });
    return [...byGrade.values()].map((group) => ({ ...group, subjects: [...group.subjects] }));
  }, [teacherAssignmentGroups]);
  const teacherStreamsForGrade = useMemo(
    () => teacherAssignmentGroups.filter((group) => Number(group.gradeId) === Number(gradeLevelId)),
    [teacherAssignmentGroups, gradeLevelId]
  );
  const teacherPickerNeeded =
    user.activeRole === 'teacher' && teacherAssignmentGroups.length > 0 && !gradeLevelId && !dayView;
  const teacherStreamPickerNeeded =
    user.activeRole === 'teacher' && Boolean(gradeLevelId) && !teacherStreamId && !dayView
    && teacherStreamsForGrade.length > 1;
  const streamFilter = teacherStreamId && teacherStreamId !== 'all' ? Number(teacherStreamId) : null;

  useEffect(() => {
    if (user.activeRole !== 'teacher' || !gradeLevelId || teacherStreamId || dayView) return;
    if (teacherStreamsForGrade.length === 1) {
      const onlyGroup = teacherStreamsForGrade[0];
      goTo('section', sectionId, 'class', gradeLevelId, 'stream', onlyGroup.streamId || 'all');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teacherStreamsForGrade.length, gradeLevelId, teacherStreamId, dayView]);

  const selectedSection = sections.find((section) => Number(section.id) === Number(selectedSectionId));

  useEffect(() => {
    setEditing(null);
    setModalSessionId(null);
  }, [gradeLevelId]);

  const sectionIdsKey = sections.map((section) => section.id).join(',');
  useEffect(() => {
    if (sectionChosen) {
      const routedSectionId = Number(sectionId);
      if (selectedSectionId && Number(selectedSectionId) !== routedSectionId) {
        goTo('section', selectedSectionId);
      } else if (!selectedSectionId) {
        selectSection(routedSectionId);
      }
      return;
    }

    if (selectedSectionId && sections.some((section) => Number(section.id) === Number(selectedSectionId))) {
      goTo('section', selectedSectionId);
    } else if (sections.length === 1) {
      const onlySectionId = Number(sections[0].id);
      selectSection(onlySectionId);
      goTo('section', onlySectionId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sectionChosen, sectionId, selectedSectionId, sectionIdsKey]);

  const sectionGrades = useMemo(
    () => grades.filter((grade) => Number(grade.section_id) === Number(sectionId || selectedSectionId)),
    [grades, sectionId, selectedSectionId]
  );

  const scopedGrades = sectionGrades.filter((grade) => {
    if (user.activeRole === 'class_teacher') {
      const streamIds = (user.authScope?.streamIds || []).map(Number);
      return (grade.streams || []).some((stream) => streamIds.includes(Number(stream.id)))
        || allSessions.some((session) => Number(session.grade_level_id) === Number(grade.id));
    }
    if (user.activeRole === 'academic_chair') {
      const gradeIds = (user.authScope?.gradeLevelIds || []).map(Number);
      return gradeIds.includes(Number(grade.id))
        || allSessions.some((session) => Number(session.grade_level_id) === Number(grade.id));
    }
    return true;
  });
  const visibleGrades = gradeLevelId
    ? scopedGrades.filter((grade) => Number(grade.id) === Number(gradeLevelId))
    : scopedGrades;

  const routeKey = route.join('/');
  useEffect(() => {
    // Day-view routes also carry a trailing 'session' segment (the lesson
    // whose stream lessons are being viewed); only the assignment route
    // ('.../session/<id>/lesson/...') should trigger this effect.
    if (dayView) return;
    const sessionIndex = route.indexOf('session');
    if (sessionIndex === -1) return;
    const sessions = timetableQuery.data?.sessions || [];
    const targetSession = sessions.find((session) => Number(session.id) === Number(route[sessionIndex + 1]));
    if (!targetSession) return;
    const streamIndex = route.indexOf('stream');
    const lessonIndex = route.indexOf('lesson');
    const streamId = streamIndex > -1 ? Number(route[streamIndex + 1]) : null;
    const planId = lessonIndex > -1 ? route[lessonIndex + 1] : 'session';
    selectSection(Number(targetSession.section_id));
    setModalSessionId(targetSession.id);
    if (streamId && canManage) {
      setEditing({ streamId, lessonPlanId: planId === 'session' ? 'session' : Number(planId) });
    }
    goTo('section', targetSession.section_id, 'class', targetSession.grade_level_id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey, timetableQuery.data?.sessions]);

  useEffect(() => {
    if (!modalSessionId && !editing) return undefined;
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      if (editing) setEditing(null);
      else setModalSessionId(null);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [modalSessionId, editing]);

  const goBack = () => {
    if (dayView) {
      goTo('section', sectionId, ...(gradeLevelId ? ['class', gradeLevelId, ...(teacherStreamId ? ['stream', teacherStreamId] : [])] : []));
    } else if (teacherStreamId) {
      goTo('section', sectionId, 'class', gradeLevelId);
    } else if (gradeLevelId) {
      goTo('section', sectionId);
    } else if (sections.length > 1) {
      goTo();
    }
  };

  const canGoBack = Boolean(teacherStreamId) || Boolean(gradeLevelId) || Boolean(dayView) || (sectionChosen && sections.length > 1);

  if (!selectedYearId || !selectedTermId) {
    return (
      <div className="rounded-lg border border-stone-200 bg-white p-8 text-center text-xs text-stone-500">
        Select an academic year and term to view the timetable.
      </div>
    );
  }

  if (referenceQuery.isError || timetableQuery.isError) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-8 text-center text-xs text-red-700">
        Timetable information could not be loaded.
      </div>
    );
  }

  if (referenceQuery.isLoading || timetableQuery.isLoading) {
    return (
      <div className="overflow-hidden rounded-lg border border-stone-200 bg-white" aria-hidden="true">
        <div className="border-b border-stone-100 px-4 py-3.5">
          <div className="h-4 w-44 animate-pulse rounded bg-stone-200" />
          <div className="mt-2 h-3 w-64 animate-pulse rounded bg-stone-200" />
        </div>
        <div className="grid grid-cols-2 gap-px bg-stone-100 p-px sm:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-[76px] animate-pulse bg-white p-3">
              <div className="h-3 w-20 rounded bg-stone-200" />
              <div className="mt-2 h-3 w-14 rounded bg-stone-200" />
            </div>
          ))}
        </div>
        <span className="sr-only">Loading timetable…</span>
      </div>
    );
  }

  if (teacherPickerNeeded) {
    return (
      <div>
        <h3 className="mb-1 text-xs font-semibold text-stone-800">Your assigned classes</h3>
        <p className="mb-3 text-xs text-stone-500">Select a class to view your assigned streams.</p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {teacherGradeGroups.map((group) => (
            <button
              key={group.gradeId}
              type="button"
              onClick={() => {
                if (group.sectionId) selectSection(Number(group.sectionId));
                goTo('section', group.sectionId, 'class', group.gradeId);
              }}
              className="rounded-lg border border-stone-200 bg-white p-4 text-left hover:border-brand-700 hover:bg-brand-tint"
            >
              <span className="block text-sm font-semibold text-stone-900">{group.gradeName}</span>
              <span className="mt-1 block text-[11px] text-stone-500">{group.subjects.join(' · ')}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (!sectionChosen) {
    return (
      <div>
        <h3 className="mb-2 text-xs font-semibold text-stone-800">Choose a section</h3>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {sections.map((section) => (
            <button
              key={section.id}
              type="button"
              onClick={() => {
                selectSection(Number(section.id));
                goTo('section', section.id);
              }}
              className="rounded-lg border border-stone-200 bg-white p-4 text-left hover:border-brand-700 hover:bg-brand-tint"
            >
              <span className="block text-sm font-semibold text-stone-900">{section.name}</span>
              <span className="mt-1 block text-xs text-stone-500">{section.code}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (teacherStreamPickerNeeded) {
    return (
      <div>
        <h3 className="mb-1 text-xs font-semibold text-stone-800">
          {selectedGrade?.name || 'Class'} · Your assigned streams
        </h3>
        <p className="mb-3 text-xs text-stone-500">Select a stream to view its timetable.</p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {teacherStreamsForGrade.map((group) => (
            <button
              key={group.key}
              type="button"
              onClick={() => goTo('section', sectionId, 'class', gradeLevelId, 'stream', group.streamId || 'all')}
              className="rounded-lg border border-stone-200 bg-white p-4 text-left hover:border-brand-700 hover:bg-brand-tint"
            >
              <span className="block text-sm font-semibold text-stone-900">
                {group.streamName === 'All streams' ? 'All streams' : group.streamCode || group.streamName}
              </span>
              {group.streamName && group.streamName !== 'All streams' && (
                <span className="mt-1 block text-xs text-stone-500">{group.streamName}</span>
              )}
              <span className="mt-1 block text-[11px] text-stone-500">{group.subjects.join(' · ')}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  const modalSession = allSessions.find((item) => Number(item.id) === Number(modalSessionId));
  const modalStreamsBase = modalSession?.gradeLevel?.streams || streams;
  // Subject teachers only ever see their own stream lessons in this modal.
  const modalStreams = user.activeRole === 'teacher'
    ? modalStreamsBase.filter((stream) => (modalSession?.lessons || []).some(
      (lesson) => Number(lesson.stream_id) === Number(stream.id) && Number(lesson.teacher_id) === Number(user.id)
    ))
    : modalStreamsBase;
  const editingStream = editing
    ? modalStreams.find((stream) => Number(stream.id) === Number(editing.streamId))
      || modalStreamsBase.find((stream) => Number(stream.id) === Number(editing.streamId))
    : null;
  const editingPlan =
    editing && editing.lessonPlanId !== 'session'
      ? (modalSession?.lessonPlans || []).find((plan) => Number(plan.id) === Number(editing.lessonPlanId))
      : modalSession
        ? { id: 'session', name: modalSession.name }
        : null;
  const editingLesson = (() => {
    if (!modalSession || !editingStream) return null;
    if (editing.lessonPlanId === 'session') {
      return (modalSession.lessons || []).find(
        (item) => !item.lesson_template_id && Number(item.stream_id) === Number(editingStream.id)
      ) || null;
    }
    return ((editingPlan?.assignments || [])).find(
      (item) => Number(item.stream_id) === Number(editingStream.id)
    ) || null;
  })();

  const streamRow = (stream, planId, lesson, planName) => (
    <div key={stream.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
      <div className="min-w-40">
        <p className="text-xs font-semibold text-stone-800">
          {stream.code || stream.name}
          {stream.code ? <span className="font-normal text-stone-500"> · {stream.name}</span> : null}
        </p>
        <p className="mt-0.5 text-[11px] text-stone-500">
          {lesson
            ? `${lesson.subject?.name || 'Subject not assigned'} · ${formatStaffName(lesson.teacher) || 'Teacher not assigned'}`
            : planName
              ? 'No subject or teacher assigned'
              : 'Subject not assigned · Teacher not assigned'}
        </p>
      </div>
      {canManage && (
        <button
          type="button"
          onClick={() => setEditing({ streamId: stream.id, lessonPlanId: planId })}
          className="inline-flex items-center gap-1 rounded border border-stone-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-stone-700 hover:bg-stone-50"
        >
          <Pencil className="h-3 w-3" />
          {lesson ? 'Edit assignment' : 'Assign subject / teacher'}
        </button>
      )}
    </div>
  );

  const daySessions = dayView
    ? weekSessions.filter((session) => session.day_of_week === dayView && (!daySessionId || Number(session.id) === Number(daySessionId)))
    : [];
  const dayGrades = dayView
    ? (gradeLevelId
      ? visibleGrades
      : sectionGrades.filter((grade) => daySessions.some((session) => Number(session.grade_level_id) === Number(grade.id))))
    : [];
  // The occurrence being viewed: the most recent date for this weekday on
  // or before today within the term (or the term's first such date when the
  // term is still ahead). Lesson status is recorded against this exact
  // date, so next week's identical lesson never overwrites this week's.
  const occurrenceDateForDay = (dayCode) => {
    const selectedTermWeek = termWeeks.find((w) => w.weekNumber === Number(effectiveWeek));
    const weekDay = selectedTermWeek?.days?.find((day) => day.dayOfWeek === dayCode);
    if (weekDay) return weekDay.date;
    const dayIndex = DAYS.findIndex(([code]) => code === dayCode);
    if (dayIndex < 0) return '';
    const targetJsDay = (dayIndex + 1) % 7;
    const termStartRaw = selectedTerm?.start_date ? String(selectedTerm.start_date).slice(0, 10) : '';
    const termEndRaw = selectedTerm?.end_date ? String(selectedTerm.end_date).slice(0, 10) : '';
    const endBound = termEndRaw && termEndRaw < todayStr ? termEndRaw : todayStr;
    const occurrence = new Date(`${endBound}T00:00:00.000Z`);
    occurrence.setUTCDate(occurrence.getUTCDate() - ((occurrence.getUTCDay() - targetJsDay + 7) % 7));
    let iso = occurrence.toISOString().slice(0, 10);
    if (termStartRaw && iso < termStartRaw) {
      const first = new Date(`${termStartRaw}T00:00:00.000Z`);
      first.setUTCDate(first.getUTCDate() + ((targetJsDay - first.getUTCDay() + 7) % 7));
      iso = first.toISOString().slice(0, 10);
    }
    return termEndRaw && iso > termEndRaw ? '' : iso;
  };
  const dayOccurrenceDate = dayView ? occurrenceDateForDay(dayView) : '';
  const dayDateLabel = dayOccurrenceDate ? formatDate(dayOccurrenceDate) : '';

  return (
    <section className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-base font-bold uppercase tracking-wide text-stone-900">Remedial Timetable</h2>
          <p className="mt-1 text-xs tabular-nums text-stone-500">
            {selectedTerm && selectedYear
              ? `${selectedTerm.name}, ${selectedYear.name}`
              : 'Select an academic year and term'} · {selectedSection?.name}{selectedGrade ? ` · ${selectedGrade.name}` : ''}{teacherStreamId ? ` · ${teacherStreamId === 'all' ? 'All streams' : streams.find((stream) => Number(stream.id) === Number(teacherStreamId))?.name || ''}` : ''}
          </p>
        </div>
        {canGoBack && (
          <button
            type="button"
            onClick={goBack}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-stone-700 hover:bg-stone-50"
          >
            <ArrowLeft className="h-3 w-3" /> Back
          </button>
        )}
      </header>

      <WeekNavigator
        termWeeks={termWeeks}
        selectedWeek={effectiveWeek}
        onSelectWeek={(weekNum) => setSelectedWeek(weekNum)}
        termStartDate={selectedTerm?.start_date}
        termEndDate={selectedTerm?.end_date}
      />

      {dayView ? (
        <Modal
          open
          onClose={goBack}
          title={`${daySessions[0]?.name ? `${daySessions[0].name} · ` : ''}${DAYS.find(([code]) => code === dayView)?.[1] || dayView} stream lessons${dayDateLabel ? ` · ${dayDateLabel}` : ''}`}
          wide
        >
        <section className="space-y-4" aria-label="Stream lessons for the selected day and week">
          <div>
            <p className="text-xs text-stone-500">
              Only stream lessons linked to this lesson, class and stream are shown. Status recorded here applies to {dayDateLabel || 'this date'} and does not affect other weeks.
            </p>
          </div>
          {!daySessions.length && (
            <p className="rounded-lg border border-stone-200 bg-white p-6 text-center text-xs text-stone-500">
              No lessons are scheduled on this day.
            </p>
          )}
          {dayGrades.map((grade) => {
            const gradeSessions = daySessions
              .filter((session) => Number(session.grade_level_id) === Number(grade.id))
              .sort((a, b) => String(a.start_time).localeCompare(String(b.start_time)));
            if (!gradeSessions.length) return null;
            return (
              <div key={grade.id} className="space-y-2">
                <h4 className="border-b border-stone-200 pb-1 text-sm font-bold text-brand-950">{grade.name}</h4>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {gradeSessions.flatMap((session) => {
                    const allSessionLessons = sessionCardLessons(session);
                    const lessons = streamFilter
                      ? allSessionLessons.filter((lesson) => Number(lesson.stream_id) === Number(streamFilter))
                      : allSessionLessons;
                    if (streamFilter && allSessionLessons.length && !lessons.length) return [];
                    if (!lessons.length) {
                      return [(
                        <button
                          key={`session-${session.id}`}
                          type="button"
                          onClick={() => setModalSessionId(session.id)}
                          className="rounded-lg border border-dashed border-stone-300 bg-white p-3 text-left"
                        >
                          <span className="block text-xs font-semibold text-stone-900">{session.name}</span>
                          <span className="mt-1 block text-[11px] text-stone-500">
                            {formatTime(session.start_time)}–{formatTime(session.end_time)} · No subject or teacher assigned yet
                          </span>
                        </button>
                      )];
                    }
                    return lessons.map((lesson) => (
                      <div
                        key={lesson.id}
                        className={`rounded-lg border p-3 ${subjectCardColor(`${lesson.subject_id}|${lesson.stream_id}|${session.start_time}|${lesson.id}`)}`}
                      >
                        <button
                          type="button"
                          onClick={() => setModalSessionId(session.id)}
                          className="block w-full text-left"
                        >
                          <span className="flex items-start justify-between gap-2">
                            <span className="text-xs font-semibold text-stone-900">{lesson.subject?.name || 'Subject not assigned'}</span>
                            <span className="shrink-0 rounded bg-white/70 px-1.5 py-0.5 text-[10px] font-medium text-stone-700">
                              {lesson.stream?.code || lesson.stream?.name || ''}
                            </span>
                          </span>
                          <span className="mt-1 block text-xs text-stone-700">
                            {formatStaffName(lesson.teacher) || 'Teacher not assigned'}
                            {lesson.teacher?.staff_number ? ` · ${lesson.teacher.staff_number}` : ''}
                          </span>
                          <span className="mt-0.5 block text-[11px] text-stone-500">
                            {session.name} · {formatTime(session.start_time)}–{formatTime(session.end_time)}
                          </span>
                        </button>
                        {canRecordStatus && lesson.subject_id && (lesson.teacher_id || lesson.teacher) && (
                          <div className="mt-2 border-t border-white/60 pt-2">
                            <LessonStatus
                              lesson={lesson}
                              dayOfWeek={session.day_of_week}
                              today={todayStr}
                              termStartDate={selectedTerm?.start_date}
                              termEndDate={selectedTerm?.end_date}
                              fixedDate={dayOccurrenceDate}
                            />
                          </div>
                        )}
                      </div>
                    ));
                  })}
                </div>
              </div>
            );
          })}
        </section>
        </Modal>
      ) : (
        <TimetableGrid
          sessions={weekSessions}
          grades={visibleGrades}
          onAddLesson={() => goToLessons('create', sectionId || selectedSectionId, ...(gradeLevelId ? ['class', gradeLevelId] : []))}
          onViewDay={(gradeId, dayCode, sessionId) => goTo('section', sectionId, 'day', dayCode, 'class', gradeId, ...(teacherStreamId ? ['stream', teacherStreamId] : []), ...(sessionId ? ['session', sessionId] : []))}
          onDayClick={(dayCode) => goTo('section', sectionId, 'day', dayCode, ...(gradeLevelId ? ['class', gradeLevelId, ...(teacherStreamId ? ['stream', teacherStreamId] : [])] : []))}
          streamFilter={streamFilter}
          canManage={canManage}
          occurrenceDateForDay={occurrenceDateForDay}
        />
      )}

      {modalSession && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-stone-950/50 p-4"
          onClick={() => setModalSessionId(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Lesson details for ${modalSession.name}`}
            className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-stone-200 bg-white"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="flex items-center justify-between border-b border-stone-100 px-5 py-3.5">
              <div>
                <h4 className="text-sm font-bold text-stone-900">{modalSession.name}</h4>
                <p className="mt-0.5 text-xs text-stone-500">
                  {DAYS.find(([day]) => day === modalSession.day_of_week)?.[1]} ·{' '}
                  {formatTime(modalSession.start_time)}–{formatTime(modalSession.end_time)}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close lesson details"
                onClick={() => setModalSessionId(null)}
                className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
              >
                <X className="h-4 w-4" />
              </button>
            </header>

            <div className="space-y-3 p-5">
              <section className="rounded-lg border border-stone-200">
                <h5 className="border-b border-stone-100 bg-stone-50 px-3 py-2 text-[11px] font-semibold text-stone-800">
                  Streams ({modalStreams.length})
                </h5>
                <div className="divide-y divide-stone-100">
                  {modalStreams.map((stream) =>
                    streamRow(
                      stream,
                      'session',
                      (modalSession.lessons || []).find(
                        (item) => !item.lesson_template_id && Number(item.stream_id) === Number(stream.id)
                      ),
                      null
                    )
                  )}
                  {!modalStreams.length && (
                    <p className="px-3 py-2 text-xs text-stone-500">No streams are configured for this class.</p>
                  )}
                </div>
              </section>

              {(modalSession.lessonPlans || []).map((lessonPlan) => (
                <section key={lessonPlan.id} className="rounded-lg border border-stone-200">
                  <h5 className="border-b border-stone-100 bg-stone-50 px-3 py-2 text-[11px] font-semibold text-stone-800">
                    {lessonPlan.name}
                  </h5>
                  <div className="divide-y divide-stone-100">
                    {modalStreams.map((stream) =>
                      streamRow(
                        stream,
                        lessonPlan.id,
                        (lessonPlan.assignments || []).find(
                          (item) => Number(item.stream_id) === Number(stream.id)
                        ),
                        lessonPlan.name
                      )
                    )}
                  </div>
                </section>
              ))}
            </div>
          </div>
        </div>
      )}

      {editing && editingStream && editingPlan && canManage && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-stone-950/50 p-4"
          onClick={() => setEditing(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Assign subject and teacher for ${editingStream.name}`}
            className="w-full max-w-lg rounded-lg border border-stone-200 bg-white p-5"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <h4 className="text-sm font-semibold text-stone-900">Assign subject and teacher</h4>
                <p className="mt-0.5 text-xs text-stone-500">
                  {editingStream.code || editingStream.name}
                  {editingPlan.id !== 'session' ? ` · ${editingPlan.name}` : ''}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close assignment form"
                onClick={() => setEditing(null)}
                className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <AssignmentEditor
              session={modalSession}
              lessonPlan={editingPlan}
              lesson={editingLesson}
              stream={editingStream}
              assignments={assignments}
              teachers={assignmentsQuery.data?.teachers || []}
              subjects={referenceQuery.data?.subjects || []}
              assignmentsLoading={assignmentsQuery.isLoading}
              assignmentsError={assignmentsQuery.isError}
              subjectsError={referenceQuery.isError}
              onSaved={() => setEditing(null)}
            />
          </div>
        </div>
      )}
    </section>
  );
}

export { TimetableGrid };
