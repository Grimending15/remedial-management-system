const { Op } = require('sequelize');
const {
  TimetableSlot,
  TimetableSession,
  GradeLevel,
  Stream,
  Subject,
  TeacherNotification,
} = require('../../database/models');
const { getCalendarState } = require('../academic-calendar/calendarService');

const WEEKDAY_CODES = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const REMINDER_MINUTES_BEFORE = 10;

function schoolToday() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function minutesOfTime(value) {
  const [h, m] = String(value || '').split(':').map(Number);
  return Number.isFinite(h) ? h * 60 + (m || 0) : null;
}

// Notify teachers whose lesson starts within the next 10 minutes.
// Runs on an interval; deduped per teacher + slot + occurrence date via
// the notification metadata, so repeated ticks never spam.
async function notifyUpcomingLessons() {
  try {
    const state = await getCalendarState({ synchronize: false });
    const academicYearId = state.currentYear?.id;
    const termId = state.currentTerm?.id;
    if (!academicYearId || !termId) return;

    const today = schoolToday();
    const weekday = WEEKDAY_CODES[new Date(`${today}T00:00:00.000Z`).getUTCDay()];
    const nowParts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit', hour12: false,
    }).formatToParts(new Date());
    const nowValues = Object.fromEntries(nowParts.map(({ type, value }) => [type, value]));
    const nowMinutes = Number(nowValues.hour) * 60 + Number(nowValues.minute);

    const slots = await TimetableSlot.findAll({
      where: {
        academic_year_id: academicYearId,
        term_id: termId,
        day_of_week: weekday,
        teacher_id: { [Op.ne]: null },
      },
      attributes: ['id', 'teacher_id'],
      include: [
        {
          model: TimetableSession,
          as: 'session',
          attributes: ['id', 'name', 'start_time', 'end_time', 'grade_level_id'],
          required: true,
        },
        { model: Subject, as: 'subject', attributes: ['name'], required: false },
        { model: Stream, as: 'stream', attributes: ['name', 'code'], required: false },
        { model: GradeLevel, as: 'gradeLevel', attributes: ['name'], required: false },
      ],
    });

    for (const slot of slots) {
      const startMinutes = minutesOfTime(slot.session?.start_time);
      if (startMinutes === null) continue;
      const minutesUntilStart = startMinutes - nowMinutes;
      if (minutesUntilStart < 0 || minutesUntilStart > REMINDER_MINUTES_BEFORE) continue;

      const teacherId = slot.teacher_id;
      const todaysReminders = await TeacherNotification.findAll({
        where: {
          user_id: teacherId,
          notification_type: 'LESSON_REMINDER',
          created_at: { [Op.gte]: `${today} 00:00:00` },
        },
        attributes: ['metadata'],
      });
      const alreadyReminded = todaysReminders.some((n) => {
        const meta = n.metadata || {};
        return Number(meta.timetableSlotId) === Number(slot.id) && meta.scheduledDate === today;
      });
      if (alreadyReminded) continue;

      const subjectLabel = slot.subject?.name || slot.session?.name || 'your lesson';
      const classLabel = [slot.gradeLevel?.name, slot.stream?.code || slot.stream?.name].filter(Boolean).join(' ');
      await TeacherNotification.create({
        user_id: teacherId,
        notification_type: 'LESSON_REMINDER',
        message: `Reminder: ${subjectLabel} starts in ${minutesUntilStart} minute${minutesUntilStart === 1 ? '' : 's'} at ${String(slot.session.start_time).slice(0, 5)}${classLabel ? ` (${classLabel})` : ''}.`,
        metadata: {
          timetableSlotId: slot.id,
          sessionId: slot.session.id,
          scheduledDate: today,
          startTime: String(slot.session.start_time).slice(0, 5),
        },
      });
    }
  } catch (error) {
    console.error('[lesson-reminders]', error.message);
  }
}

function startLessonReminders() {
  notifyUpcomingLessons();
  return setInterval(notifyUpcomingLessons, 60000);
}

module.exports = { notifyUpcomingLessons, startLessonReminders };
