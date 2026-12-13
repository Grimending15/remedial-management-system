export function AssignedClassInsights({ dashboardData, teacherMode = false }) {
  const attendanceByDate = new Map();
  const attendanceBySubject = new Map();
  for (const attendance of dashboardData?.attendances || []) {
    const date = String(attendance.attendance_date || '').slice(0, 10);
    if (attendance.status === 'EXCUSED') continue;

    if (date) {
      const day = attendanceByDate.get(date) || { present: 0, total: 0 };
      day.total += 1;
      if (attendance.status === 'PRESENT') day.present += 1;
      attendanceByDate.set(date, day);
    }

    const subjectName = attendance.timetableSlot?.subject?.name;
    if (subjectName) {
      const subject = attendanceBySubject.get(subjectName) || { present: 0, total: 0 };
      subject.total += 1;
      if (attendance.status === 'PRESENT') subject.present += 1;
      attendanceBySubject.set(subjectName, subject);
    }
  }

  const recordedTrend = [...attendanceByDate.entries()]
    .sort(([dateA], [dateB]) => dateA.localeCompare(dateB))
    .slice(-7)
    .map(([date, counts]) => ({
      day: new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short' }),
      rate: Math.round((counts.present / counts.total) * 100),
    }));
  const subjectRates = [...attendanceBySubject.entries()]
    .map(([name, counts]) => ({
      name,
      present: counts.present,
      total: counts.total,
      rate: Math.round((counts.present / counts.total) * 100),
    }))
    .sort((left, right) => right.total - left.total)
    .slice(0, 3);
  const streamRates = dashboardData?.streamAttendanceRates || [];

  return (
    <section className="grid grid-cols-1 gap-3 lg:grid-cols-2">
      <article className="rounded-lg border border-stone-200 bg-white p-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-stone-900">
            {teacherMode ? 'Your attendance trend' : 'Attendance trend'}
          </h2>
          <span className={`rounded px-2 py-1 text-[10px] font-semibold ${
            !dashboardData
              ? 'bg-stone-100 text-stone-600'
              : recordedTrend.length
                ? 'bg-brand-tint text-brand-primary'
                : 'bg-stone-100 text-stone-600'
          }`}>
            {!dashboardData
              ? 'WAITING'
              : recordedTrend.length
                ? 'LIVE DATA'
                : 'NO DATA'}
          </span>
        </div>
        <p className="mt-1 text-[11px] text-stone-500">
          {!dashboardData
            ? 'Waiting for the selected class and term data to load.'
            : teacherMode
              ? 'Calculated from attendance records for the lessons assigned to you.'
              : 'Calculated from attendance records for your assigned class.'}
        </p>
        {recordedTrend.length ? (
          <div className="mt-4 flex h-28 items-end gap-2">
            {recordedTrend.map((item) => (
              <div key={item.day} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                <span className="text-[10px] text-stone-500">{item.rate}%</span>
                <div className="flex h-16 w-full items-end rounded-t bg-brand-tint">
                  <div
                    className="w-full rounded-t bg-brand-700"
                    style={{ height: `${Math.max(8, item.rate)}%` }}
                  />
                </div>
                <span className="text-[10px] text-stone-500">{item.day}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="mt-4 flex h-28 items-center justify-center text-xs text-stone-400">
            {dashboardData
              ? 'No attendance has been recorded for this period yet.'
              : 'Attendance data is not available until the dashboard loads.'}
          </div>
        )}
      </article>

      {teacherMode ? (
        <article className="rounded-lg border border-stone-200 bg-white p-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-stone-900">Attendance by stream</h2>
            <span className={`rounded px-2 py-1 text-[10px] font-semibold ${
              streamRates.some((stream) => stream.rate !== null)
                ? 'bg-brand-tint text-brand-primary'
                : 'bg-stone-100 text-stone-600'
            }`}>
              {streamRates.some((stream) => stream.rate !== null) ? 'LIVE DATA' : 'NO DATA'}
            </span>
          </div>
          <p className="mt-1 text-[11px] text-stone-500">
            Present attendance divided by recorded, non-excused attendance in your assigned streams.
          </p>
          {streamRates.length ? (
            <div className="mt-4 space-y-3">
              {streamRates.map((stream) => (
                <div key={stream.id}>
                  <div className="mb-1 flex items-center justify-between text-[11px]">
                    <span className="text-stone-600">{[stream.gradeName, stream.name].filter(Boolean).join(' ')}</span>
                    <span className="font-semibold text-stone-800">{stream.rate === null ? 'No data' : `${stream.rate}%`}</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-stone-100">
                    <div className="h-full rounded-full bg-brand-700" style={{ width: `${stream.rate || 0}%` }} />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="mt-4 rounded-md bg-stone-50 p-4 text-center text-xs text-stone-500">
              No stream attendance has been recorded for your assigned lessons yet.
            </div>
          )}
        </article>
      ) : (
        <article className="rounded-lg border border-stone-200 bg-white p-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-stone-900">Attendance by subject</h2>
            <span className={`rounded px-2 py-1 text-[10px] font-semibold ${
              subjectRates.length
                ? 'bg-brand-tint text-brand-primary'
                : 'bg-stone-100 text-stone-600'
            }`}>
              {subjectRates.length ? 'LIVE DATA' : 'NO DATA'}
            </span>
          </div>
          <p className="mt-1 text-[11px] text-stone-500">
            Present attendance divided by recorded, non-excused attendance in each subject.
          </p>
          {subjectRates.length ? (
            <div className="mt-4 space-y-3">
              {subjectRates.map((subject) => (
              <div key={subject.name}>
                <div className="mb-1 flex items-center justify-between text-[11px]">
                  <span className="text-stone-600">{subject.name}</span>
                  <span className="font-semibold text-stone-800">{subject.rate}%</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-stone-100">
                  <div className="h-full rounded-full bg-brand-700" style={{ width: `${subject.rate}%` }} />
                </div>
              </div>
              ))}
            </div>
          ) : (
            <div className="mt-4 rounded-md bg-stone-50 p-4 text-center text-xs text-stone-500">
              No subject attendance has been recorded for this period yet.
            </div>
          )}
        </article>
      )}
    </section>
  );
}
