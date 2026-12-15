import { AttendanceDrilldown, ChartCard, DonutChart, LineGraph, WeeklyAttendanceCard } from '../dashboards/AnalyticsCharts';
import { AssignedClassInsights } from '../dashboards/AssignedClassInsights';

// The detailed attendance/payment analysis that previously lived on the
// Overview tab, moved here so Overview stays minimalist. Data comes from
// the same /remedial/dashboard query (shared cache key with the shell).
export function ExistingAnalyticsSections({ dashboardData, user, hasPermission }) {
  if (!dashboardData) return null;
  const activeRole = user?.activeRole;
  const isAdminOrSuper = activeRole === 'superadmin' || activeRole === 'admin';
  const isAssignedClassRole = ['academic_chair', 'class_teacher', 'teacher'].includes(activeRole);
  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-bold text-stone-900">Detailed attendance &amp; payments</h3>
        <p className="mt-0.5 text-xs text-stone-500">Full breakdowns from your dashboard data for the selected period.</p>
      </div>

      {hasPermission('attendance.view') && activeRole !== 'remedial_clerk' && activeRole !== 'panel_head' && (
        <>
          <WeeklyAttendanceCard data={dashboardData?.weeklyAttendance} />
          <AttendanceDrilldown data={dashboardData?.attendanceAnalytics?.byStream || []} />
        </>
      )}

      {activeRole === 'academic_chair' && (
        <div className="grid gap-3 lg:grid-cols-2">
          <ChartCard title="Attendance by subject" subtitle="Present / recorded lessons per subject in your class scope">
            <LineGraph rows={(dashboardData?.attendanceAnalytics?.bySubject || []).map((r) => ({ label: r.name, value: r.rate, display: `${r.rate}%`, sub: `${r.present}/${r.total}` }))} valueLabel="Attendance rate per subject" />
          </ChartCard>
          <ChartCard title="Attendance by teacher" subtitle="Present / recorded lessons per teacher in your class scope">
            <DonutChart segments={(dashboardData?.attendanceAnalytics?.byTeacher || []).map((r) => ({ label: r.name, value: r.total, display: `${r.rate}%`, sub: `${r.present}/${r.total}` }))} centerValue={`${(dashboardData?.attendanceAnalytics?.byTeacher || []).length ? Math.round(((dashboardData.attendanceAnalytics.byTeacher.reduce((s, r) => s + r.present, 0)) / Math.max(1, dashboardData.attendanceAnalytics.byTeacher.reduce((s, r) => s + r.total, 0))) * 100) : 0}%`} centerLabel="present overall" />
            <div className="mt-4 border-t border-stone-100 pt-3">
              <LineGraph rows={(dashboardData?.attendanceAnalytics?.byTeacher || []).map((r) => ({ label: r.name, value: r.rate, display: `${r.rate}%`, sub: `${r.present}/${r.total}` }))} valueLabel="Attendance rate per teacher" />
            </div>
          </ChartCard>
        </div>
      )}

      {activeRole === 'class_teacher' && (
        <ChartCard title="Attendance by subject" subtitle="Present / recorded lessons per subject in your stream">
          <LineGraph rows={(dashboardData?.attendanceAnalytics?.bySubject || []).map((r) => ({ label: r.name, value: r.rate, display: `${r.rate}%`, sub: `${r.present}/${r.total}` }))} valueLabel="Attendance rate per subject" />
        </ChartCard>
      )}

      {activeRole === 'teacher' && (
        <ChartCard title="My attendance by subject" subtitle="Your recorded lessons per subject this term">
          <LineGraph rows={(dashboardData?.attendanceAnalytics?.bySubject || []).map((r) => ({ label: r.name, value: r.rate, display: `${r.rate}%`, sub: `${r.present}/${r.total}` }))} valueLabel="Attendance rate per subject" />
        </ChartCard>
      )}

      {(activeRole === 'remedial_clerk' || isAdminOrSuper) && (
        <ChartCard title="Payments by class" subtitle="Remedial amounts collected per class this term">
          <DonutChart segments={(dashboardData?.paymentsAnalytics?.byClass || []).map((r) => ({ label: r.name, value: r.totalCollectedKes, display: `KES ${Number(r.totalCollectedKes).toLocaleString()}`, sub: `${r.paymentsCount} payments` }))} centerValue={`KES ${Number((dashboardData?.paymentsAnalytics?.byClass || []).reduce((s, r) => s + Number(r.totalCollectedKes || 0), 0)).toLocaleString()}`} centerLabel="collected" />
          <div className="mt-4 border-t border-stone-100 pt-3">
            <LineGraph rows={(dashboardData?.paymentsAnalytics?.byClass || []).map((r) => ({ label: r.name, value: Number(r.totalCollectedKes || 0), display: `KES ${Number(r.totalCollectedKes || 0).toLocaleString()}`, shortDisplay: Number(r.totalCollectedKes || 0) >= 1000 ? `${Math.round(Number(r.totalCollectedKes) / 1000)}k` : String(Number(r.totalCollectedKes || 0)), sub: `${r.paymentsCount} payments · ${r.studentCount} students` }))} valueLabel="Amount collected per class (KES thousands)" />
          </div>
        </ChartCard>
      )}

      {isAssignedClassRole && (dashboardData?.assignmentHeading || user?.assignmentHeading) && (
        <AssignedClassInsights dashboardData={dashboardData} teacherMode={activeRole === 'teacher'} />
      )}
    </div>
  );
}
