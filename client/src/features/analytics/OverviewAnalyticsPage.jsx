import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { flexRender, getCoreRowModel, getSortedRowModel, useReactTable } from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpRight, Maximize2, Printer, TrendingDown, TrendingUp } from 'lucide-react';
import { api } from '../../lib/api';
import { useAppContext } from '../../context/AppContext';
import { useAuth, getDashboardPathForUser } from '../auth/useAuth';
import { AnalyticsBar, AnalyticsDoughnut, AnalyticsLine } from './AnalyticsCharts';
import { DownloadButtons } from '../../lib/downloads';
import { Modal } from '../../components/Modal';

const kes = (v) => `KES ${Number(v || 0).toLocaleString()}`;
const num = (v) => Number(v || 0).toLocaleString();
const selectClass = 'rounded-md border border-stone-300 bg-white px-2 py-1.5 text-[11px] font-medium text-stone-700';

function DeltaBadge({ delta, unit }) {
  if (delta == null) return <span className="text-[10px] text-stone-400">no prior period</span>;
  const good = delta >= 0;
  const Icon = good ? TrendingUp : TrendingDown;
  const suffix = unit === 'pp' ? ' pts' : '';
  const text = unit === 'kes' ? `${good ? '+' : '−'}${kes(Math.abs(delta))}` : `${good ? '+' : '−'}${Math.abs(delta)}${suffix}`;
  return (
    <span className={`inline-flex items-center gap-1 text-[10px] font-semibold tabular-nums ${good ? 'text-brand-primary' : 'text-red-600'}`}>
      <Icon className="h-3 w-3" /> {text} <span className="font-normal text-stone-400">vs prev. term</span>
    </span>
  );
}

function KpiCard({ label, value, delta, unit, sub, onClick, actionLabel }) {
  const interactive = typeof onClick === 'function';
  const baseClass = 'rounded-2xl border border-stone-200 bg-white p-4 text-left transition';
  const interactiveClass = interactive
    ? 'cursor-pointer hover:border-brand-300 hover:bg-brand-tint/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40'
    : '';
  const content = (
    <>
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] font-medium uppercase tracking-wide text-stone-500">{label}</p>
        {interactive && <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-stone-400" aria-hidden="true" />}
      </div>
      <p className="mt-1 text-xl font-bold tabular-nums text-stone-900">{value ?? '—'}</p>
      <div className="mt-1 flex items-center justify-between gap-2">
        <DeltaBadge delta={delta} unit={unit} />
        {sub && <span className="text-[10px] tabular-nums text-stone-400">{sub}</span>}
      </div>
    </>
  );

  if (interactive) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={actionLabel || `${label}: view details`}
        className={`${baseClass} ${interactiveClass}`}
      >
        {content}
      </button>
    );
  }
  return <div className={baseClass}>{content}</div>;
}

