const SCHOOL_TIME_ZONE = 'Africa/Nairobi';

function isValidDateParts(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;
}

function parseDateTime(value) {
  if (value instanceof Date) return value;
  if (typeof value !== 'string' || !value.trim()) return null;

  const normalized = value.trim();
  const localDateTime = normalized.match(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/);
  const parsedValue = localDateTime
    ? `${normalized.replace(' ', 'T')}+03:00`
    : normalized;
  const date = new Date(parsedValue);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDate(value) {
  if (typeof value === 'string') {
    const dateOnly = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (dateOnly) {
      const [, yearText, month, day] = dateOnly;
      const year = Number(yearText);
      if (!isValidDateParts(year, Number(month), Number(day))) return '—';
      return `${day}-${month}-${yearText.slice(-2)}`;
    }
  }

  const date = parseDateTime(value);
  if (!date) return '—';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: SCHOOL_TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return `${values.day}-${values.month}-${values.year}`;
}

function formatClock(hour, minute) {
  const meridiem = hour < 12 ? 'am' : 'pm';
  const hour12 = hour % 12 || 12;
  return `${String(hour12).padStart(2, '0')}:${String(minute).padStart(2, '0')} ${meridiem}`;
}

export function formatTime(value) {
  if (typeof value === 'string') {
    const normalized = value.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(normalized)) return '—';
    const timeOnly = normalized.match(/^(\d{1,2}):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?$/);
    if (timeOnly) {
      const hour = Number(timeOnly[1]);
      if (hour < 0 || hour > 23) return '—';
      return formatClock(hour, Number(timeOnly[2]));
    }
  }

  const date = parseDateTime(value);
  if (!date) return '—';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: SCHOOL_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return `${values.hour}:${values.minute} ${values.dayPeriod.toLowerCase()}`;
}

export function formatDateTime(value) {
  const date = formatDate(value);
  if (date === '—') return date;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return date;
  const time = formatTime(value);
  return time === '—' ? date : `${date} ${time}`;
}

const WEEK_DAY_LABELS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

export function getSchoolTodayIso() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: SCHOOL_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function getSchoolWeekdayCode(dateIso = null) {
  const iso = dateIso || getSchoolTodayIso();
  const match = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return 'MON';
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return WEEK_DAY_LABELS[date.getUTCDay()] || 'MON';
}

export function formatWeekRange(startDate, endDate) {
  const parse = (value) => {
    const match = String(value || '').slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return null;
    return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  };
  const s = parse(startDate);
  const e = parse(endDate);
  if (!s || !e) return '';
  const fmtMonthDay = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
  });
  const fmtFull = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  return `${fmtMonthDay.format(s)} – ${fmtFull.format(e)}`;
}

export function computeTermWeeks(startDate, endDate) {
  const parse = (value) => {
    const match = String(value || '').slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return null;
    return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  };
  const format = (date) => date.toISOString().slice(0, 10);
  const start = parse(startDate);
  const end = parse(endDate);
  if (!start || !end || end < start) return [];
  const firstSunday = new Date(start);
  firstSunday.setUTCDate(start.getUTCDate() - start.getUTCDay());
  const weeks = [];
  let weekNumber = 1;
  for (let cursor = new Date(firstSunday); cursor <= end; cursor.setUTCDate(cursor.getUTCDate() + 7)) {
    const weekEnd = new Date(cursor);
    weekEnd.setUTCDate(cursor.getUTCDate() + 6);
    const clippedStart = cursor < start ? start : cursor;
    const clippedEnd = weekEnd > end ? end : weekEnd;
    const days = WEEK_DAY_LABELS
      .map((dayOfWeek, offset) => {
        const dayDate = new Date(cursor);
        dayDate.setUTCDate(cursor.getUTCDate() + offset);
        return { dayOfWeek, date: format(dayDate) };
      })
      .filter(({ date }) => date >= format(start) && date <= format(end));
    weeks.push({
      weekNumber,
      startDate: format(clippedStart),
      endDate: format(clippedEnd),
      weekStartDate: format(cursor),
      weekEndDate: format(weekEnd),
      days,
    });
    weekNumber += 1;
  }
  return weeks;
}