function Card({ title, subtitle, action, onEnlarge, children }) {
  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-stone-900">{title}</h3>
          {subtitle && <p className="mt-0.5 text-[11px] text-stone-500">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-1.5">
          {action}
          {onEnlarge && (
            <button
              type="button"
              onClick={onEnlarge}
              aria-label={`Enlarge ${title}`}
              title="Enlarge"
              className="rounded-md border border-stone-200 bg-white p-1.5 text-stone-500 hover:bg-stone-50 hover:text-stone-900"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
      {children}
    </section>
  );
}

function Toggle({ options, value, onChange }) {
  return (
    <div className="flex rounded-lg bg-stone-100 p-0.5" role="tablist" aria-label="Chart dataset">
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          role="tab"
          aria-selected={value === opt.value}
          onClick={() => onChange(opt.value)}
          className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${value === opt.value ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500 hover:text-stone-800'}`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

function SpotlightList({ title, rows, onRowClick }) {
  return (
    <div>
      <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-stone-500">{title}</h4>
      {rows.length ? (
        <ol className="space-y-1.5">
          {rows.map((row, i) => {
            const inner = (
              <>
                <span className="w-4 shrink-0 font-bold tabular-nums text-stone-400">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate font-medium text-stone-800">
                  {row.className ? `${row.className} · ` : ''}{row.name}
                </span>
                <span className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-stone-100 sm:block">
                  <span className="block h-full rounded-full bg-brand-primary" style={{ width: `${Math.min(100, row.rate || 0)}%` }} />
                </span>
                <span className="shrink-0 font-semibold tabular-nums text-stone-900">{row.rate}%</span>
                <span className="shrink-0 tabular-nums text-stone-400">{row.delivered ?? row.present ?? 0}/{row.total}</span>
              </>
            );
            return (
              <li key={`${row.name}-${i}`}>
                {onRowClick ? (
                  <button
                    type="button"
                    onClick={() => onRowClick(row)}
                    className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-xs hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40"
                  >
                    {inner}
                  </button>
                ) : (
                  <div className="flex items-center gap-2 px-1.5 py-1 text-xs">{inner}</div>
                )}
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="text-xs text-stone-400">No data in scope yet.</p>
      )}
    </div>
  );
}

function useSectionAnalytics(sectionKey, filters, enabled) {
  const { selectedYearId, selectedTermId, selectedSectionId } = useAppContext();
  const { user } = useAuth();
  return useQuery({
    queryKey: ['analytics', 'section', sectionKey, selectedYearId, selectedTermId, selectedSectionId, filters, user?.id, user?.activeRole],
    queryFn: async () => {
      const params = {
        ...(selectedYearId ? { academicYearId: selectedYearId } : {}),
        ...(selectedTermId ? { termId: selectedTermId } : {}),
        ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== '' && v != null)),
      };
      return (await api.get('/analytics/overview', { params })).data.data;
    },
    enabled: Boolean(enabled && selectedYearId && selectedTermId),
    placeholderData: (prev) => prev,
  });
}

export function OverviewAnalyticsPage() {
  const { selectedYearId, selectedTermId, selectedSectionId, selectedYear, selectedTerm } = useAppContext();
  const { user, hasPermission } = useAuth();
  const navigate = useNavigate();
  const basePath = user ? getDashboardPathForUser(user) : '';
  const activeRole = user?.activeRole;
  const isClerk = activeRole === 'remedial_clerk';
  const isClassTeacher = activeRole === 'class_teacher';
  const isPanelHead = activeRole === 'panel_head';
  const isTeacher = activeRole === 'teacher';

  // Section-specific filter states (no global filter bar!)
  const [studentFilters, setStudentFilters] = useState({ gradeLevelId: '', streamId: '' });
  const [lessonFilters, setLessonFilters] = useState({ subjectId: '', teacherId: '', lessonStatus: '', dateFrom: '', dateTo: '' });
  const [financeFilters, setFinanceFilters] = useState({ paymentMethod: '', gradeLevelId: '', streamId: '' });

  const [compareBy, setCompareBy] = useState('bySubject');
  const [trendBy, setTrendBy] = useState('attendance');
  const [sorting, setSorting] = useState([]);

  // Enlarged modal states
  const [expandedCard, setExpandedCard] = useState(null);
  const [spotlightModalOpen, setSpotlightModalOpen] = useState(false);
  const [spotlightTab, setSpotlightTab] = useState('subjects');
  const [selectedClassStreams, setSelectedClassStreams] = useState(null);

  const referenceQuery = useQuery({
    queryKey: ['academics', 'reference', selectedYearId, selectedSectionId, user?.id, user?.activeRole],
    queryFn: async () => (await api.get('/academics/reference')).data.data,
    enabled: Boolean(selectedYearId),
  });
  const grades = referenceQuery.data?.grades || [];
  const subjects = referenceQuery.data?.subjects || [];

  // Base overview query (shared key with DashboardShell)
  const baseQuery = useQuery({
    queryKey: ['analytics', 'overview', 'base', selectedYearId, selectedTermId, selectedSectionId, user?.id, user?.activeRole],
    queryFn: async () => {
      const params = {};
      if (selectedYearId) params.academicYearId = selectedYearId;
      if (selectedTermId) params.termId = selectedTermId;
      return (await api.get('/analytics/overview', { params })).data.data;
    },
    enabled: Boolean(selectedYearId && selectedTermId),
  });

  const hasStudentFilters = Object.values(studentFilters).some(Boolean);
  const hasLessonFilters = Object.values(lessonFilters).some(Boolean);
  const hasFinanceFilters = Object.values(financeFilters).some(Boolean);

  const studentSectionQuery = useSectionAnalytics('students', studentFilters, hasStudentFilters);
  const lessonSectionQuery = useSectionAnalytics('lessons', lessonFilters, hasLessonFilters);
  const financeSectionQuery = useSectionAnalytics('finance', financeFilters, hasFinanceFilters);

  const data = baseQuery.data;
  const studentData = hasStudentFilters ? (studentSectionQuery.data || data) : data;
  const lessonData = hasLessonFilters ? (lessonSectionQuery.data || data) : data;
  // Heatmap is shortened to the current term week only.
  const heatmapAllWeeks = lessonData?.attendanceExtra?.heatmap?.weeks || [];
  const heatmapCurrentWeek = lessonData?.attendanceExtra?.heatmap?.currentWeek;
  const heatmapWeeks = heatmapCurrentWeek
    ? heatmapAllWeeks.filter((w) => w.week === heatmapCurrentWeek)
    : heatmapAllWeeks.filter((w) => w.cells.some((c) => c != null)).slice(-1);
  const financeData = hasFinanceFilters ? (financeSectionQuery.data || data) : data;

  const kpis = data?.kpis || {};

  const streamsForStudentGrade = studentFilters.gradeLevelId
    ? (grades.find((g) => Number(g.id) === Number(studentFilters.gradeLevelId))?.streams || [])
    : grades.flatMap((g) => (g.streams || []).map((s) => ({ ...s, className: g.name })));

  const streamsForFinanceGrade = financeFilters.gradeLevelId
    ? (grades.find((g) => Number(g.id) === Number(financeFilters.gradeLevelId))?.streams || [])
    : grades.flatMap((g) => (g.streams || []).map((s) => ({ ...s, className: g.name })));

  const compareRows = useMemo(() => {
    const source = lessonData?.comparative?.[compareBy] || [];
    return source.map((r) => ({
      ...r,
      label: r.name,
      value: r.rate,
      sub: `${r.delivered ?? 0}/${r.total} delivered`,
    }));
  }, [lessonData, compareBy]);

  const trendRows = useMemo(() => (data?.trend?.weeks || []).map((w) => (
    trendBy === 'attendance'
      ? { label: `W${w.week}`, value: w.attendanceRate, sub: `${num(w.lessons)} lessons` }
      : { label: `W${w.week}`, value: w.collectedKes, sub: kes(w.collectedKes) }
  )), [data, trendBy]);

  const showClassBreakdown = !isClassTeacher && !isTeacher && !isPanelHead && (data?.visibility?.learners || data?.visibility?.fees);
  const classTableData = useMemo(() => data?.breakdown?.byClass || [], [data]);
  const classColumns = useMemo(() => [
    { accessorKey: 'className', header: 'Class' },
    { accessorKey: 'students', header: 'Students' },
    ...(data?.visibility?.fees ? [
      { accessorKey: 'expectedKes', header: 'Expected', cell: (info) => kes(info.getValue()) },
      { accessorKey: 'collectedKes', header: 'Collected', cell: (info) => kes(info.getValue()) },
      { accessorKey: 'collectionRate', header: 'Collection %', cell: (info) => (info.getValue() == null ? '—' : `${info.getValue()}%`) },
    ] : []),
    ...(!isClerk ? [
      { accessorKey: 'attendanceRate', header: 'Teacher Delivery %', cell: (info) => `${info.getValue() ?? 0}%` },
      { accessorKey: 'lessons', header: 'Recorded' },
    ] : []),
    {
      id: 'streams',
      header: 'Streams',
      enableSorting: false,
      cell: (info) => (
        <button
          type="button"
          onClick={() => setSelectedClassStreams(info.row.original)}
          className="font-semibold text-brand-primary hover:underline"
        >
          View streams ({info.row.original.streamsCount || info.row.original.streams?.length || 0})
        </button>
      ),
    },
  ], [data?.visibility?.fees, isClerk]);

  const classTable = useReactTable({
    data: classTableData,
    columns: classColumns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  const attTotal = (lessonData?.distribution?.attendanceStatus || []).reduce((s, r) => s + r.value, 0);
  const payTotal = (financeData?.distribution?.paymentTiers || []).reduce((s, r) => s + r.value, 0);

  const canGoStudents = !isPanelHead && (hasPermission('learners.view') || hasPermission('learners.manage'));
  const canGoFees = !isPanelHead && hasPermission('fees.view');
  const canGoTimetable = hasPermission('timetable.view');
  const canGoLessons = hasPermission('timetable.view') || hasPermission('lessons.manage') || hasPermission('lessons.status.manage');

  const navigateDrilldown = (tab, params = {}) => {
    if (!basePath) return;
    const qs = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== '' && v != null)
    ).toString();
    navigate(`${basePath}/${tab}${qs ? `?${qs}` : ''}`);
  };

  const openChartModal = (title, subtitle, renderFn) => {
    setExpandedCard({ title, subtitle, render: renderFn });
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-stone-900">Detailed Analytics</h2>
          <p className="mt-0.5 text-xs text-stone-500">
            {selectedTerm?.name}{selectedYear ? `, ${selectedYear.name}` : ''} · {isClerk ? 'remedial payments only, for your assigned sections' : 'scoped to your assigned role'}
            {data?.previousTerm ? ` · deltas vs ${data.previousTerm.name}` : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-stone-700 hover:bg-stone-50"
        >
          <Printer className="h-3.5 w-3.5" /> Print
        </button>
      </header>

      {baseQuery.isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-hidden="true">
          {Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-stone-200" />)}
        </div>
      ) : baseQuery.isError ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center">
          <p className="text-xs font-semibold text-red-800">Analytics could not be loaded.</p>
          <button type="button" onClick={() => baseQuery.refetch()} className="mt-2 rounded-md bg-red-700 px-3 py-1.5 text-[11px] font-semibold text-white">Retry</button>
        </div>
      ) : (
        <>
          {/* Headline KPIs with clickable drill-down navigation */}
          <section className={`grid gap-3 sm:grid-cols-2 ${isClerk ? 'lg:grid-cols-3' : isPanelHead ? 'lg:grid-cols-2' : 'lg:grid-cols-4'}`} aria-label="Key metrics">
            {data?.visibility?.learners && !isPanelHead && (
              <KpiCard
                label="Students in scope"
                value={num(kpis.students?.value)}
                delta={kpis.students?.delta}
                unit="count"
                onClick={canGoStudents ? () => navigateDrilldown('students') : undefined}
                actionLabel="View students in scope"
              />
            )}
            {data?.visibility?.attendance && !isClerk && (
              <KpiCard
                label="Teacher attendance rate"
                value={kpis.teacherAttendanceRate?.value == null ? '—' : `${kpis.teacherAttendanceRate.value}%`}
                delta={kpis.teacherAttendanceRate?.delta}
                unit="pp"
                sub={kpis.lessonsRecorded ? `${num(kpis.lessonsRecorded.value)} recorded` : ''}
                onClick={canGoLessons ? () => navigateDrilldown('lessons') : undefined}
                actionLabel="View lessons"
              />
            )}
            {isPanelHead && (
              <KpiCard
                label="Scheduled lessons"
                value={num(lessonData?.lessons?.scheduledSlots)}
                sub={`${num(lessonData?.lessons?.delivered)} delivered · ${num(lessonData?.lessons?.missed)} missed`}
                onClick={canGoTimetable ? () => navigateDrilldown('timetable') : undefined}
                actionLabel="View panel timetable"
              />
            )}
            {data?.visibility?.fees && !isPanelHead && (
              <>
                <KpiCard
                  label="Collected (remedial)"
                  value={kes(kpis.collectedKes?.value)}
                  delta={kpis.collectedKes?.delta}
                  unit="kes"
                  onClick={canGoFees ? () => navigateDrilldown('fees') : undefined}
                  actionLabel="View remedial payments"
                />
                <KpiCard
                  label="Collection rate"
                  value={kpis.collectionRate?.value == null ? '—' : `${kpis.collectionRate.value}%`}
                  delta={kpis.collectionRate?.delta}
                  unit="pp"
                  onClick={canGoFees ? () => navigateDrilldown('fees') : undefined}
                  actionLabel="View remedial fee collection"
                />
              </>
            )}
          </section>

          {/* Term Trend — hidden for remedial_clerk */}
          {!isClerk && (
            <Card
              title="Trend across term weeks"
              subtitle="Weekly progression for the selected term"
              onEnlarge={() => openChartModal('Trend across term weeks', 'Weekly progression for the selected term', () => (
                <AnalyticsLine
                  rows={trendRows}
                  valueLabel={trendBy === 'attendance' ? 'Teacher delivery rate' : 'Collected KES'}
                  suffix={trendBy === 'attendance' ? '%' : ''}
                />
              ))}
              action={data?.visibility?.fees ? (
                <Toggle
                  value={trendBy}
                  onChange={setTrendBy}
                  options={[
                    { value: 'attendance', label: 'Teacher Delivery %' },
                    { value: 'collections', label: 'Collections KES' },
                  ]}
                />
              ) : null}
            >
              <AnalyticsLine
                rows={trendRows}
                valueLabel={trendBy === 'attendance' ? 'Teacher delivery rate' : 'Collected KES'}
                suffix={trendBy === 'attendance' ? '%' : ''}
              />
            </Card>
          )}

          {/* SECTION 1: STUDENT ENROLLMENT ANALYTICS (local filters only; hidden for clerk, panel_head, and class_teacher's redundant class/section cards) */}
          {data?.visibility?.learners && !isClerk && !isPanelHead && !isClassTeacher && (
            <section className="space-y-3 rounded-2xl border border-stone-200 bg-stone-50/50 p-4" aria-label="Student analytics">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-stone-900">Student Enrollment Analytics</h3>
                  <p className="text-[11px] text-stone-500">Filters here apply only to student enrollment charts. Click a bar to open student records.</p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    value={studentFilters.gradeLevelId}
                    onChange={(e) => setStudentFilters({ gradeLevelId: e.target.value, streamId: '' })}
                    aria-label="Filter student analytics by class"
                    className={selectClass}
                  >
                    <option value="">All classes</option>
                    {grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                  </select>
                  <select
                    value={studentFilters.streamId}
                    onChange={(e) => setStudentFilters((prev) => ({ ...prev, streamId: e.target.value }))}
                    aria-label="Filter student analytics by stream"
                    className={selectClass}
                  >
                    <option value="">All streams</option>
                    {streamsForStudentGrade.map((s) => (
                      <option key={s.id} value={s.id}>{s.className ? `${s.className} · ` : ''}{s.code || s.name}</option>
                    ))}
                  </select>
                  {hasStudentFilters && (
                    <button
                      type="button"
                      onClick={() => setStudentFilters({ gradeLevelId: '', streamId: '' })}
                      className="rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-stone-600 hover:bg-stone-50"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>

              <div className="grid gap-3 lg:grid-cols-3">
                <Card
                  title="Enrollment by grade"
                  subtitle="Distinct enrolled students per class in scope"
                  onEnlarge={() => openChartModal('Enrollment by grade', 'Distinct enrolled students per class in scope', () => (
                    <AnalyticsBar
                      rows={(studentData?.enrollment?.byGrade || []).map((r) => ({ gradeLevelId: r.gradeLevelId, label: r.name, value: r.students, sub: `${r.students} students` }))}
                      valueLabel="Students"
                      suffix=""
                      tall
                      onItemClick={canGoStudents ? (row) => navigateDrilldown('students', { gradeLevelId: row.gradeLevelId }) : undefined}
                    />
                  ))}
                >
                  <AnalyticsBar
                    rows={(studentData?.enrollment?.byGrade || []).map((r) => ({ gradeLevelId: r.gradeLevelId, label: r.name, value: r.students, sub: `${r.students} students` }))}
                    valueLabel="Students"
                    suffix=""
                    onItemClick={canGoStudents ? (row) => navigateDrilldown('students', { gradeLevelId: row.gradeLevelId }) : undefined}
                  />
                </Card>
                <Card
                  title="Enrollment by stream"
                  subtitle="Distinct enrolled students per stream in scope"
                  onEnlarge={() => openChartModal('Enrollment by stream', 'Distinct enrolled students per stream in scope', () => (
                    <AnalyticsBar
                      rows={(studentData?.enrollment?.byStream || []).map((r) => ({ streamId: r.streamId, label: `${r.className ? `${r.className} · ` : ''}${r.name}`, value: r.students, sub: `${r.students} students` }))}
                      valueLabel="Students"
                      suffix=""
                      tall
                      onItemClick={canGoStudents ? (row) => navigateDrilldown('students', { streamId: row.streamId }) : undefined}
                    />
                  ))}
                >
                  <AnalyticsBar
                    rows={(studentData?.enrollment?.byStream || []).map((r) => ({ streamId: r.streamId, label: `${r.className ? `${r.className} · ` : ''}${r.name}`, value: r.students, sub: `${r.students} students` }))}
                    valueLabel="Students"
                    suffix=""
                    onItemClick={canGoStudents ? (row) => navigateDrilldown('students', { streamId: row.streamId }) : undefined}
                  />
                </Card>
                <Card
                  title="Students by section"
                  subtitle="Distinct enrolled students per section"
                  onEnlarge={() => openChartModal('Students by section', 'Distinct enrolled students per section', () => (
                    <AnalyticsDoughnut
                      rows={(studentData?.enrollment?.bySection || []).map((r, _i, arr) => ({
                        sectionId: r.sectionId,
                        label: r.name,
                        value: r.students,
                        percentage: arr.reduce((s, x) => s + x.students, 0) ? Math.round((r.students / arr.reduce((s, x) => s + x.students, 0)) * 1000) / 10 : 0,
                      }))}
                      centerValue={num((studentData?.enrollment?.bySection || []).reduce((s, r) => s + r.students, 0))}
                      centerLabel="students"
                      onItemClick={canGoStudents ? () => navigateDrilldown('students') : undefined}
                    />
                  ))}
                >
                  <AnalyticsDoughnut
                    rows={(studentData?.enrollment?.bySection || []).map((r, _i, arr) => ({
                      sectionId: r.sectionId,
                      label: r.name,
                      value: r.students,
                      percentage: arr.reduce((s, x) => s + x.students, 0) ? Math.round((r.students / arr.reduce((s, x) => s + x.students, 0)) * 1000) / 10 : 0,
                    }))}
                    centerValue={num((studentData?.enrollment?.bySection || []).reduce((s, r) => s + r.students, 0))}
                    centerLabel="students"
                    onItemClick={canGoStudents ? () => navigateDrilldown('students') : undefined}
                  />
                </Card>
              </div>
            </section>
          )}

          {/* SECTION 2: TEACHER ATTENDANCE & LESSON DELIVERY ANALYTICS (local filters only) */}
          {data?.visibility?.attendance && !isClerk && (
            <section className="space-y-3 rounded-2xl border border-stone-200 bg-stone-50/50 p-4" aria-label="Teacher attendance and lesson analytics">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-stone-900">Teacher Attendance &amp; Lesson Delivery</h3>
                  <p className="text-[11px] text-stone-500">Based on recorded teacher lesson outcomes. Filters here apply only to teacher &amp; lesson metrics.</p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    value={lessonFilters.subjectId}
                    onChange={(e) => setLessonFilters((p) => ({ ...p, subjectId: e.target.value }))}
                    aria-label="Filter teacher analytics by subject"
                    className={selectClass}
                  >
                    <option value="">All subjects</option>
                    {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                  {!isTeacher && (
                    <select
                      value={lessonFilters.teacherId}
                      onChange={(e) => setLessonFilters((p) => ({ ...p, teacherId: e.target.value }))}
                      aria-label="Filter teacher analytics by teacher"
                      className={selectClass}
                    >
                      <option value="">All teachers</option>
                      {(data?.teachers || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </select>
                  )}
                  <select
                    value={lessonFilters.lessonStatus}
                    onChange={(e) => setLessonFilters((p) => ({ ...p, lessonStatus: e.target.value }))}
                    aria-label="Filter teacher analytics by lesson status"
                    className={selectClass}
                  >
                    <option value="">All statuses</option>
                    <option value="ATTENDED">Completed</option>
                    <option value="MAKEUP">Rescheduled</option>
                    <option value="MISSED">Missed</option>
                  </select>
                  <input
                    type="date"
                    value={lessonFilters.dateFrom}
                    onChange={(e) => setLessonFilters((p) => ({ ...p, dateFrom: e.target.value }))}
                    aria-label="Teacher analytics from date"
                    className={selectClass}
                  />
                  <input
                    type="date"
                    value={lessonFilters.dateTo}
                    onChange={(e) => setLessonFilters((p) => ({ ...p, dateTo: e.target.value }))}
                    aria-label="Teacher analytics to date"
                    className={selectClass}
                  />
                  {hasLessonFilters && (
                    <button
                      type="button"
                      onClick={() => setLessonFilters({ subjectId: '', teacherId: '', lessonStatus: '', dateFrom: '', dateTo: '' })}
                      className="rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-stone-600 hover:bg-stone-50"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {[
                  ['Scheduled slots', num(lessonData?.lessons?.scheduledSlots)],
                  ['Lesson sessions', num(lessonData?.lessons?.scheduledSessions)],
                  ['Delivered lessons', num(lessonData?.lessons?.delivered)],
                  ['Missed lessons', num(lessonData?.lessons?.missed)],
                  ['Delivery rate', lessonData?.lessons?.deliveryRate == null ? '—' : `${lessonData.lessons.deliveryRate}%`],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-2xl border border-stone-200 bg-white p-4">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-stone-500">{label}</p>
                    <p className="mt-1 text-lg font-bold tabular-nums text-stone-900">{value}</p>
                  </div>
                ))}
              </div>

              <div className="grid gap-3 lg:grid-cols-3">
                <Card
                  title="Teacher lesson status"
                  subtitle="Completed, rescheduled, and missed lessons"
                  onEnlarge={() => openChartModal('Teacher lesson status', 'Completed, rescheduled, and missed lessons', () => (
                    <AnalyticsDoughnut
                      rows={lessonData?.distribution?.attendanceStatus || []}
                      centerValue={num(attTotal)}
                      centerLabel="recorded"
                      onItemClick={canGoLessons ? () => navigateDrilldown('lessons') : undefined}
                    />
                  ))}
                >
                  <AnalyticsDoughnut
                    rows={lessonData?.distribution?.attendanceStatus || []}
                    centerValue={num(attTotal)}
                    centerLabel="recorded"
                    onItemClick={canGoLessons ? () => navigateDrilldown('lessons') : undefined}
                  />
                </Card>
                <div className="lg:col-span-2">
                  <Card
                    title="Comparative lesson delivery"
                    subtitle="Delivered share of recorded lessons across groups"
                    onEnlarge={() => openChartModal('Comparative lesson delivery', 'Delivered share of recorded lessons across groups', () => (
                      <AnalyticsBar
                        rows={compareRows}
                        valueLabel="Lesson delivery rate"
                        tall
                        onItemClick={canGoTimetable ? () => navigateDrilldown('timetable') : undefined}
                      />
                    ))}
                    action={(
                      <Toggle
                        value={compareBy}
                        onChange={setCompareBy}
                        options={[
                          { value: 'bySubject', label: 'Subject' },
                          { value: 'byClass', label: 'Class' },
                        ]}
                      />
                    )}
                  >
                    <AnalyticsBar
                      rows={compareRows}
                      valueLabel="Lesson delivery rate"
                      onItemClick={canGoTimetable ? () => navigateDrilldown('timetable') : undefined}
                    />
                  </Card>
                </div>
              </div>

              <div className="grid gap-3 lg:grid-cols-3">
                <Card
                  title="Spotlight"
                  subtitle="Click any item or enlarge to view all"
                  onEnlarge={() => { setSpotlightTab('subjects'); setSpotlightModalOpen(true); }}
                >
                  <div className="space-y-4">
                    <SpotlightList
                      title="Top subjects"
                      rows={lessonData?.spotlight?.topSubjects || []}
                      onRowClick={() => { setSpotlightTab('subjects'); setSpotlightModalOpen(true); }}
                    />
                  </div>
                </Card>
                <Card
                  title="Teacher attendance by weekday"
                  subtitle="Delivered share per weekday"
                  onEnlarge={() => openChartModal('Teacher attendance by weekday', 'Delivered share per weekday', () => (
                    <AnalyticsBar
                      rows={(lessonData?.attendanceExtra?.byWeekday || []).map((r) => ({ label: r.day, value: r.rate, sub: `${r.delivered}/${r.total}` }))}
                      valueLabel="Delivery rate"
                      tall
                    />
                  ))}
                >
                  <AnalyticsBar
                    rows={(lessonData?.attendanceExtra?.byWeekday || []).map((r) => ({ label: r.day, value: r.rate, sub: `${r.delivered}/${r.total}` }))}
                    valueLabel="Delivery rate"
                  />
                </Card>
                <Card
                  title="Teacher attendance by month"
                  subtitle="Recorded lesson delivery per month"
                  onEnlarge={() => openChartModal('Teacher attendance by month', 'Recorded lesson delivery per month', () => (
                    <AnalyticsLine
                      rows={(lessonData?.attendanceExtra?.byMonth || []).map((r) => ({ label: r.month, value: r.rate, sub: `${r.delivered}/${r.total}` }))}
                      valueLabel="Delivery rate"
                    />
                  ))}
                >
                  <AnalyticsLine
                    rows={(lessonData?.attendanceExtra?.byMonth || []).map((r) => ({ label: r.month, value: r.rate, sub: `${r.delivered}/${r.total}` }))}
                    valueLabel="Delivery rate"
                  />
                </Card>
              </div>

              <Card
                title="Teacher attendance heatmap"
                subtitle={`Current week${heatmapCurrentWeek ? ` (Week ${heatmapCurrentWeek})` : ''} — cell = teacher delivery rate (%) per weekday`}
                onEnlarge={() => openChartModal('Teacher attendance heatmap', `Current week${heatmapCurrentWeek ? ` (Week ${heatmapCurrentWeek})` : ''} — cell = teacher delivery rate (%) per weekday`, () => (
                  heatmapWeeks.some((w) => w.cells.some((c) => c != null)) ? (
                    <div className="overflow-x-auto">
                      <table className="w-full text-center text-xs">
                        <thead>
                          <tr>
                            <th className="px-2 py-1.5 text-left font-semibold text-stone-500">Week</th>
                            {(lessonData.attendanceExtra.heatmap.days || []).map((d) => (
                              <th key={d} className="px-2 py-1.5 font-semibold text-stone-500">{d}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {heatmapWeeks.map((w) => (
                            <tr key={w.week}>
                              <td className="px-2 py-1.5 text-left font-medium tabular-nums text-stone-600">W{w.week}</td>
                              {w.cells.map((c, i) => (
                                <td
                                  key={i}
                                  className="rounded px-2 py-2 tabular-nums"
                                  style={c == null ? undefined : { backgroundColor: `rgba(17, 88, 42, ${0.08 + (c / 100) * 0.55})`, color: c > 70 ? '#ffffff' : '#1c1917' }}
                                >
                                  {c == null ? '—' : `${c}%`}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : <p className="py-8 text-center text-xs text-stone-400">No teacher lesson outcomes recorded in scope.</p>
                ))}
              >
                {heatmapWeeks.some((w) => w.cells.some((c) => c != null)) ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-center text-[11px]">
                      <thead>
                        <tr>
                          <th className="px-2 py-1 text-left font-semibold text-stone-500">Week</th>
                          {(lessonData.attendanceExtra.heatmap.days || []).map((d) => (
                            <th key={d} className="px-2 py-1 font-semibold text-stone-500">{d}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {heatmapWeeks.map((w) => (
                          <tr key={w.week}>
                            <td className="px-2 py-1 text-left font-medium tabular-nums text-stone-600">W{w.week}</td>
                            {w.cells.map((c, i) => (
                              <td
                                key={i}
                                className="rounded px-2 py-1.5 tabular-nums"
                                style={c == null ? undefined : { backgroundColor: `rgba(17, 88, 42, ${0.08 + (c / 100) * 0.55})`, color: c > 70 ? '#ffffff' : '#1c1917' }}
                              >
                                {c == null ? '—' : `${c}%`}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <p className="py-8 text-center text-xs text-stone-400">No teacher lesson outcomes recorded in scope.</p>}
              </Card>
            </section>
          )}

          {/* SECTION 3: FINANCIAL ANALYTICS (local filters only) */}
          {data?.visibility?.fees && !isPanelHead && (
            <section className="space-y-3 rounded-2xl border border-stone-200 bg-stone-50/50 p-4" aria-label="Financial analytics">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-stone-900">Financial Analytics</h3>
                  <p className="text-[11px] text-stone-500">Filters here apply only to remedial fee collections. Click a chart to view payment records.</p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    value={financeFilters.paymentMethod}
                    onChange={(e) => setFinanceFilters((p) => ({ ...p, paymentMethod: e.target.value }))}
                    aria-label="Filter financial analytics by payment method"
                    className={selectClass}
                  >
                    <option value="">All payment methods</option>
                    <option value="CASH">Cash</option>
                    <option value="MPESA">M-Pesa</option>
                    <option value="BANK">Bank</option>
                  </select>
                  {!isClassTeacher && (
                    <>
                      <select
                        value={financeFilters.gradeLevelId}
                        onChange={(e) => setFinanceFilters((p) => ({ ...p, gradeLevelId: e.target.value, streamId: '' }))}
                        aria-label="Filter financial analytics by class"
                        className={selectClass}
                      >
                        <option value="">All classes</option>
                        {grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                      </select>
                      <select
                        value={financeFilters.streamId}
                        onChange={(e) => setFinanceFilters((p) => ({ ...p, streamId: e.target.value }))}
                        aria-label="Filter financial analytics by stream"
                        className={selectClass}
                      >
                        <option value="">All streams</option>
                        {streamsForFinanceGrade.map((s) => (
                          <option key={s.id} value={s.id}>{s.className ? `${s.className} · ` : ''}{s.code || s.name}</option>
                        ))}
                      </select>
                    </>
                  )}
                  {hasFinanceFilters && (
                    <button
                      type="button"
                      onClick={() => setFinanceFilters({ paymentMethod: '', gradeLevelId: '', streamId: '' })}
                      className="rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-stone-600 hover:bg-stone-50"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-2xl border border-stone-200 bg-white p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-stone-500">Expected fees</p>
                  <p className="mt-1 text-lg font-bold tabular-nums text-stone-900">{kes(financeData?.finance?.outstanding?.expectedKes)}</p>
                </div>
                <div className="rounded-2xl border border-stone-200 bg-white p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-stone-500">Collected</p>
                  <p className="mt-1 text-lg font-bold tabular-nums text-brand-primary">{kes(financeData?.finance?.outstanding?.collectedKes)}</p>
                </div>
                <div className="rounded-2xl border border-stone-200 bg-white p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-stone-500">Outstanding</p>
                  <p className="mt-1 text-lg font-bold tabular-nums text-stone-900">{kes(financeData?.finance?.outstanding?.outstandingKes)}</p>
                </div>
              </div>

              <div className="grid gap-3 lg:grid-cols-3">
                <Card
                  title="Payment tiers"
                  subtitle="Students by remedial payment status"
                  onEnlarge={() => openChartModal('Payment tiers', 'Students by remedial payment status', () => (
                    <AnalyticsDoughnut
                      rows={financeData?.distribution?.paymentTiers || []}
                      centerValue={num(payTotal)}
                      centerLabel="students"
                      onItemClick={canGoFees ? () => navigateDrilldown('fees') : undefined}
                    />
                  ))}
                >
                  <AnalyticsDoughnut
                    rows={financeData?.distribution?.paymentTiers || []}
                    centerValue={num(payTotal)}
                    centerLabel="students"
                    onItemClick={canGoFees ? () => navigateDrilldown('fees') : undefined}
                  />
                </Card>
                <Card
                  title="Collections by payment method"
                  subtitle="Amounts received per method in scope"
                  onEnlarge={() => openChartModal('Collections by payment method', 'Amounts received per method in scope', () => (
                    <AnalyticsDoughnut
                      rows={(financeData?.finance?.byMethod || []).map((r, _i, arr) => ({
                        method: r.method,
                        label: r.method,
                        value: r.collectedKes,
                        percentage: arr.reduce((s, x) => s + x.collectedKes, 0) ? Math.round((r.collectedKes / arr.reduce((s, x) => s + x.collectedKes, 0)) * 1000) / 10 : 0,
                      }))}
                      centerValue={kes((financeData?.finance?.byMethod || []).reduce((s, r) => s + r.collectedKes, 0))}
                      centerLabel="collected"
                      onItemClick={canGoFees ? () => navigateDrilldown('fees') : undefined}
                    />
                  ))}
                >
                  <AnalyticsDoughnut
                    rows={(financeData?.finance?.byMethod || []).map((r, _i, arr) => ({
                      method: r.method,
                      label: r.method,
                      value: r.collectedKes,
                      percentage: arr.reduce((s, x) => s + x.collectedKes, 0) ? Math.round((r.collectedKes / arr.reduce((s, x) => s + x.collectedKes, 0)) * 1000) / 10 : 0,
                    }))}
                    centerValue={kes((financeData?.finance?.byMethod || []).reduce((s, r) => s + r.collectedKes, 0))}
                    centerLabel="collected"
                    onItemClick={canGoFees ? () => navigateDrilldown('fees') : undefined}
                  />
                </Card>
                <Card
                  title="Collections by term"
                  subtitle="Amounts received per term this academic year"
                  onEnlarge={() => openChartModal('Collections by term', 'Amounts received per term this academic year', () => (
                    <AnalyticsBar
                      rows={(financeData?.finance?.byTerm || []).map((r) => ({ termId: r.termId, label: r.name, value: r.collectedKes, display: kes(r.collectedKes), sub: `${r.payments} payments` }))}
                      valueLabel="Collected KES"
                      suffix=""
                      tall
                      onItemClick={canGoFees ? () => navigateDrilldown('fees') : undefined}
                    />
                  ))}
                >
                  <AnalyticsBar
                    rows={(financeData?.finance?.byTerm || []).map((r) => ({ termId: r.termId, label: r.name, value: r.collectedKes, display: kes(r.collectedKes), sub: `${r.payments} payments` }))}
                    valueLabel="Collected KES"
                    suffix=""
                    onItemClick={canGoFees ? () => navigateDrilldown('fees') : undefined}
                  />
                </Card>
              </div>
            </section>
          )}

          {/* Breakdown by class (with clickable Streams modal; hidden for class_teacher, teacher, panel_head) */}
          {showClassBreakdown && (
            <Card
              title="Breakdown by class"
              subtitle={isClerk ? 'Per-class students and remedial fees · click Streams to inspect stream details' : 'Per-class students, fees, and teacher delivery · click Streams to inspect stream details'}
              action={(
                <DownloadButtons
                  title="Class breakdown"
                  filename="class-breakdown"
                  rows={classTableData}
                  columns={[
                    { key: 'className', label: 'Class' },
                    { key: 'students', label: 'Students' },
                    ...(data?.visibility?.fees ? [
                      { key: 'expectedKes', label: 'Expected (KES)' },
                      { key: 'collectedKes', label: 'Collected (KES)' },
                      { label: 'Collection %', value: (r) => (r.collectionRate == null ? '' : r.collectionRate) },
                    ] : []),
                    ...(isClerk ? [] : [
                      { key: 'attendanceRate', label: 'Teacher Delivery %' },
                      { key: 'lessons', label: 'Recorded' },
                    ]),
                  ]}
                />
              )}
            >
              {classTableData.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      {classTable.getHeaderGroups().map((hg) => (
                        <tr key={hg.id} className="border-b border-stone-200 text-stone-500">
                          {hg.headers.map((header) => (
                            <th key={header.id} className="px-2 py-2 font-semibold">
                              {header.column.getCanSort() ? (
                                <button type="button" onClick={header.column.getToggleSortingHandler()} className="inline-flex items-center gap-1 hover:text-stone-900">
                                  {flexRender(header.column.columnDef.header, header.getContext())}
                                  {header.column.getIsSorted() === 'asc' ? <ArrowUp className="h-3 w-3" /> : header.column.getIsSorted() === 'desc' ? <ArrowDown className="h-3 w-3" /> : null}
                                </button>
                              ) : flexRender(header.column.columnDef.header, header.getContext())}
                            </th>
                          ))}
                        </tr>
                      ))}
                    </thead>
                    <tbody>
                      {classTable.getRowModel().rows.map((row) => (
                        <tr key={row.id} className="border-b border-stone-100 last:border-0 hover:bg-stone-50">
                          {row.getVisibleCells().map((cell) => (
                            <td key={cell.id} className="px-2 py-2 tabular-nums text-stone-700">{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="py-8 text-center text-xs text-stone-400">No class data in scope.</p>
              )}
            </Card>
          )}
        </>
      )}

      {/* Enlarged Chart / Card Modal */}
      {expandedCard && (
        <Modal open onClose={() => setExpandedCard(null)} title={expandedCard.title} wide>
          {expandedCard.subtitle && <p className="mb-3 text-xs text-stone-500">{expandedCard.subtitle}</p>}
          {expandedCard.render()}
        </Modal>
      )}

      {/* Enlarged Spotlight Modal */}
      {spotlightModalOpen && (
        <Modal open onClose={() => setSpotlightModalOpen(false)} title="Spotlight — Subjects (full breakdown)" wide>
          <div className="space-y-4">
            {(() => {
              const rows = lessonData?.spotlight?.allSubjects || [];
              return rows.length ? (
                <div className="max-h-[60vh] overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-stone-200 text-stone-500">
                        <th className="px-2 py-2 font-semibold">#</th>
                        <th className="px-2 py-2 font-semibold">Name</th>
                        <th className="px-2 py-2 text-right font-semibold">Delivered</th>
                        <th className="px-2 py-2 text-right font-semibold">Recorded</th>
                        <th className="px-2 py-2 text-right font-semibold">Rate</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r, i) => (
                        <tr key={`${r.name}-${i}`} className="border-b border-stone-100 last:border-0">
                          <td className="px-2 py-2 tabular-nums text-stone-400">{i + 1}</td>
                          <td className="px-2 py-2 font-medium text-stone-800">{r.className ? `${r.className} · ` : ''}{r.name}</td>
                          <td className="px-2 py-2 text-right tabular-nums">{num(r.delivered ?? 0)}</td>
                          <td className="px-2 py-2 text-right tabular-nums">{num(r.total)}</td>
                          <td className="px-2 py-2 text-right tabular-nums font-semibold text-brand-primary">{r.rate}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="py-8 text-center text-xs text-stone-400">No records in scope.</p>;
            })()}
          </div>
        </Modal>
      )}

      {/* Class -> Streams Drill-down Modal */}
      {selectedClassStreams && (
        <Modal open onClose={() => setSelectedClassStreams(null)} title={`${selectedClassStreams.className} — Streams`} wide>
          {(selectedClassStreams.streams || []).length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-stone-200 text-stone-500">
                    <th className="px-2 py-2 font-semibold">Stream</th>
                    <th className="px-2 py-2 text-right font-semibold">Students</th>
                    {data?.visibility?.fees && (
                      <>
                        <th className="px-2 py-2 text-right font-semibold">Expected</th>
                        <th className="px-2 py-2 text-right font-semibold">Collected</th>
                        <th className="px-2 py-2 text-right font-semibold">Collection %</th>
                      </>
                    )}
                    {!isClerk && (
                      <>
                        <th className="px-2 py-2 text-right font-semibold">Teacher Delivery %</th>
                        <th className="px-2 py-2 text-right font-semibold">Recorded</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {selectedClassStreams.streams.map((st) => (
                    <tr key={st.streamId} className="border-b border-stone-100 last:border-0 hover:bg-stone-50">
                      <td className="px-2 py-2 font-medium text-stone-800">{st.name}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{num(st.students)}</td>
                      {data?.visibility?.fees && (
                        <>
                          <td className="px-2 py-2 text-right tabular-nums">{kes(st.expectedKes)}</td>
                          <td className="px-2 py-2 text-right tabular-nums">{kes(st.collectedKes)}</td>
                          <td className="px-2 py-2 text-right tabular-nums">{st.collectionRate == null ? '—' : `${st.collectionRate}%`}</td>
                        </>
                      )}
                      {!isClerk && (
                        <>
                          <td className="px-2 py-2 text-right tabular-nums">{st.attendanceRate ?? 0}%</td>
                          <td className="px-2 py-2 text-right tabular-nums">{num(st.lessons)}</td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="py-6 text-center text-xs text-stone-400">No streams in scope for this class.</p>
          )}
        </Modal>
      )}
    </div>
  );
}
